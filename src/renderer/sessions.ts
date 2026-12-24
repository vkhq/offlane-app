import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation } from 'react-router-dom';

import type {
  FilePreview,
  SavedFile,
  SessionMeta,
  SessionStatus,
  SessionSummary,
} from 'offlane-core/shared/types';
import {
  PageDrawnContext,
  PlaceContext,
  TabContext,
  type TabPage,
  clearTabPage,
  isSavedKey,
  isSessionHeld,
  onTabStateChange,
  readTabValue,
  renewTabPage,
  seedTab,
  snapshotPage,
  useTabPage,
  useTabState,
  writeTabValue,
} from './tabState';
import { dropDrafts, hasDrafts, keepDrafts, onDrafts } from './drafts';
import { NO_PICTURE, showsPicture } from '../shared/pictureFiles';

/**
 * Tool sessions: what a tool page held, saved to the app's database (see
 * main/storage/sessions.ts) so History can list it and open it again as it
 * was, with everything filled in and chosen.
 *
 * A page starts its session with `record()` at its first real action: a
 * link looked up, a tool run. From then on, every change to what it keeps
 * with `useTabState` saves it again, a moment later, so the saved session
 * follows the page. `reset()` ends it, when the page starts over; its next
 * action starts a new one.
 */

/** What History shows for a session; null when there is nothing to save. */
export type SessionLabel = {
  title: string;
  summary: string;
  /** Its picture, as a URL; else one is made from `preview`. */
  thumbnail?: string | null;
  /** The file to make its picture (and length) from, when it has none. */
  preview?: File | SavedFile | string | null;
  /** The length of what it worked on, in seconds. */
  duration?: number | null;
  /** Its shape, width over height; else its picture's. */
  aspect?: number | null;
  /** Its runs by id, with how each stands now. */
  jobs?: Record<string, SessionStatus>;
  /** What its runs are called while under way, and once finished. */
  doing: string;
  done: string;
  /** For a playlist, how many videos it has. */
  playlist?: number | null;
} | null;

/** What the page holds under a key, or `none` while it holds nothing: a
 *  label is made from this, as what came since the page was last drawn is
 *  there too. */
export type Held = <T>(key: string, none: T) => T;

/** How long after the last change a session is saved. */
const settle = 400;

/** The URL parameter a tool page's session goes in. */
export const sessionParam = 'session_id';

/** A tool page's address showing session `id`. */
export const sessionUrl = (toolId: string, id: string) =>
  `/${toolId}?${sessionParam}=${encodeURIComponent(id)}`;

/** Each page's save that waits for the page to settle, by the save, with
 *  its tab. */
const waiting = new Map<() => Promise<void>, string>();

/** Sessions being saved, by id, with what the last save of each holds, until
 *  it is written: a page opened meanwhile is filled from that. */
const beingSaved = new Map<string, { state: Promise<string> }>();

/** Tells main whether anything is still to be saved, so the window isn't
 *  closed on it (see main/pageSaves.ts): a change, or something typed in a
 *  field that hasn't taken it yet. */
let told = false;
/** Drafts are being taken: what they change is about to wait to be saved,
 *  so main isn't told there is nothing in between. */
let taking = false;
function tellSaving() {
  const saving =
    taking || hasDrafts() || waiting.size > 0 || beingSaved.size > 0;
  if (saving === told) return;
  told = saving;
  window.app.setSaving(saving);
}
onDrafts(tellSaving);

/**
 * Saves at once all there is to save, as main asks when the window is to
 * close: what is typed in a field is taken first, and drawn by `draw`, so
 * a page whose first change that is starts its session.
 */
export function saveAllNow(draw: () => void) {
  taking = true;
  try {
    if (keepDrafts()) draw();
    for (const save of waiting.keys()) void save();
  } finally {
    dropDrafts();
    taking = false;
    tellSaving();
  }
}

/** Saves now what the tab's page has yet to save, before what the tab holds
 *  is forgotten as it closes or is reloaded. */
export function saveTabNow(tabId: string) {
  for (const [save, of] of waiting) if (of === tabId) void save();
}

const urlSession = (search: string) =>
  new URLSearchParams(search).get(sessionParam);

/**
 * Sessions a page has just put in its address, or taken out (null), by tab
 * and path, until the address catches up: a page can be drawn once more
 * before the tabs are, and until then the page and its address disagree
 * only because the address is behind.
 */
const pointing = new Map<string, string | null>();

/**
 * Whether the tab's tool page can be shown yet. The page's address names
 * the session it shows (…?session_id=…); when the tab's page holds another
 * one, or none (opened from History, reopened with Cmd+Shift+T, reloaded,
 * or stepped to with Back), it is filled from the database first. Without a
 * session in its address, a page that still holds one starts afresh.
 *
 * Until then it shows nothing, so the page unmounts and saves what it had
 * before its values are replaced.
 */
export function useSessionRoute() {
  const tabId = useContext(TabContext);
  const { pathname, search } = useLocation();
  const place = useContext(PlaceContext);
  const wanted = urlSession(search);
  const held =
    (readTabValue(tabId, pathname, 'session') as string | null) ?? null;
  const key = `${tabId}${pathname}`;
  const settled =
    held === wanted || (pointing.has(key) && pointing.get(key) === held);
  if (pointing.has(key) && pointing.get(key) === wanted) pointing.delete(key);
  // Re-rendered once the page is filled in, to show it.
  const [, setLoaded] = useState(0);

  useEffect(() => {
    if (settled) return;
    if (!wanted) {
      clearTabPage(tabId, pathname);
      setLoaded((count) => count + 1);
      return;
    }
    let live = true;
    // Just closed or reloaded, it may not be written yet: what is being
    // saved is newer than what the database holds.
    const fromDatabase = () => window.sessions.get(wanted);
    const saving = beingSaved.get(wanted);
    (saving
      ? saving.state.then((state) => ({ state }), fromDatabase)
      : fromDatabase()
    )
      .then((session) => {
        if (!live) return;
        clearTabPage(tabId, pathname);
        if (session) {
          const state = JSON.parse(session.state) as Record<string, unknown>;
          seedTab(tabId, pathname, { ...state, session: wanted });
          setLoaded((count) => count + 1);
        } else {
          // Removed from History since: the page starts afresh.
          place.point(pathname);
        }
      })
      .catch((error: unknown) => {
        console.error('[sessions] restore failed:', error);
        if (live) {
          clearTabPage(tabId, pathname);
          place.point(pathname);
        }
      });
    return () => {
      live = false;
    };
  }, [settled, wanted, tabId, pathname, place]);

  return settled;
}

/** Dropped files, by the token the main process saved each under. */
const savedFiles = new WeakMap<File, Promise<SavedFile>>();

/**
 * The page's state as JSON, with each File replaced by a reference the main
 * process keeps (its path never comes to the page).
 */
async function serialize(value: unknown): Promise<unknown> {
  if (value instanceof File) {
    let saved = savedFiles.get(value);
    if (!saved) {
      saved = window.sessions.saveFile(value);
      savedFiles.set(value, saved);
      saved.catch(() => savedFiles.delete(value));
    }
    return saved;
  }
  if (Array.isArray(value)) return Promise.all(value.map(serialize));
  if (value && typeof value === 'object') {
    const entries = await Promise.all(
      Object.entries(value).map(
        async ([key, item]) => [key, await serialize(item)] as const,
      ),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

/**
 * A dropped or picked file's picture and length (or a session's saved
 * file's), made in the main process: the file is noted there first, as
 * for a session, so the page never learns its path.
 */
export async function itemPreview(item: File | SavedFile) {
  return previewOfSaved(await savedFileOf(item));
}

/** A dropped or picked file as the main process knows it: noted once, by
 *  a token, so the page can name it without its path. */
export function savedFileOf(item: File | SavedFile): Promise<SavedFile> {
  if (!(item instanceof File)) return Promise.resolve(item);
  let pending = savedFiles.get(item);
  if (!pending) {
    pending = window.sessions.saveFile(item);
    savedFiles.set(item, pending);
    pending.catch(() => savedFiles.delete(item));
  }
  return pending;
}

/** Files' previews by token, asked of the main process once each. */
const previews = new Map<string, Promise<FilePreview>>();

/** A saved file's preview, or none for a file whose picture isn't shown
 *  (see showsPicture), without asking the main process. */
const previewOfSaved = (saved: SavedFile): Promise<FilePreview> =>
  showsPicture(saved.name)
    ? previewOf(saved.token)
    : Promise.resolve(NO_PICTURE);

function previewOf(token: string) {
  let preview = previews.get(token);
  if (!preview) {
    preview = window.sessions.preview(token);
    previews.set(token, preview);
    preview.catch(() => previews.delete(token));
  }
  return preview;
}

type Small = { url: string; aspect: number } | undefined;

/** Pictures made small, by their source, so each is only drawn once. */
const shrunk = new Map<string, Promise<Small>>();

/**
 * The most a session's picture is kept at, as the main process keeps files'
 * previews (previewBox in the core's preview.ts): sharp on History's largest
 * card on a 2x screen.
 */
const pictureBox = { width: 640, height: 480 };

/**
 * A picture fitted within pictureBox, as a JPEG data: URL (one already
 * within it, as it is), with its shape. Never made larger.
 */
function shrink(source: string): Promise<Small> {
  let small = shrunk.get(source);
  if (!small) {
    small = (async () => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      const aspect = width / height;
      const scale = Math.min(
        1,
        pictureBox.width / width,
        pictureBox.height / height,
      );
      if (scale === 1 && source.startsWith('data:image/')) {
        return { url: source, aspect };
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (context) context.imageSmoothingQuality = 'high';
      context?.drawImage(image, 0, 0, canvas.width, canvas.height);
      return { url: canvas.toDataURL('image/jpeg', 0.85), aspect };
    })().catch(() => undefined);
    if (shrunk.size > 50) shrunk.clear();
    shrunk.set(source, small);
  }
  return small;
}

/** What History shows of a session besides its title. */
async function metaOf(label: NonNullable<SessionLabel>): Promise<SessionMeta> {
  let thumbnail = label.thumbnail ?? undefined;
  let duration = label.duration ?? undefined;
  const file = label.preview;
  if (!thumbnail && file && typeof file !== 'string') {
    try {
      const saved = (
        file instanceof File ? await serialize(file) : file
      ) as SavedFile;
      const preview = await previewOfSaved(saved);
      thumbnail = preview.thumbnail ?? undefined;
      duration ??= preview.duration ?? undefined;
    } catch {
      // No picture; History shows the tool's icon instead.
    }
  }
  const small = thumbnail ? await shrink(thumbnail) : undefined;
  return {
    thumbnail: small?.url,
    aspect: label.aspect ?? small?.aspect,
    duration,
    jobs: label.jobs,
    doing: label.doing,
    done: label.done,
    playlist: label.playlist ?? undefined,
  };
}

/**
 * How a session stands, from its runs, the first that applies:
 *
 * - any downloading (or waiting its turn, or retried): running;
 * - else any paused: paused, as it can carry on;
 * - else every one finished: done;
 * - else any cancelled: cancelled, as someone stopped it;
 * - else some finished and the rest failed: partly done;
 * - else failed.
 */
export function statusOf(
  jobs: Record<string, SessionStatus> | undefined,
): SessionState {
  const all = Object.values(jobs ?? {});
  if (all.length === 0) return 'draft';
  if (all.includes('running')) return 'running';
  if (all.includes('paused')) return 'paused';
  if (all.every((s) => s === 'done')) return 'done';
  if (all.includes('cancelled')) return 'cancelled';
  if (all.includes('done')) return 'partial';
  return 'failed';
}

/** How a session stands as a whole: a run's status, or partly done. */
export type SessionState = SessionStatus | 'partial';

/**
 * Puts session `next` in the tab's page's address, or takes it out, in
 * place of the page's own entry in its tab, showing or not. The tab's store
 * learns it at once too, so the address and the page agree before the
 * page's own effects run (see useSessionRoute). False when the page is gone
 * from its tab, or the tab closed: then nothing is changed or kept.
 */
function usePoint() {
  const tabId = useContext(TabContext);
  const { pathname } = useLocation();
  const place = useContext(PlaceContext);
  return useCallback(
    (next: string | null) => {
      const to = next ? `${pathname}?${sessionParam}=${next}` : pathname;
      if (!place.point(to)) return false;
      writeTabValue(tabId, pathname, 'session', next);
      // Only a page in view can be drawn before its address catches up.
      const key = `${tabId}${pathname}`;
      if (place.inView()) pointing.set(key, next);
      else pointing.delete(key);
      return true;
    },
    [tabId, pathname, place],
  );
}

/** Takes the session the tab's page holds, if any, out of its address, as
 *  the page starts over (see FreshPage). The session stays in History. */
export function useLeaveSession() {
  const tabId = useContext(TabContext);
  const { pathname } = useLocation();
  const point = usePoint();
  return useCallback(() => {
    if (readTabValue(tabId, pathname, 'session')) point(null);
  }, [tabId, pathname, point]);
}

/** Saves what one place in a tab holds to its session: whoever changes it,
 *  and whether or not its page is drawn, so that has one owner. */
type Keeper = {
  toolId: string;
  /** What History shows for it, as the page last drawn there says. */
  label: (held: Held) => SessionLabel;
  /** The session it had last, for a run answered once other work took its
   *  place. */
  last: string | null;
  /** The session it started that has no entry in History yet, if any. */
  unsaved: string | null;
  /** The session it saved last. */
  saved: string | null;
  /** Its page is drawn. */
  drawn: boolean;
  /** Puts a session in the page's address, or takes it out (see usePoint). */
  point: (next: string | null) => boolean;
  timer: number | undefined;
  held: Held;
  /** Saves it as it is now: what it holds is read at once, so it can be
   *  cleared straight after. */
  save: () => Promise<void>;
  /** Saves once nothing more has changed for a moment. */
  saveSoon: () => void;
};
const keepers = new WeakMap<TabPage, Keeper>();

function keeperOf(
  page: TabPage,
  toolId: string,
  label: Keeper['label'],
  point: Keeper['point'],
) {
  let keeper = keepers.get(page);
  if (keeper) return keeper;
  const held: Held = (key, none) =>
    page.values.has(key) ? (page.values.get(key) as typeof none) : none;
  /** The session it is saved to, if it has one. */
  const session = () => {
    const id = held<string | null>('session', null);
    if (id) made.last = id;
    return id ?? (page.state === 'replaced' ? made.last : null);
  };
  const save = async () => {
    window.clearTimeout(made.timer);
    made.timer = undefined;
    waiting.delete(save);
    const id = session();
    const shown = id && made.label(held);
    if (id && !shown && made.unsaved === id && page.state === 'here') {
      // Nothing is left of it to save, and nothing was saved: no address
      // names a session History doesn't have.
      made.unsaved = null;
      made.point(null);
    }
    const replaced = page.state === 'replaced';
    // Another tab has opened it since: that one's changes are the newer.
    if (!id || !shown || (replaced && isSessionHeld(id))) return tellSaving();
    // One removed from History stays removed when an answer comes to a page
    // that isn't showing; only what is done on the page keeps it again.
    const mayBeGone =
      !beingSaved.has(id) && (replaced || (!made.drawn && made.saved === id));
    const kept = {
      state: serialize(snapshotPage(page)).then((plain) =>
        JSON.stringify(plain),
      ),
    };
    beingSaved.set(id, kept);
    made.saved = id;
    made.unsaved = null;
    tellSaving();
    try {
      if (mayBeGone && !(await isInHistory(id))) return;
      if (replaced && isSessionHeld(id)) return;
      const plain = await kept.state;
      const meta = await metaOf(shown);
      // Changed again meanwhile: the later save has this and more.
      if (beingSaved.get(id) !== kept) return;
      await window.sessions.save({
        id,
        toolId: made.toolId,
        title: shown.title,
        summary: shown.summary,
        meta,
        state: plain,
      });
    } catch (error) {
      // History misses this change; the page itself carries on.
      console.error('[sessions] save failed:', error);
    } finally {
      if (beingSaved.get(id) === kept) beingSaved.delete(id);
      tellSaving();
    }
  };
  const saveSoon = () => {
    if (!session()) return;
    window.clearTimeout(made.timer);
    made.timer = window.setTimeout(() => void save(), settle);
    waiting.set(save, page.tabId);
    tellSaving();
  };
  const made: Keeper = {
    toolId,
    label,
    last: null,
    unsaved: null,
    saved: null,
    drawn: false,
    point,
    timer: undefined,
    held,
    save,
    saveSoon,
  };
  keepers.set(page, made);
  return made;
}

const isInHistory = (id: string) =>
  window.sessions.get(id).then(Boolean, () => false);

// Every change to what a place holds saves its session, once it has one.
onTabStateChange((_tab, slot, page) => {
  if (isSavedKey(slot.slice(page.pathname.length + 1))) {
    keepers.get(page)?.saveSoon();
  }
});

export function useSession(
  toolId: string,
  label: (held: Held) => SessionLabel,
  /** Saved again when this changes: how its runs stand. */
  watch?: string,
) {
  const page = useTabPage();
  const { tabId, pathname } = page;
  useTabState<string | null>('session', null);
  const point = usePoint();
  const place = useContext(PlaceContext);
  const drawn = useContext(PageDrawnContext);
  const keeper = keeperOf(page, toolId, label, point);
  keeper.label = label;
  keeper.point = point;

  // Leaving the page (another tab, another tool) saves what is pending.
  useEffect(() => {
    keeper.drawn = true;
    return () => {
      if (keeper.timer !== undefined) void keeper.save();
      keeper.drawn = false;
    };
  }, [keeper]);

  // Its runs starting and finishing change how History shows it.
  useEffect(() => {
    if (watch !== undefined) keeper.saveSoon();
  }, [watch, keeper]);

  /** Starts the session, if it hasn't started, and saves it. */
  const record = useCallback(() => {
    // Something asked before the page started over, answered since: the page
    // there now has a session of its own.
    if (drawn.over || page.state !== 'here' || !place.open()) return;
    // What the tab holds, rather than what this page last drew: its tab may
    // have been left and come back to since, and have a session already.
    // Only one there is something to save of gets into the address.
    if (!readTabValue(tabId, pathname, 'session')) {
      if (!keeper.label(keeper.held)) return;
      const id = crypto.randomUUID();
      if (point(id)) keeper.unsaved = id;
    }
    // The new id, and the action's own state, are saved once they settle.
    keeper.saveSoon();
  }, [drawn, place, page, tabId, pathname, point, keeper]);

  /** Ends the session; the page's next action starts another. */
  const reset = useCallback(() => {
    // Only its own: the tab may have gone on to another since.
    if (page.state !== 'here' || !keeper.held('session', null)) return;
    // Its last change is still in History's entry, however soon it ended.
    if (keeper.timer !== undefined) void keeper.save();
    point(null);
  }, [page, point, keeper]);

  /** Ends the session and goes on to new work in the same page, which holds
   *  `values` in place of what it held under their keys. */
  const renew = useCallback(
    (values: Record<string, unknown>) => {
      const had = page.state === 'here' && keeper.held('session', null);
      if (had && keeper.timer !== undefined) void keeper.save();
      renewTabPage(page, { ...values, session: null });
      if (had) point(null);
    },
    [page, point, keeper],
  );

  return { record, reset, renew };
}

// The saved sessions, newest first, for History. Loaded on first use and
// reloaded whenever any tab saves, removes or clears one.
let sessions: SessionSummary[] = [];
let loaded = false;
const listeners = new Set<() => void>();

const load = () =>
  window.sessions.list().then(
    (list) => {
      sessions = list;
      listeners.forEach((listener) => listener());
    },
    (error: unknown) => console.error('[sessions] list failed:', error),
  );

function subscribe(listener: () => void) {
  if (!loaded) {
    loaded = true;
    window.sessions.onChanged(() => void load());
    void load();
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Every saved session, the latest first. */
export const useSessions = () =>
  useSyncExternalStore(subscribe, () => sessions);

/** Opens a saved session, given by AppShell, which owns the tabs. */
export const OpenSessionContext = createContext<(id: string) => void>(() => {});
export const useOpenSession = () => useContext(OpenSessionContext);
