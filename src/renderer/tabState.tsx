import {
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { useLocation } from 'react-router-dom';

/**
 * What one page of a tab holds, by key: its place in the tab. Only the
 * active tab's page is mounted, and the others' values wait here, so a tab
 * looks the same when it is shown again. A tab that goes to another tool
 * starts that tool afresh, and going back restores the first. Kept in memory
 * only, as it holds dropped files.
 *
 * Whoever asked for something holds on to the place they asked from, so an
 * answer that comes late still reaches it, drawn or not. Starting over,
 * closing and reloading each end a place; what comes next is another.
 */
export type TabPage = {
  readonly tabId: string;
  readonly pathname: string;
  readonly values: Map<string, unknown>;
  /** `here` while it is what the tab holds; `replaced` once other work took
   *  its place, when the tab no longer sees it but History still has its
   *  session; `closed` once its tab was closed or reloaded, when nothing
   *  changes it any more. */
  state: 'here' | 'replaced' | 'closed';
};

const stores = new Map<string, Map<string, TabPage>>();

const pageThere = (tabId: string, pathname: string) =>
  stores.get(tabId)?.get(pathname);

/** Puts a new place, holding `values`, where the tab has `pathname`. */
function putPage(
  tabId: string,
  pathname: string,
  values: Iterable<[string, unknown]> = [],
) {
  const page: TabPage = {
    tabId,
    pathname,
    values: new Map(values),
    state: 'here',
  };
  let pages = stores.get(tabId);
  if (!pages) stores.set(tabId, (pages = new Map()));
  pages.set(pathname, page);
  return page;
}

/** What the tab holds at `pathname`, made if there is nothing yet. */
const tabPage = (tabId: string, pathname: string) =>
  pageThere(tabId, pathname) ?? putPage(tabId, pathname);

/** Whether some tab holds the session `id` now. */
export function isSessionHeld(id: string) {
  for (const pages of stores.values()) {
    for (const page of pages.values()) {
      if (page.values.get('session') === id) return true;
    }
  }
  return false;
}

/** Forgets what a tab's page was showing, for a closed or reloaded tab. */
export function clearTabState(id: string) {
  for (const page of stores.get(id)?.values() ?? []) page.state = 'closed';
  stores.delete(id);
}

/** Told the tab and slot of each value a page changes, and the place it was
 *  changed in (see sessions.ts). */
type Listener = (tabId: string, slot: string, page: TabPage) => void;
const listeners = new Set<Listener>();

export function onTabStateChange(listener: Listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** What draws each value, by tab, path and key, to be drawn again when it
 *  changes; under no key, what draws a place, for when another takes it. */
const drawers = new Map<string, Set<() => void>>();
const drawnAt = (tabId: string, pathname: string, key = '') =>
  `${tabId}\n${pathname}\n${key}`;

function onDraw(at: string, draw: () => void) {
  let set = drawers.get(at);
  if (!set) drawers.set(at, (set = new Set()));
  set.add(draw);
  return () => {
    set.delete(draw);
    if (set.size === 0 && drawers.get(at) === set) drawers.delete(at);
  };
}

const redraw = (at: string) => drawers.get(at)?.forEach((draw) => draw());

/** Sets a value in `page`, and has whatever shows it follow. */
function setIn(page: TabPage, key: string, value: unknown) {
  const { tabId, pathname, values, state } = page;
  if (values.has(key) && Object.is(values.get(key), value)) return;
  values.set(key, value);
  if (state === 'here') redraw(drawnAt(tabId, pathname, key));
  listeners.forEach((listener) => listener(tabId, `${pathname}:${key}`, page));
}

/** Keys a snapshot leaves out: where the page was scrolled or panned to
 *  (and every `view:` key, see useTabView, and every `secret:` key, which
 *  holds what is typed in a password field and is never written down). */
const unsaved = new Set(['scroll', 'camera']);

/** The start of a key whose value is kept with its tab, in memory, and
 *  never saved with a session: a password. */
export const SECRET_KEY = 'secret:';

/** Whether the value under `key` is saved with a session. */
export const isSavedKey = (key: string) =>
  !unsaved.has(key) && !key.startsWith('view:') && !key.startsWith(SECRET_KEY);

/** Everything `page` keeps with `useTabState`, by key, to save as a
 *  session. */
export const snapshotPage = (page: TabPage): Record<string, unknown> =>
  Object.fromEntries([...page.values].filter(([key]) => isSavedKey(key)));

/** The same, of the tab's page at `pathname`. */
export function snapshotTab(tabId: string, pathname: string) {
  const page = pageThere(tabId, pathname);
  return page ? snapshotPage(page) : {};
}

/** One value of a tab's page, set from outside the page. */
export function writeTabValue(
  tabId: string,
  pathname: string,
  key: string,
  value: unknown,
) {
  tabPage(tabId, pathname).values.set(key, value);
  redraw(drawnAt(tabId, pathname, key));
}

/** The value `key` the tab's page at `pathname` holds, if any. */
export const readTabValue = (tabId: string, pathname: string, key: string) =>
  pageThere(tabId, pathname)?.values.get(key);

/** Puts another place where `page` was, holding `values`, and has the page
 *  drawn there, if any, show that. */
function takeOver(page: TabPage, values: Iterable<[string, unknown]>) {
  page.state = 'replaced';
  const { tabId, pathname } = page;
  const next = putPage(tabId, pathname, values);
  redraw(drawnAt(tabId, pathname));
  for (const key of new Set([...page.values.keys(), ...next.values.keys()])) {
    redraw(drawnAt(tabId, pathname, key));
    if (page.values.get(key) !== next.values.get(key)) {
      listeners.forEach((listen) => listen(tabId, `${pathname}:${key}`, next));
    }
  }
}

/** Empties the tab's page at `pathname`, so it next shows afresh; but for
 *  the values under the keys in `keep`. */
export function clearTabPage(
  tabId: string,
  pathname: string,
  keep: readonly string[] = [],
) {
  const page = pageThere(tabId, pathname);
  if (!page) return;
  takeOver(
    page,
    [...page.values].filter(([key]) => keep.includes(key)),
  );
}

/** Goes on to new work in the page drawn at `page`, without drawing it anew:
 *  it holds what it held, but for `values`. An answer still on its way to
 *  the work before doesn't reach the new. */
export function renewTabPage(page: TabPage, values: Record<string, unknown>) {
  if (page.state !== 'here') return;
  takeOver(page, [...page.values, ...Object.entries(values)]);
}

/**
 * Fills a tab's page at `pathname` with saved values before it is shown, so
 * it opens as it was.
 */
export function seedTab(
  tabId: string,
  pathname: string,
  values: Record<string, unknown>,
) {
  for (const [key, value] of Object.entries(values)) {
    writeTabValue(tabId, pathname, key, value);
  }
}

export const TabContext = createContext('');

/** Opens a page in a new tab already holding `values`, by tab-state key
 *  (see seedTab), and shows it: a tool with files added, say. */
export const OpenSeededContext = createContext<
  (
    path: string,
    values: Record<string, unknown>,
    how?: { holding?: boolean },
  ) => void
>(() => {});

/**
 * How a tab's page changes its own tab, at once or by an answer that comes
 * later. Whatever the person has done since, only the tab the page belongs
 * to changes, showing or not; once that is closed or reloaded, nothing does.
 */
export type PagePlace = {
  /** Whether its tab is open and still has this page. */
  open: () => boolean;
  /** Whether it is the page the person sees. */
  showing: () => boolean;
  /** Whether the person sees it, or another visit of its tab to the same
   *  page, which shares its values. */
  inView: () => boolean;
  /** Puts `to` in place of the page's own address, as a session starts or
   *  ends, adding no history; of the visit nearest to where its tab is,
   *  when the tab has been to the page more than once. False when the page
   *  is gone, and nothing was changed. */
  point: (to: string) => boolean;
  /** Follows a link to `to` in its tab, while it is still on this page;
   *  the page there starts with `values`, if given, by tab-state key. */
  go: (to: string, values?: Record<string, unknown>) => void;
};

/** The place of the page below. A page shown outside the app's tabs has no
 *  address to change. */
export const PlaceContext = createContext<PagePlace>({
  open: () => true,
  showing: () => true,
  inView: () => true,
  point: () => true,
  go: () => {},
});

/** The page as it is drawn now, until it starts over (see FreshPage). Then
 *  it is `over`: an answer still on its way to it isn't the next one's. */
export const PageDrawnContext = createContext({ over: false });

/** Marks the page below as the tab `id`'s, for `useTabState`. */
export function TabProvider({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return <TabContext value={id}>{children}</TabContext>;
}

/** The place of the page below in its tab: the one drawn there now, which
 *  is another once the page has gone on to new work. A page still drawn as
 *  its tab closes keeps its own. */
export function useTabPage(): TabPage {
  const id = useContext(TabContext);
  const { pathname } = useLocation();
  const last = useRef<TabPage>(null);
  const read = () => {
    const was = last.current;
    const mine = was?.tabId === id && was.pathname === pathname ? was : null;
    const now = pageThere(id, pathname) ?? mine ?? tabPage(id, pathname);
    last.current = now;
    return now;
  };
  const subscribe = useCallback(
    (draw: () => void) => onDraw(drawnAt(id, pathname), draw),
    [id, pathname],
  );
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * `useState` for a page's state that should outlast its page: the value is
 * kept for the tab while another tab is showing, and comes back with it.
 *
 * Setting it writes to the page's own place at once, whether or not the page
 * is still drawn, so an answer that comes after its tab was left is there
 * when the tab is shown again. Once the place was closed or reloaded it does
 * nothing, and once other work took its place, that work never sees it.
 */
export function useTabState<T>(key: string, initial: T | (() => T)) {
  const page = useTabPage();
  const { tabId, pathname } = page;
  /** What it starts as, worked out once and only if nothing is held. */
  const start = useRef<{ value: T; initial: T | (() => T) }>(null);
  start.current ??= { value: undefined as T, initial };
  const read = useCallback(() => {
    if (page.values.has(key)) return page.values.get(key) as T;
    const first = start.current!;
    if (first.initial instanceof Function) {
      first.value = first.initial();
      first.initial = first.value;
    } else first.value = first.initial;
    return first.value;
  }, [page, key]);
  const subscribe = useCallback(
    (draw: () => void) => onDraw(drawnAt(tabId, pathname, key), draw),
    [tabId, pathname, key],
  );
  const value = useSyncExternalStore(subscribe, read, read);
  // What it starts as is held too, so a snapshot has every value.
  useEffect(() => {
    if (page.state === 'here' && !page.values.has(key)) setIn(page, key, value);
  }, [page, key, value]);
  const setValue = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      if (page.state === 'closed') return;
      setIn(page, key, next instanceof Function ? next(read()) : next);
    },
    [page, key, read],
  );
  return [value, setValue] as const;
}

/**
 * What a page has asked for and waits on, kept with its tab but never saved:
 * whether anything is under way, and a way to ask. Each asking knows whether
 * it is still the `latest`, so an older answer is dropped, and says when it
 * is `done`.
 */
export function useTabRequest(name: string) {
  const page = useTabPage();
  const key = `view:asked:${name}`;
  const [asked, setAsked] = useTabState<object | null>(key, null);
  const ask = () => {
    const mine = {};
    setAsked(mine);
    return {
      latest: () => page.values.get(key) === mine,
      done: () => setAsked((now) => (now === mine ? null : now)),
    };
  };
  return [asked !== null, ask] as const;
}

/**
 * Where a part of a page was looking, such as a timeline's zoom and scroll,
 * kept with its tab while another tab shows, as useTabScroll keeps a page's
 * scroll: read it when the part comes back, write it as it changes. Like
 * the scroll, it isn't saved with the session (so it doesn't outlast a
 * reload), and writing it isn't a change to the session.
 */
export function useTabView<T>(key: string) {
  return useTabStash<T>(`view:${key}`);
}

/** Stops the browser from moving the scroll to keep what is seen in place
 *  as something comes in above it. */
const HELD = '[overflow-anchor:none]';

/**
 * Keeps the scroll position of a page's scrolling area with its tab. What
 * the page shows is best there from its first frame, as what comes in later
 * is seen to come in. A page whose list main answers with is too short for
 * its place until then, so the place is kept, and gone back to as the list
 * comes in, unless the person moves first. Until they do, the browser is
 * also kept from moving the page for what comes in late above what is on
 * screen: the place was noted with that there, so each return would
 * otherwise end further down.
 */
export function useTabScroll(ref: RefObject<HTMLElement | null>) {
  const scroll = useTabStash<number>('scroll');
  // Before the page is painted, so it never shows at the top first.
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) return;
    const place = scroll.read() ?? 0;
    /** Where the page was last put back to, until the person moves it. */
    let put: number | null = null;
    let growing: ResizeObserver | null = null;
    // Also once something on the page is pressed, as Show More is, which
    // would grow it: VoiceOver's press is a click and nothing else.
    const settle = () => {
      put = null;
      growing?.disconnect();
      area.classList.remove(HELD);
      area.removeEventListener('click', settle);
      area.removeEventListener('keydown', settle);
    };
    /** Whether the place was reached. It is in parts of a pixel, so one
     *  that is less than one away is. */
    const goBack = () => {
      area.scrollTop = place;
      put = area.scrollTop;
      return place - put < 1;
    };
    const onScroll = () => {
      // Only as far as it was put back is no move of the person's.
      if (area.scrollTop === put) return;
      if (put !== null) settle();
      scroll.write(area.scrollTop);
    };
    area.classList.add(HELD);
    area.addEventListener('scroll', onScroll, { passive: true });
    area.addEventListener('click', settle);
    area.addEventListener('keydown', settle);
    if (!goBack()) {
      growing = new ResizeObserver(() => {
        // Moved since, and its scroll event is still to come.
        if (area.scrollTop === put && goBack()) growing?.disconnect();
      });
      for (const child of area.children) growing.observe(child);
    }
    return () => {
      settle();
      area.removeEventListener('scroll', onScroll);
    };
  }, [ref, scroll]);
}

/**
 * A value of the page's kept with its tab, read and written without
 * rendering again or telling History: where a canvas was panned to.
 */
export function useTabStash<T>(key: string) {
  const id = useContext(TabContext);
  const { pathname } = useLocation();
  return useMemo(
    () => ({
      read: () => readTabValue(id, pathname, key) as T | undefined,
      write: (value: T) => void tabPage(id, pathname).values.set(key, value),
    }),
    [id, pathname, key],
  );
}
