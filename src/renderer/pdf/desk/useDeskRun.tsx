// What makes a PDF screen behave as every other tool's page does around its
// edges: its runs go through the tool queue, are kept with the tab and in
// History, and are said in the strip along the bottom; its Board is kept
// with the tab, so it is as it was when the tab comes back or History opens
// it again; and work not yet saved makes closing its tab ask first.
//
// A password is never kept here, nor sent with a run: a run on locked files
// names their passwords, held in main, by a ticket good for that run alone.

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  type BoardCommand,
  type BoardHistory,
  type BoardPage,
  boardOf,
  historyOf,
  redo,
  redoTitle,
  run as runCommand,
  undo,
  undoTitle,
  withBoard,
} from 'offlane-core/shared/pdf/board';
import {
  type ReadyDoc,
  deskTitle,
  readyDocs,
} from 'offlane-core/shared/pdf/desk';
import {
  choicesText,
  type DeskStart,
  deskTouched,
  type FileSlot,
  type KeptBoard,
  type OpenFile,
  followFiles,
  historyMoved,
  idsMoved,
  keepBoard,
  restoreBoard,
  startOf,
  workOf,
} from '../../../shared/pdf/deskRun';
import type { SettingValue, ToolJob } from 'offlane-core/shared/tools';
import { pastTense, progressive } from 'offlane-core/shared/verbs';
import { UNSAVED_KEY } from '../../components/tabWork';
import { addActivity } from '../../history';
import { useSession } from '../../sessions';
import { useTabState, useTabView } from '../../tabState';
import { isToolJobGone, noteToolJobs, useAllJobs } from '../../toolkit/jobs';
import type { Tool } from '../../toolkit/types';
import type { DeskHistory } from './Desk';
import type { DeskItem, Documents } from './useDocuments';

// The Board, kept with the tab.

/** Every page of the open files, in order, as a Board starts. */
export function allPages(docs: readonly ReadyDoc[]): BoardPage[] {
  return docs.flatMap((doc) => pagesOfDoc(doc.key, doc));
}

/** The pages of one open file, keyed after the file so each key is new. */
function pagesOfDoc(key: string, doc: ReadyDoc): BoardPage[] {
  return doc.info.pages.map((page, i) => ({
    key: `${key}-${i}`,
    doc: doc.info.id,
    page: i,
    turn: 0,
    size: [page.width, page.height],
  }));
}

export interface DeskBoard {
  /** Null until the files have opened and the Board is made or put back. */
  history: BoardHistory | null;
  /** A change to the pages, as a step that can be undone. */
  command(command: BoardCommand): void;
  /** A change that isn't a step: what is chosen, where the focus is. */
  setBoard(next: BoardHistory['now']): void;
  /** Undo and Redo for the Desk's bar, which the app's ⌘Z also uses. */
  bar: DeskHistory | undefined;
  /** What a save of the Board would make, as a short text (see workOf);
   *  null until there is a Board. */
  work: string | null;
  /** The Board differs from what was last saved, or made. */
  unsaved: boolean;
  /** Notes `work` as saved. */
  saved(work: string): void;
  /** Starts the Board afresh from the open files, as `pagesOf` gives
   *  their pages, with nothing to undo and nothing unsaved: for a screen
   *  that shows its files another way between times (Merge's Files). */
  reset(): void;
}

/**
 * A Board over the Desk's open files, kept with the tab (and so with the
 * session History saves). Made from `pagesOf` when the files first open;
 * put back as it was when the tab comes back to the front or History opens
 * it again, with each file reopened under a new id, so long as the files
 * are the ones it was made from. A file that changed since gives a fresh
 * Board. Files given or taken out later add or take out their pages.
 *
 * While History's Board waits for a file to be unlocked again, nothing is
 * shown: that file's pages are part of it.
 */
export function useDeskBoard({
  documents,
  pagesOf = pagesOfDoc,
}: {
  documents: Documents;
  /** The pages a file adds when it opens: all of them, by default. */
  pagesOf?: (key: string, doc: ReadyDoc) => BoardPage[];
}): DeskBoard {
  const { docs } = documents;
  // Kept with the session: the Board itself, without its undo steps (they
  // could be large), and what was last saved of it.
  const [kept, setKept] = useTabState<KeptBoard | null>('board', null);
  const [base, setBase] = useTabState<string | null>('board-saved', null);
  // Kept while the tab is open, not saved: the whole history, so undo still
  // works when the tab comes back to the front.
  const stash = useTabView<{ slots: FileSlot[]; history: BoardHistory }>(
    'board',
  );
  const [live, setLive] = useState<{
    slots: FileSlot[];
    open: OpenFile[];
    history: BoardHistory;
  } | null>(null);

  const slots = useMemo<FileSlot[]>(
    () =>
      docs.map((doc) =>
        doc.state === 'ready'
          ? { id: doc.info.id, pages: doc.info.pages.length }
          : null,
      ),
    [docs],
  );
  const open = useMemo<OpenFile[]>(
    () =>
      readyDocs(docs).map((doc) => ({
        key: doc.key,
        id: doc.info.id,
        pages: doc.info.pages.length,
      })),
    [docs],
  );
  const latest = useRef({ docs, pagesOf });
  latest.current = { docs, pagesOf };
  const fresh = (file: OpenFile) => {
    const doc = readyDocs(latest.current.docs).find(
      (each) => each.key === file.key,
    );
    return doc ? latest.current.pagesOf(doc.key, doc) : [];
  };

  // Nothing is shown while a file is still opening; a Board to put back
  // waits for its files to be unlocked too.
  const opening = docs.some((doc) => doc.state === 'opening');
  const locked = docs.some((doc) => doc.state === 'locked');
  const settled = docs.length > 0 && !opening && !(kept && locked && !live);

  const openKey = open.map((file) => `${file.key}=${file.id}/${file.pages}`);
  useEffect(() => {
    if (docs.length === 0) {
      // Every file closed: the work goes with them.
      if (live) setLive(null);
      if (kept) setKept(null);
      if (base !== null) setBase(null);
      stash.write({ slots: [], history: historyOf(boardOf([])) });
      return;
    }
    if (!settled) return;
    if (live) {
      // Files given, taken out or opened again since.
      const history = followFiles(live.history, live.open, open, fresh);
      if (history !== live.history || live.open !== open) {
        setLive({ slots, open, history });
      }
      // Every file put in place of another: a fresh start, nothing changed.
      const kept = live.open.some((was) =>
        open.some((is) => is.key === was.key),
      );
      if (!kept) setBase(workOf(keepBoard(history.now, slots)));
      return;
    }
    // First drawn: the Board this tab had, if its files are the same, else
    // the one History kept, else a fresh one.
    const stashed = stash.read();
    const moved = stashed ? idsMoved(stashed.slots, slots) : null;
    const back =
      stashed && moved && stashed.history.now.pages.length > 0
        ? historyMoved(stashed.history, moved)
        : null;
    if (back) {
      setLive({ slots, open, history: back });
      return;
    }
    const restored = kept ? restoreBoard(kept, slots) : null;
    if (restored) {
      setLive({ slots, open, history: historyOf(restored) });
      return;
    }
    const board = boardOf(open.flatMap(fresh));
    setLive({ slots, open, history: historyOf(board) });
    // A fresh Board is what there is to save from: nothing is changed yet.
    setBase(workOf(keepBoard(board, slots)));
    // `fresh` reads the latest files through a ref; `openKey` stands for
    // `open` and `slots`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey.join(), settled, docs.length]);

  // Kept as it changes: by place for the session, whole for the tab.
  const keptNow = useMemo(
    () => (live ? keepBoard(live.history.now, live.slots) : null),
    [live],
  );
  useEffect(() => {
    if (!live || !keptNow) return;
    setKept(keptNow);
    stash.write({ slots: live.slots, history: live.history });
  }, [live, keptNow, setKept, stash]);

  const work = keptNow ? workOf(keptNow) : null;
  const change = (next: (history: BoardHistory) => BoardHistory) =>
    setLive((now) => (now ? { ...now, history: next(now.history) } : now));
  const history = live?.history ?? null;

  return {
    history,
    command: (command) => change((now) => runCommand(now, command)),
    setBoard: (next) => change((now) => withBoard(now, next)),
    bar: history
      ? {
          undo: history.past.length > 0 ? undoTitle(history) : null,
          redo: history.future.length > 0 ? redoTitle(history) : null,
          onUndo: () => change(undo),
          onRedo: () => change(redo),
        }
      : undefined,
    work,
    unsaved: work !== null && base !== null && work !== base,
    saved: (done) => setBase(done),
    reset: () => {
      if (!live) return;
      const board = boardOf(open.flatMap(fresh));
      setLive({ slots, open, history: historyOf(board) });
      setBase(workOf(keepBoard(board, slots)));
    },
  };
}

// Runs.

/** One press of the main button: the jobs it started, with what its
 *  result line adds ("12 pages") and what it saved. */
interface DeskRound {
  ids: string[];
  detail: string;
  work: string | null;
}

export interface DeskRunRequest {
  /** The values for the tool's options: a plan, a name. */
  values: Record<string, SettingValue>;
  /** The files to run on, by key, in order; every open one by default. */
  keys?: string[];
  /** The key of the tool's password option, if it has one: a ticket for
   *  the files' passwords goes there when any of them is locked. */
  password?: string;
  /** Added to the result's line: "12 pages". */
  detail?: string;
  /** Files for the tool's file options, by option: a picture to put on
   *  the pages. They go by token, as the files run on do. */
  attachments?: Record<string, DeskItem>;
}

export interface DeskRun {
  /** Starts a run; whether it started. A press while one is being started
   *  is not a second run. */
  run(request: DeskRunRequest): Promise<boolean>;
  /** A run is being started. */
  starting: boolean;
  /** A run is being started or is under way: what it works on is held. */
  working: boolean;
  /** The latest run's jobs, as they stand; none before a run. */
  jobs: ToolJob[];
  /** What its result line adds. */
  detail: string;
  /** The tool's words for its runs: "Saving", "Saved". */
  doing: string;
  done: string;
  /** Why the last run couldn't start, or ''. */
  error: string;
  /** The strip is shown: after a run, until it is put away. */
  shown: boolean;
  hide(): void;
  /** Stops the latest run's jobs still under way. */
  cancel(): void;
  /** The work hasn't been saved: a next tool opens in a new tab. */
  unsaved: boolean;
  /** The app the Desk was opened from in the launcher, to go back to. */
  handBack: string | undefined;
}

/**
 * Runs a Desk's tool through the tool queue, as every tool's runs go: so
 * History, the launcher's cards, notifications and the tab's progress work
 * as they do for any tool. Keeps the runs with the tab, and starts the
 * session History saves once something was changed or run: a file only
 * opened and looked at leaves nothing there. While `unsaved`, the tab says
 * so, and closing it asks first.
 */
export function useDeskRun({
  tool,
  documents,
  choices,
  action = 'Save',
  summary = '',
  unsaved = false,
  work = null,
  onSaved,
}: {
  tool: Pick<Tool, 'id' | 'name'>;
  documents: Documents;
  /** Everything the person can choose or type on the screen, as it is kept
   *  with the tab: changing any of it starts the session. Never a password,
   *  which is kept nowhere. */
  choices: readonly unknown[];
  /** The verb of the main button: "Save", "Delete", "Split". */
  action?: string;
  /** What History says of the work, under its title: "12 pages". */
  summary?: string;
  /** There is work not yet saved. */
  unsaved?: boolean;
  /** What a save would make (see workOf), noted with each run. */
  work?: string | null;
  /** Told what a run saved, once all of it was saved. */
  onSaved?: (work: string) => void;
}): DeskRun {
  const { docs, items } = documents;
  const [own, setOwn] = useTabState<string[]>('jobs', []);
  const [rounds, setRounds] = useTabState<DeskRound[]>('runs', []);
  const [shown, setShown] = useTabState('strip', false);
  const [, setUnsavedTab] = useTabState<string | null>(UNSAVED_KEY, null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const allJobs = useAllJobs();
  const handBack = useTabView<string>('handBack').read();

  // A run removed from the list is no longer this page's.
  const kept = own.filter((id) => !isToolJobGone(id));
  useEffect(() => {
    if (kept.length !== own.length) setOwn(kept);
  });
  const statusOf = (id: string) => {
    const status = allJobs.find((job) => job.id === id)?.status ?? 'running';
    return status === 'queued' ? 'running' : status;
  };
  const runs = Object.fromEntries(kept.map((id) => [id, statusOf(id)]));

  const doing = progressive(action);
  const done = pastTense(action);
  const session = useSession(
    tool.id,
    () => {
      const first = items[0];
      if (!first) return null;
      return {
        title:
          items.length > 1
            ? `${first.name} and ${items.length - 1} more`
            : first.name,
        summary,
        preview: first,
        jobs: runs,
        doing,
        done,
      };
    },
    Object.values(runs).join(),
  );

  const given = items.length > 0;
  const record = useRef(session.record);
  record.current = session.record;
  const reset = useRef(session.reset);
  reset.current = session.reset;
  useEffect(() => {
    if (given) return;
    // Every file closed: the page starts over, and its next change starts
    // a new session.
    reset.current();
    setOwn((now) => (now.length > 0 ? [] : now));
    setRounds((now) => (now.length > 0 ? [] : now));
    setShown(false);
  }, [given, setOwn, setRounds, setShown]);

  // Saved to History from the first change on: what was done is there to
  // open again, and a file only opened leaves no draft behind.
  const files = docs.map((doc) => doc.key);
  const chosen = choicesText(choices);
  const first = useRef<DeskStart | null>(null);
  useEffect(() => {
    if (!given) {
      first.current = null;
      return;
    }
    const now = { files, choices: chosen };
    first.current = startOf(first.current, now);
    if (unsaved || deskTouched(first.current, now)) record.current();
    // The keys' text stands for `files`, a new list each time it is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [given, unsaved, chosen, files.join('\n')]);

  // The tab says it holds unsaved work, by what it is a change to.
  const title = deskTitle(docs);
  useEffect(() => {
    setUnsavedTab(unsaved && title ? title : null);
  }, [unsaved, title, setUnsavedTab]);

  const latest = rounds[0];
  const jobs = (latest?.ids ?? []).flatMap(
    (id) => allJobs.find((job) => job.id === id) ?? [],
  );

  // Once all of a run is saved, what it saved is no longer unsaved.
  const savedTold = useRef<string | null>(null);
  const allDone =
    latest !== undefined &&
    jobs.length === latest.ids.length &&
    jobs.every((job) => job.status === 'done');
  useEffect(() => {
    if (!allDone || !latest?.work) return;
    const told = latest.ids.join();
    if (savedTold.current === told) return;
    savedTold.current = told;
    onSaved?.(latest.work);
  });

  const busy = useRef(false);
  const run = async (request: DeskRunRequest): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setStarting(true);
    setError('');
    try {
      const open = readyDocs(documents.docs);
      const chosen = request.keys
        ? request.keys.map((key) => open.find((doc) => doc.key === key))
        : open;
      if (chosen.length === 0 || chosen.some((doc) => !doc)) {
        throw new Error('A file isn’t open any more. Open it again.');
      }
      const ready = chosen as ReadyDoc[];
      const files = ready.map((doc) => documents.itemOf(doc.key));
      if (files.some((file) => !file)) {
        throw new Error('A file isn’t open any more. Open it again.');
      }
      const values: Record<string, SettingValue> = { ...request.values };
      if (request.password) {
        // Never a password: a ticket for those main holds, one per file.
        delete values[request.password];
        if (ready.some((doc) => doc.info.encrypted === 'password')) {
          values[request.password] = await window.pdf.setSecrets(
            ready.map((doc) => doc.info.id),
          );
        }
      }
      record.current();
      const started = await window.tools.run(tool.id, {
        files: files as NonNullable<(typeof files)[number]>[],
        links: [],
        values,
        ...(request.attachments && { attachments: request.attachments }),
      });
      noteToolJobs(started);
      addActivity(
        tool.id,
        ready.map((doc) => ({
          name: doc.name,
          kind: 'file',
          size: doc.info.bytes,
        })),
      );
      const ids = started.map((job) => job.id);
      setOwn((now) => [...ids, ...now]);
      setRounds((now) => [
        { ids, detail: request.detail ?? '', work },
        ...now.slice(0, 49),
      ]);
      setShown(true);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setShown(true);
      return false;
    } finally {
      busy.current = false;
      setStarting(false);
    }
  };

  return {
    run,
    starting,
    working:
      starting ||
      jobs.some((job) => job.status === 'queued' || job.status === 'running'),
    jobs,
    detail: latest?.detail ?? '',
    doing,
    done,
    error,
    shown: shown || error !== '',
    hide: () => {
      setShown(false);
      setError('');
    },
    cancel: () => {
      for (const job of jobs) {
        if (job.status !== 'queued' && job.status !== 'running') continue;
        window.tools
          .cancel(job.id)
          .catch((failure: unknown) =>
            console.warn('The run could not be stopped:', failure),
          );
      }
    },
    unsaved,
    handBack,
  };
}
