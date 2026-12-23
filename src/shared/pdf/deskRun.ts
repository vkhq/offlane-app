// What a PDF screen keeps of its work between being shown, and what it says
// about its runs. Pure: no Electron, Node, React or engine imports, so the
// page and the unit tests load it.
//
// A Board names its files by the id main gave each when it opened, and an
// id lasts only as long as its file stays open: leaving the tab closes the
// files, and a session opened from History opens them afresh, under new
// ids. So a Board is kept naming each file by its place in the screen's
// list of files instead, with how many pages it had, and is put back only
// onto files in the same places with the same number of pages. A file that
// changed since gives a fresh Board rather than one that points at the
// wrong pages.
import {
  type Board,
  type BoardHistory,
  type BoardPage,
  boardOf,
} from 'offlane-core/shared/pdf/board';
import { fileKindOf } from 'offlane-core/shared/fileKinds';
import type { SaveWhy } from 'offlane-core/shared/saveTargets';
import { MAX_PLAN_PAGES } from 'offlane-core/shared/pdf/plan';
import type { PdfId, Turn } from 'offlane-core/shared/pdf/types';
import { noteWithoutFolder, savedLine } from '../savesTo';

/** One of the screen's files, by its place: open, with its id and page
 *  count, or not open (opening, locked, or failed). */
export type FileSlot = { id: PdfId; pages: number } | null;

/** A page as it is kept: its key, its file's place (-1 for a blank page),
 *  the page in that file from 0, its turn, and its size in points. */
export type KeptPage = readonly [
  key: string,
  file: number,
  page: number,
  turn: Turn,
  width: number,
  height: number,
];

/** A Board as it is kept with its tab and session. `files` are the page
 *  counts of the files it was made from, by place (-1 for one not open). */
export interface KeptBoard {
  v: 1;
  files: number[];
  pages: KeptPage[];
  cuts: string[];
  selected: string[];
  anchor: string | null;
  focus: string | null;
}

/** The most files a kept Board names, as a run may take. */
const MAX_FILES = 1000;
/** The longest key a kept page may have. */
const MAX_KEY = 200;

const TURNS: readonly number[] = [0, 90, 180, 270];

/** `board` as it is kept, its pages naming their files by place in
 *  `files`. A page whose file isn't among them is left out. */
export function keepBoard(board: Board, files: readonly FileSlot[]): KeptBoard {
  const places = new Map<PdfId, number>();
  files.forEach((file, place) => {
    if (file && !places.has(file.id)) places.set(file.id, place);
  });
  const pages: KeptPage[] = [];
  for (const page of board.pages) {
    const file = page.doc === null ? -1 : places.get(page.doc);
    if (file === undefined) continue;
    pages.push([
      page.key,
      file,
      page.page,
      page.turn,
      page.size[0],
      page.size[1],
    ]);
  }
  const kept = new Set(pages.map(([key]) => key));
  const keep = (key: string | null) =>
    key !== null && kept.has(key) ? key : null;
  return {
    v: 1,
    files: files.map((file) => (file ? file.pages : -1)),
    pages,
    cuts: board.cuts.filter((key) => kept.has(key)),
    selected: board.selected.filter((key) => kept.has(key)),
    anchor: keep(board.anchor),
    focus: keep(board.focus),
  };
}

const isText = (value: unknown, most: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= most;

const isCount = (value: unknown, most: number): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 0 &&
  (value as number) <= most;

const isSide = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value > 0 &&
  value <= 100_000;

/**
 * The Board `raw` keeps, put back onto `files`, or null when it can't be:
 * `raw` isn't a kept Board, the files aren't the ones it was made from (a
 * different number of them, or one with a different number of pages), or
 * one it uses isn't open, or one it didn't use now is. What it holds is checked as anything read back
 * is: a page out of its file, a turn that isn't one, a key twice.
 */
export function restoreBoard(
  raw: unknown,
  files: readonly FileSlot[],
): Board | null {
  if (!raw || typeof raw !== 'object') return null;
  const kept = raw as Partial<Record<keyof KeptBoard, unknown>>;
  if (
    kept.v !== 1 ||
    !Array.isArray(kept.files) ||
    kept.files.length !== files.length ||
    kept.files.length > MAX_FILES ||
    !Array.isArray(kept.pages) ||
    kept.pages.length > MAX_PLAN_PAGES
  ) {
    return null;
  }
  // The same files, each as long as it was. One that wasn't open then
  // must not be now, as its pages would be missing.
  for (const [place, count] of kept.files.entries()) {
    const file = files[place];
    if (count === -1) {
      if (file) return null;
      continue;
    }
    if (!isCount(count, MAX_PLAN_PAGES) || !file || file.pages !== count) {
      return null;
    }
  }
  const pages: BoardPage[] = [];
  const keys = new Set<string>();
  for (const entry of kept.pages) {
    if (!Array.isArray(entry) || entry.length !== 6) return null;
    const [key, place, page, turn, width, height] = entry as unknown[];
    if (!isText(key, MAX_KEY) || keys.has(key)) return null;
    if (!TURNS.includes(turn as number)) return null;
    if (!isSide(width) || !isSide(height)) return null;
    let doc: PdfId | null = null;
    if (place === -1) {
      if (page !== 0) return null;
    } else {
      if (!isCount(place, files.length - 1)) return null;
      const file = files[place];
      if (!file || kept.files[place] === -1) return null;
      if (!isCount(page, file.pages - 1)) return null;
      doc = file.id;
    }
    keys.add(key);
    pages.push({
      key,
      doc,
      page: page as number,
      turn: turn as Turn,
      size: [width, height],
    });
  }
  const keyList = (value: unknown) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.filter((key): key is string => keys.has(key as string)),
          ),
        ]
      : [];
  const oneKey = (value: unknown) =>
    typeof value === 'string' && keys.has(value) ? value : null;
  const board = boardOf(pages);
  const cuts = new Set(keyList(kept.cuts));
  return {
    ...board,
    // A cut is never before the first page, and comes in the Board's order.
    cuts: pages.slice(1).flatMap(({ key }) => (cuts.has(key) ? [key] : [])),
    selected: keyList(kept.selected),
    anchor: oneKey(kept.anchor),
    focus: oneKey(kept.focus),
  };
}

/**
 * How the ids of `before` become those of `after`, place by place, when
 * they are the same files, each with as many pages; else null. Files not
 * open in both are left out.
 */
export function idsMoved(
  before: readonly FileSlot[],
  after: readonly FileSlot[],
): Map<PdfId, PdfId> | null {
  if (before.length !== after.length) return null;
  const moved = new Map<PdfId, PdfId>();
  for (const [place, was] of before.entries()) {
    const now = after[place];
    if (!was && !now) continue;
    if (!was || !now || was.pages !== now.pages) return null;
    moved.set(was.id, now.id);
  }
  return moved;
}

/** `board` with its pages' files renamed by `moved`; null if a page's file
 *  isn't there to rename. The same Board when nothing changes. */
function boardMoved(board: Board, moved: ReadonlyMap<PdfId, PdfId>) {
  let changed = false;
  const pages: BoardPage[] = [];
  for (const page of board.pages) {
    if (page.doc === null) {
      pages.push(page);
      continue;
    }
    const doc = moved.get(page.doc);
    if (doc === undefined) return null;
    if (doc !== page.doc) changed = true;
    pages.push(doc === page.doc ? page : { ...page, doc });
  }
  return changed ? { ...board, pages } : board;
}

/**
 * A Board's whole history with its files renamed by `moved` (see
 * `idsMoved`), as when the tab comes back to the front and its files open
 * again under new ids; null if any Board in it names a file not there.
 * The same history when no id changes.
 */
export function historyMoved(
  history: BoardHistory,
  moved: ReadonlyMap<PdfId, PdfId>,
): BoardHistory | null {
  const move = (board: Board) => boardMoved(board, moved);
  const now = move(history.now);
  const past = history.past.map(move);
  const future = history.future.map(move);
  if (!now || past.includes(null) || future.includes(null)) return null;
  const same = (boards: (Board | null)[], were: Board[]) =>
    boards.every((board, i) => board === were[i]);
  if (
    now === history.now &&
    same(past, history.past) &&
    same(future, history.future)
  ) {
    return history;
  }
  return {
    past: past as Board[],
    now,
    future: future as Board[],
    words: history.words,
  };
}

/** An open file of the screen's, by the key it keeps while it is given. */
export interface OpenFile {
  key: string;
  id: PdfId;
  pages: number;
}

/**
 * A Board's history once the screen's open files are no longer `before`
 * but `after`: a file opened again as it was (the same key and as many
 * pages) keeps its pages, under its new id; a file gone takes its pages
 * with it; a file new, or opened again with another number of pages, has
 * its pages (`pagesOf`) put at the end. Pages only move with their file,
 * so undo is kept; with pages gone or added, undo starts again from here,
 * as the Boards before would name pages that aren't there. The same
 * history when nothing changes.
 */
export function followFiles(
  history: BoardHistory,
  before: readonly OpenFile[],
  after: readonly OpenFile[],
  pagesOf: (file: OpenFile) => BoardPage[],
): BoardHistory {
  const now = new Map(after.map((file) => [file.key, file]));
  const moved = new Map<PdfId, PdfId>();
  const gone = new Set<PdfId>();
  for (const was of before) {
    const is = now.get(was.key);
    if (is && is.pages === was.pages) moved.set(was.id, is.id);
    else gone.add(was.id);
  }
  const kept = new Set(
    before.flatMap((was) => (gone.has(was.id) ? [] : [was.key])),
  );
  const added = after.filter((file) => !kept.has(file.key));
  if (gone.size === 0 && added.length === 0) {
    return historyMoved(history, moved) ?? history;
  }
  const staying = history.now.pages.filter(
    (page) => page.doc === null || !gone.has(page.doc),
  );
  const pages = [
    ...staying.map((page) =>
      page.doc === null
        ? page
        : { ...page, doc: moved.get(page.doc) ?? page.doc },
    ),
    ...added.flatMap(pagesOf),
  ];
  const keys = new Set(pages.map((page) => page.key));
  const keep = (key: string | null) =>
    key !== null && keys.has(key) ? key : null;
  const board: Board = {
    pages,
    cuts: history.now.cuts.filter(
      (key) => keys.has(key) && key !== pages[0]?.key,
    ),
    selected: history.now.selected.filter((key) => keys.has(key)),
    anchor: keep(history.now.anchor),
    focus: keep(history.now.focus),
  };
  return { past: [], now: board, future: [], words: [] };
}

/**
 * What a kept Board would save, as a short text that is the same exactly
 * when the save would be: its pages, in order, with their files by place,
 * turns and sizes, and where it is cut. What is chosen, and the pages'
 * keys, don't change a save, so they aren't in it.
 */
export function workOf(kept: KeptBoard): string {
  // FNV-1a, 32 bits, over each page's numbers and the cuts' places, so a
  // Board of thousands of pages gives a short text to keep and compare.
  let hash = 0x811c9dc5;
  const add = (value: number) => {
    const text = String(value);
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0x2c;
    hash = Math.imul(hash, 0x01000193);
  };
  const cuts = new Set(kept.cuts);
  for (const [key, file, page, turn, width, height] of kept.pages) {
    add(file);
    add(page);
    add(turn);
    add(width);
    add(height);
    add(cuts.has(key) ? 1 : 0);
  }
  add(kept.pages.length);
  return `${kept.pages.length}:${(hash >>> 0).toString(36)}`;
}

// The strip along the bottom of a PDF screen: how its latest run is going,
// then what it made.

/** A run's job, as the strip needs it (a ToolJob has more). */
export interface StripJob {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number | null;
  input: string;
  outputs: string[];
  note?: string;
  error?: string;
  savedTo?: 'beside' | 'download-folder';
  savedWhy?: SaveWhy;
}

/** One file a run made, by its job and place among the job's outputs. */
export interface Made {
  jobId: string;
  index: number;
  name: string;
}

export type StripState =
  | { state: 'working'; line: string; progress: number | null }
  | {
      state: 'done' | 'partly' | 'failed' | 'cancelled';
      line: string;
      made: Made[];
      /** Anything the person should know about what was made. */
      note: string;
      /** Why what was made isn't beside its original, when it isn't for a
       *  reason of its own (see savedLine): none when it is, or when Save
       *  Results put it in the Download Folder. */
      saved?: string;
    };

/** Said when a run was stopped before it finished. */
export const STOPPED = 'Stopped. Nothing was saved.';

/** What the files `names` are, together, counted: "PDFs", "pictures",
 *  "files" when they are of several kinds. */
export function madeNoun(names: readonly string[]): string {
  const kinds = new Set(names.map(fileKindOf));
  const [only] = kinds;
  if (kinds.size !== 1) return 'files';
  return {
    pdf: 'PDFs',
    image: 'pictures',
    video: 'videos',
    audio: 'sound files',
    document: 'documents',
    file: 'files',
  }[only];
}

/**
 * What the strip says of a run's `jobs` (its latest run's): while any is
 * under way, how far along they are together; then what was made, what
 * failed and why, or that it was stopped. `doing` and `done` are the
 * tool's words for its runs: "Saving", "Saved". `detail` is added to a
 * single result's line: "12 pages".
 */
export function stripOf(
  jobs: readonly StripJob[],
  words: { doing: string; done: string; detail?: string },
): StripState | null {
  if (jobs.length === 0) return null;
  const under = jobs.filter(
    (job) => job.status === 'queued' || job.status === 'running',
  );
  if (under.length > 0) {
    const known = jobs.map((job) =>
      job.status === 'running'
        ? job.progress
        : job.status === 'queued'
          ? 0
          : 100,
    );
    const progress = known.every((value) => value !== null)
      ? Math.round(
          (known as number[]).reduce((sum, value) => sum + value, 0) /
            known.length,
        )
      : null;
    const what = jobs.length === 1 ? jobs[0].input : `${jobs.length} files`;
    return { state: 'working', line: `${words.doing} ${what}…`, progress };
  }
  const made = jobs.flatMap((job) =>
    job.status === 'done'
      ? job.outputs.map((name, index) => ({ jobId: job.id, index, name }))
      : [],
  );
  const failed = jobs.filter((job) => job.status === 'failed');
  // Why each file made was saved away, said once for those saved away for
  // the same reason; and each run's note without the core's sentence on
  // where it went (see noteWithoutFolder), so it is said once, in full, and
  // never for a run that made nothing.
  const lineOf = (job: StripJob) =>
    job.status === 'done' && job.outputs.length > 0 ? savedLine(job) : null;
  const saved = [
    ...new Set(
      jobs.flatMap((job) => {
        const line = lineOf(job);
        return line ? [line] : [];
      }),
    ),
  ].join(' ');
  const savedPart = saved ? { saved } : {};
  const note = [
    ...new Set(
      jobs.flatMap((job) => {
        const shown = job.status === 'done' ? noteWithoutFolder(job.note) : '';
        return shown ? [shown] : [];
      }),
    ),
  ].join(' ');
  const madeLine =
    made.length === 1
      ? `${words.done} ${made[0].name}${words.detail ? ` · ${words.detail}` : ''}`
      : `${words.done} ${made.length} ${madeNoun(made.map(({ name }) => name))}`;
  if (failed.length === 0) {
    if (made.length > 0) {
      return { state: 'done', line: madeLine, made, note, ...savedPart };
    }
    // Finished with nothing to make, as a PDF already as small as it gets:
    // the run says why, rather than that it was stopped.
    if (note && jobs.every((job) => job.status === 'done')) {
      return { state: 'done', line: note, made, note: '' };
    }
    return { state: 'cancelled', line: STOPPED, made, note };
  }
  const why = failed[0].error?.trim() || 'Something went wrong.';
  if (made.length > 0) {
    return {
      state: 'partly',
      line: `${madeLine} · ${failed.length === 1 ? `${failed[0].input} failed: ${why}` : `${failed.length} failed`}`,
      made,
      note,
      ...savedPart,
    };
  }
  return { state: 'failed', line: why, made, note };
}

/**
 * What the strip tells a screen reader, in its status line: why a run
 * failed, or its line, with why what it made was saved away from its
 * original (see StripState.saved) heard with it.
 */
export function stripHeard(said: StripState | null, error: string): string {
  if (error) return error;
  if (!said) return '';
  const saved = said.state === 'working' ? undefined : said.saved;
  return [said.line, saved].filter(Boolean).join(' ');
}

/**
 * What a Desk does with files given to it (dropped anywhere on it, pasted,
 * chosen): a Desk that takes several adds them; one that takes one file
 * puts them in place of the one it has, unless it is holding on to that
 * one (work on it not yet saved, or a run under way), when it offers them
 * a tab of their own instead, so nothing is lost.
 */
export function deskTakes({
  several,
  open,
  holding,
}: {
  several: boolean;
  /** It has a file already. */
  open: boolean;
  holding: boolean;
}): 'add' | 'offer' {
  return !several && open && holding ? 'offer' : 'add';
}

/** What a screen was given, and how it was set, when its files came. */
export interface DeskStart {
  /** The files, by key, in order. */
  files: readonly string[];
  /** What the person can choose there, as one text (see choicesText). */
  choices: string;
}

/** A screen's choices as one text, to tell whether any was changed. */
export const choicesText = (choices: readonly unknown[]): string =>
  JSON.stringify(choices);

/**
 * Whether something was done on a screen since its files came, `first`, so
 * that it is worth keeping in History: a choice made, a file added beside
 * another, or the files put in another order. Only opening a file isn't,
 * nor is closing one of several; a file put in place of every one there was
 * is a new start (see startOf).
 */
export function deskTouched(first: DeskStart, now: DeskStart): boolean {
  if (now.choices !== first.choices) return true;
  const left = first.files.filter((key) => now.files.includes(key));
  return left.join('\n') !== now.files.join('\n');
}

/** What to tell a change from: how things stood when the files came, or how
 *  they stand now, where none of those files is there any more. */
export const startOf = (first: DeskStart | null, now: DeskStart): DeskStart =>
  first?.files.some((key) => now.files.includes(key)) ? first : now;
