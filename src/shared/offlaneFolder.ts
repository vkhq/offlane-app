// SPDX-License-Identifier: GPL-3.0-or-later
// The Offlane folder, as the main window's first start, Home and Settings ›
// Offlane Folder show it: one folder where results, settings and everything
// the person makes are saved, so it can be copied to another Mac. The
// folder has one owner, the core (`folder.*`); here are only the page's
// messages, what main tells the page of the core's answers, and the words
// the pages show.
//
// A page never names a folder, and is never told where one is: main keeps
// the folder a page is shown, and the page asks main to use "the one shown".
// What it is told is the folder as words from the home folder, as the
// Notes Folder does.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import type { FolderTraceEntry } from './folderTrace';
import {
  FOLDER_REFUSALS,
  type FolderInside,
  type FolderPick,
  type FolderUse,
  type FolderView,
  OLD_NOTES,
} from 'offlane-core/shared/folder/api';
import { KINDS } from 'offlane-core/shared/folder/kinds';
import { ONE_FILES } from 'offlane-core/shared/folder/oneFiles';
import { folderPasswordProblem } from 'offlane-core/shared/folder/password';
import {
  type PickNote,
  PICK_NOTES,
  namesOf,
  within,
} from 'offlane-core/shared/folder/pick';
import {
  FOLDER_STATE_WORDS,
  FOLDER_STATES,
  type FolderState,
  type Part,
  type PrivateState,
} from 'offlane-core/shared/folder/saving';
import {
  type FolderInsideView,
  type FolderOpenChoice,
  type FolderOpeningView,
  insideView,
  openingView,
} from './folderOpening';
import { folderWords } from './recordings';

/** The main window's messages for the Offlane folder: choosing it, on
 *  first start, from Home and in Settings, and what Settings › Offlane
 *  Folder does with it. */
export const OFFLANE_FOLDER_IPC = {
  /** How the folder stands, without where it is. */
  state: 'offlane-folder:state',
  /** Judges the folder Offlane suggests, and keeps it to be used. */
  suggest: 'offlane-folder:suggest',
  /** Shows macOS's folder dialog for a new folder, judges the one chosen,
   *  and keeps it to be used. */
  change: 'offlane-folder:change',
  /** Shows the dialog for an Offlane folder made before, on this Mac or
   *  another, judges it, and keeps it to be used. */
  open: 'offlane-folder:open',
  /** Uses the folder last kept for this page. */
  use: 'offlane-folder:use',
  /** Sets the folder's password, which locks what's private in it. */
  setPassword: 'offlane-folder:set-password',
  /** Types the password of a folder that has one, on this Mac. */
  unlock: 'offlane-folder:unlock',
  /** How the folder stands, as Settings shows it: when it was last saved,
   *  what it is missing, and where results are saved. */
  details: 'offlane-folder:details',
  /** How much the folder holds on the disk. */
  size: 'offlane-folder:size',
  /** Shows macOS's folder dialog, judges the place picked for the folder
   *  to move to, and keeps it to be moved to. */
  move: 'offlane-folder:move',
  /** Moves the folder to the place last kept for this page. */
  confirmMove: 'offlane-folder:confirm-move',
  /** Another Mac named the folder; the person said to use it here. */
  useHere: 'offlane-folder:use-here',
  check: 'offlane-folder:check',
  stop: 'offlane-folder:stop',
  /** Shows the folder in Finder. */
  reveal: 'offlane-folder:reveal',
  /** Saves results in the folder's `data` from now on. */
  resultsHere: 'offlane-folder:results-here',
  /** Sets a new password for a folder that has one: with the one it has
   *  now, or without it on a Mac that keeps the folder's key. */
  changePassword: 'offlane-folder:change-password',
  /** Puts where the folder was before its last move in the Trash. */
  trashOld: 'offlane-folder:trash-old',
  /** Leaves where the folder was before its last move as it is. */
  keepOld: 'offlane-folder:keep-old',
} as const;

/** How the folder stands, as the page is told. */
export interface FolderPageView {
  state: FolderState;
  /** What to say of `state`, in the core's words. */
  words: string;
  /** Whether what is private is saved to the folder: `unknown` until the
   *  core has read the folder's own file, as just after it is chosen. */
  private: PrivateState;
  /** What to say of `private`, in the core's words. */
  privateWords: string;
  /** The folder in use as words from the home folder ("~/Offlane"), or
   *  null when there is none. */
  where: string | null;
  /** What the person should know of where it is, as sentences. */
  notes: string[];
  /** Set while a folder that was in use already is being taken in. */
  opening?: FolderOpeningView;
  /** Set where the launcher's scripts folder in use is this folder's own
   *  (support/scripts), as main finds comparing the two paths whole: the
   *  page, which has neither, then suggests no other. */
  scriptsInFolder?: true;
}

/** A folder the page may use, as the page is told. */
export interface FolderPickView {
  /** Make a new folder, open one made before, or make one inside it. */
  use: FolderUse;
  /** Where the folder used would be, as words from the home folder. */
  where: string;
  /** An Offlane folder already inside the one picked, as words, if any. */
  found: string | null;
  /** For an Offlane folder found inside the folder the person chose to
   *  open, the folder they chose, as words; null otherwise. */
  chosen?: string | null;
  /** What the person should know of where it is, as sentences: a cloud
   *  folder, another disk, or a place macOS asks about. */
  notes: string[];
  /** For an Offlane folder already: what it holds, or null when that
   *  couldn't be read. */
  inside?: FolderInsideView | null;
}

/** What a password set is answered with. */
export interface FolderPasswordView {
  view: FolderPageView;
  /** Said once a password is made, so nobody learns it too late. */
  note: string;
}

/** Where Settings › Launcher › Save Results puts every tool's results:
 *  the save folder, or beside the file a tool ran on where it can; null
 *  while that isn't known. */
export type SaveResults = 'folder' | 'beside' | null;

/** The setting as the launcher's settings give it; not known for anything
 *  else, so nothing is said of a place that may be wrong. */
export function saveResultsOf(settings: unknown): SaveResults {
  const save = isRecord(settings) ? settings.saveResults : null;
  return save === 'folder' || save === 'beside' ? save : null;
}

/** Where results are saved, as the page is told. */
export interface ResultsPlace {
  /** The save folder, as words from the home folder. */
  place: string;
  /** Whether it is inside the Offlane folder, so it moves with it. */
  inFolder: boolean;
}

/** How the folder stands, as Settings › Offlane Folder shows it. */
export interface FolderDetailsView extends FolderPageView {
  /** The folder Offlane suggests when there is none, as words. */
  suggested: string;
  /** Whether that is the folder Stop Using just let go of, rather than
   *  the one Offlane suggests on a new install, so its caption says so. */
  suggestedLeft: boolean;
  /** When something was last saved (ms), or null. */
  savedAt: number | null;
  /** Changes not yet saved. */
  waiting: number;
  /** Files that need a newer Offlane, and files that couldn't be read. */
  newer: number;
  damaged: number;
  /** The parts that hold them, and the parts the folder is missing, as
   *  words. */
  newerIn: string[];
  damagedIn: string[];
  missingIn: string[];
  /** Where the folder is being moved from and to, as words, while it is. */
  moving: { from: string; to: string } | null;
  /** Where results are saved; null while there is no folder, or the
   *  setting couldn't be read. */
  results: ResultsPlace | null;
  /** Where Settings › Launcher › Save Results puts results, with a folder
   *  in use or without one; null while that isn't known. */
  saveResults: SaveResults;
  /** Where the folder was before its last move, left whole there, as
   *  words; null when there is none to offer for the Trash. */
  old: string | null;
  /** Where results go if the folder stops being used now, as words, for
   *  Stop Using to say before it is pressed; null when they stay where they
   *  are, or the core can't tell yet. */
  resultsGoBackTo: string | null;
}

/** What an action in Settings answers: the folder as it now stands, and
 *  what to tell the person, if anything. */
export interface FolderDone {
  view: FolderDetailsView;
  said: string | null;
}

/**
 * How the folder stands, in short, for what is worked out from it and must
 * be asked for again as it changes, such as what this Mac still needs:
 * which folder, its state, whether what is private in it can be read, and
 * how much of it is still to be taken in. A poll that finds the folder as
 * it was gives the same, so nothing is asked again for it.
 */
export const folderStandsKey = (view: FolderPageView): string =>
  JSON.stringify([
    view.where,
    view.state,
    view.private,
    view.opening?.leftCount ?? null,
    view.opening?.waitsForPassword ?? null,
  ]);

/** How much the folder holds on the disk. */
export interface FolderSize {
  bytes: number;
  files: number | null;
}

/** What the main window's preload exposes as `window.offlaneFolder`. */
export interface OfflaneFolderApi {
  state(): Promise<FolderPageView>;
  suggest(): Promise<FolderPickView>;
  /** Null when the dialog was closed without a choice. */
  change(): Promise<FolderPickView | null>;
  /** Null when the dialog was closed without a choice. */
  open(): Promise<FolderPickView | null>;
  /** `choice` only for an Offlane folder already, which is opened as it
   *  says. */
  use(choice?: FolderOpenChoice): Promise<FolderPageView>;
  setPassword(password: string): Promise<FolderPasswordView>;
  unlock(password: string): Promise<FolderPageView>;
  details(): Promise<FolderDetailsView>;
  /** Null when it couldn't be measured. */
  size(): Promise<FolderSize | null>;
  /** Where the folder would go, to be confirmed; null when the dialog was
   *  closed without a choice. */
  move(): Promise<FolderPickView | null>;
  confirmMove(): Promise<FolderDone>;
  useHere(): Promise<FolderDone>;
  check(): Promise<FolderDone>;
  stop(): Promise<FolderDone>;
  reveal(): Promise<void>;
  resultsHere(): Promise<FolderDone>;
  /** `current` is left out where the person has forgotten it. */
  changePassword(change: FolderPasswordChange): Promise<FolderPasswordView>;
  trashOld(): Promise<FolderDone>;
  keepOld(): Promise<FolderDone>;
  /** Reports a moment of the folder's screens for main to write: there
   *  only while the app was started with OFFLANE_TRACE=folder (see
   *  folderTrace.ts). */
  trace?: (entry: FolderTraceEntry) => void;
}

/** A new password for a folder that has one, as the page sends it. */
export interface FolderPasswordChange {
  password: string;
  /** The password the folder has now, where the person knows it. */
  current?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const USES: readonly FolderUse[] = ['make', 'open', 'inside'];
const PRIVATE_STATES: readonly PrivateState[] = [
  'saved',
  'no-password',
  'locked',
  'unknown',
];

/** A real, absolute path, or null: the core answers with nothing else. */
const pathOf = (value: unknown): string | null =>
  typeof value === 'string' && namesOf(value) !== null ? value : null;

/** The notes the core sent, as sentences, each said once. One this app
 *  doesn't know is left out, as it has nothing to say for it. */
export function noteWords(notes: unknown): string[] {
  if (!Array.isArray(notes)) return [];
  const known = notes.filter((note): note is PickNote =>
    Object.hasOwn(PICK_NOTES, String(note)),
  );
  return [...new Set(known)].map((note) => PICK_NOTES[note]);
}

/** What the page is told when the core's answer isn't one: no folder, so
 *  the page asks for one, as it does before any is chosen. */
const NONE: FolderPageView = {
  state: 'none',
  words: 'No Offlane folder yet.',
  private: 'no-password',
  privateWords: '',
  where: null,
  notes: [],
};

/** The folder in use, from the core's answer, for main alone. */
export const folderPathOf = (answer: unknown): string | null =>
  isRecord(answer) ? pathOf(answer.path) : null;

/** What is said of a folder in use that the core hasn't read yet. */
export const FOLDER_OPENING_WORDS = 'Opening your Offlane folder…';

/**
 * The state the page is told of a folder in use: the core's, where it is
 * one this app knows and the folder is there. The core answers a folder
 * it has only just been given to use, before it has read it, as `none`
 * with its path, and a state this app doesn't know yet may be anything:
 * neither is told as none, as the folder is there, and the page mustn't
 * ask for another. One not read yet is told as being made ready, which
 * writes nothing yet; one not known, as one that needs checking.
 */
function stateOf(path: string | null, raw: unknown): FolderState {
  if (path === null) return 'none';
  if (!FOLDER_STATES.includes(raw as FolderState)) return 'damaged';
  return raw === 'none' ? 'migrating' : (raw as FolderState);
}

/**
 * What the page is told of `folder.state`: the folder as words from the
 * home folder, never where it is, and a folder in use never as none (see
 * `stateOf`).
 */
export function folderPageView(answer: unknown, home: string): FolderPageView {
  if (!isRecord(answer)) return NONE;
  const path = pathOf(answer.path);
  const state = stateOf(path, answer.state);
  // The core's words for none would say there is no folder.
  const notRead = path !== null && answer.state === 'none';
  return {
    state,
    words: notRead
      ? FOLDER_OPENING_WORDS
      : typeof answer.words === 'string' && answer.words !== ''
        ? answer.words
        : path === null
          ? NONE.words
          : FOLDER_STATE_WORDS[state],
    // One this app doesn't know is told as not known yet, never as having
    // no password, which would ask for one to be set.
    private: PRIVATE_STATES.includes(answer.private as PrivateState)
      ? (answer.private as PrivateState)
      : path === null
        ? NONE.private
        : 'unknown',
    privateWords:
      typeof answer.privateWords === 'string' ? answer.privateWords : '',
    where: path === null ? null : folderWords(path, home),
    notes: path === null ? [] : noteWords(answer.notes),
    ...opening(path === null ? null : answer.opening, answer.private),
  };
}

/** How taking in a folder stands, where it is under way. */
const opening = (raw: unknown, privateState: unknown) => {
  const view = openingView(raw, privateState === 'locked', PART_WORDS);
  return view === null ? {} : { opening: view };
};

/**
 * The pick in the core's answer to `folder.choose` asked without `use`,
 * checked, for main to keep; null when it isn't one.
 */
export function pickOf(answer: unknown): FolderPick | null {
  if (!isRecord(answer) || answer.done !== false || !isRecord(answer.pick)) {
    return null;
  }
  const { use, notes, found } = answer.pick;
  const path = pathOf(answer.pick.path);
  if (path === null || !USES.includes(use as FolderUse)) return null;
  const kept = Array.isArray(notes)
    ? notes.filter((note): note is PickNote =>
        Object.hasOwn(PICK_NOTES, String(note)),
      )
    : [];
  const inside = use === 'inside' ? pathOf(found) : null;
  if (use === 'inside') {
    return {
      use,
      path,
      notes: kept,
      ...(inside !== null && { found: inside }),
    };
  }
  // What an Offlane folder already holds is kept as the core said it, and
  // read as untrusted each time the page is told it (`insideView`).
  const held = answer.pick.inside;
  return use === 'open'
    ? {
        use,
        path,
        notes: kept,
        ...(isRecord(held) && { inside: held as unknown as FolderInside }),
      }
    : { use: 'make', path, notes: kept };
}

/** What the page is told of a pick: words, never where it is. `chosen` is
 *  the folder the person chose, where the pick was found inside it. */
export const pickView = (
  pick: FolderPick,
  home: string,
  chosen?: string,
): FolderPickView => ({
  use: pick.use,
  where: folderWords(pick.path, home),
  found:
    pick.use === 'inside' && pick.found !== undefined
      ? folderWords(pick.found, home)
      : null,
  notes: noteWords(pick.notes),
  ...(pick.use === 'open' && { inside: insideView(pick.inside) }),
  ...(chosen !== undefined && { chosen: folderWords(chosen, home) }),
});

/** The view in the core's answer to `folder.choose` once it was done. */
export const chosenViewOf = (answer: unknown): FolderView | null =>
  isRecord(answer) && answer.done === true && isRecord(answer.view)
    ? (answer.view as unknown as FolderView)
    : null;

/** The longest password the page may send; the core takes no longer. */
export const MAX_FOLDER_PASSWORD = 1000;

/** A password the page sent, checked: text, not empty, and no longer than
 *  the core takes. Whether it is a good one, the core says. */
export function passwordParam(raw: unknown): string {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > MAX_FOLDER_PASSWORD
  ) {
    throw new Error('Invalid request');
  }
  return raw;
}

/**
 * A password change the page sent, checked: the new password and the
 * current one, if it was given, each text the core takes, and nothing else.
 * Whether the current one is right, the core says.
 */
export function passwordChangeParam(raw: unknown): FolderPasswordChange {
  if (!isRecord(raw)) throw new Error('Invalid request');
  const { password, current, ...rest } = raw;
  if (Object.keys(rest).length > 0) throw new Error('Invalid request');
  return {
    password: passwordParam(password),
    ...(current !== undefined && { current: passwordParam(current) }),
  };
}

/** Said when a new password and its second typing differ; the second
 *  field is the one to type again. */
export const PASSWORDS_DIFFER = 'The two passwords aren’t the same.';

/** Why a new password can't be set, said before it is sent: the core's
 *  own rules, and the two typings must match. Null when it can. */
export function newPasswordProblem(
  password: string,
  again: string,
): string | null {
  const problem = folderPasswordProblem(password);
  if (problem !== null) return `${problem}.`;
  return password === again ? null : PASSWORDS_DIFFER;
}

/** Said when a new password is asked for without the current one, where
 *  the person didn't say they forgot it. */
export const CURRENT_FIRST = 'Type the current password first.';

/**
 * A new password for a folder that has one, as the page sends it, or why it
 * can't be sent: the new one must be one the core takes, typed twice the
 * same, and the current one typed unless the person forgot it, in which
 * case it is left out altogether.
 */
export function passwordChangeOf(fields: {
  password: string;
  again: string;
  current: string;
  forgot: boolean;
}): { change: FolderPasswordChange } | { problem: string } {
  const problem = newPasswordProblem(fields.password, fields.again);
  if (problem !== null) return { problem };
  if (fields.forgot) return { change: { password: fields.password } };
  if (fields.current === '') return { problem: CURRENT_FIRST };
  return { change: { password: fields.password, current: fields.current } };
}

/** Said when the folder picked to open, named as words, isn't an Offlane
 *  folder and holds none. */
export const notAnOfflaneFolder = (where: string): string =>
  `${where} isn’t an Offlane folder. Choose the folder you copied, or use a new one.`;

/** Said when the folder picked to open, named as words, isn't an Offlane
 *  folder but holds more than one, so which to open is the person's to
 *  say. */
export const severalOfflaneFolders = (where: string): string =>
  `${where} holds more than one Offlane folder. Choose the one to open.`;

/** Said of an Offlane folder found inside the one the person chose, named
 *  as words, as the screen that opens it shows it. */
export const foundInsideWords = (chosen: string): string =>
  `Found inside ${chosen}, the folder you chose.`;

/** Said when Use This Folder comes with no folder shown to use. */
export const NOTHING_TO_USE = 'Choose a folder first.';

// ---- Settings › Offlane Folder

/**
 * Each part of the folder, as the person knows it. A part a later core adds
 * isn't named here until the app knows it, and is left out of what is said
 * rather than shown by its name in the code.
 */
export const PART_WORDS: Readonly<Record<Part | 'scripts', string>> = {
  settings: 'settings',
  shortcuts: 'aliases, hotkeys and pins',
  thisMac: 'this Mac’s own settings',
  quicklink: 'quicklinks',
  scheme: 'colour schemes',
  layout: 'window layouts',
  session: 'work session lists',
  choice: 'translate pairs, characters and dictation words',
  scripts: 'scripts',
  snippet: 'snippets',
  recipe: 'recipes',
  rule: 'folder rules',
  pad: 'Pad pages',
  padPicture: 'Pad’s pictures',
  signature: 'signatures',
  history: 'History',
  learnt: 'learnt ranking and calculator history',
};

const isNamedPart = (value: unknown): value is Part | 'scripts' =>
  typeof value === 'string' && Object.hasOwn(PART_WORDS, value);

/** Whether a part is locked with the folder's password, as the core
 *  saves it. Scripts are the person's own files, and never locked. */
const isLocked = (part: Part | 'scripts'): boolean =>
  part !== 'scripts' &&
  (Object.hasOwn(KINDS, part)
    ? KINDS[part as keyof typeof KINDS].locked
    : ONE_FILES[part as keyof typeof ONE_FILES].locked);

const PARTS = Object.keys(PART_WORDS) as (Part | 'scripts')[];

/** What anyone with a copy of the folder can read. */
export const READABLE_PARTS = PARTS.filter((part) => !isLocked(part));
/** What only the folder's password opens. */
export const LOCKED_PARTS = PARTS.filter(isLocked);

/** What is never saved to the folder, whatever is chosen: what the core
 *  lists as never going in. */
export const NEVER_SAVED =
  'Passwords typed in tools, your Offlane sign-in, connected AI apps and their keys, macOS permissions, approval to run a script, toolkits, engines and caches.';

/**
 * What is kept out of the folder until the person turns it on, by what the
 * core calls it in its list of where everything belongs, and as the page
 * says it. A test fails when the core keeps out something more, so the
 * page never calls it saved or never saved.
 */
export const WHEN_TURNED_ON: Readonly<Record<string, string>> = {
  'Clipboard history': 'clipboard history',
  'What Speak to Type typed': 'what Speak to Type typed',
  'How much Speak to Type typed each day': 'what Speak to Type typed',
  'Pictures copied': 'pictures copied',
};

/** What is kept out until turned on, as the page lists it. */
export const NOT_SAVED_UNLESS_ON = [...new Set(Object.values(WHEN_TURNED_ON))];

/** "a, b and c", the first word with a capital. */
export function listWords(words: readonly string[]): string {
  if (words.length === 0) return '';
  const all =
    words.length === 1
      ? words[0]
      : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return all.charAt(0).toUpperCase() + all.slice(1);
}

/** A list as a sentence of its own, its full stop part of the text, so a
 *  screen reader reads it as one. Empty when the list is. */
export const listSentence = (words: readonly string[]): string => {
  const list = listWords(words);
  return list === '' ? '' : `${list}.`;
};

/** The parts named in a list from the core, as words, each once. */
const partWords = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter(isNamedPart))].map((part) => PART_WORDS[part])
    : [];

const countOf = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;

/** Where results are saved, from the save folder and the Offlane folder,
 *  both as they are. */
export function resultsPlace(
  saveFolder: string | null,
  folder: string | null,
  home: string,
): ResultsPlace | null {
  if (folder === null || saveFolder === null) return null;
  return {
    place: folderWords(saveFolder, home),
    inFolder: within(saveFolder, folder),
  };
}

/**
 * What Settings is told of the core's `folder.state` answer: what the
 * first start is told, and besides it every count a count and every path
 * as words from the home folder. `suggested` is the folder Offlane
 * suggests, and `saveFolder` where results are saved, both as they are;
 * `suggestedLeft` whether the one suggested is the folder just let go of.
 */
export function folderDetailsView(
  answer: unknown,
  options: {
    home: string;
    suggested: string;
    saveFolder: string | null;
    suggestedLeft?: boolean;
    saveResults?: SaveResults;
  },
): FolderDetailsView {
  const { home } = options;
  const page = folderPageView(answer, home);
  const view = isRecord(answer) ? answer : {};
  const folder = page.where === null ? null : pathOf(view.path);
  const moving = isRecord(view.moving) ? view.moving : null;
  const from = moving ? pathOf(moving.from) : null;
  const to = moving ? pathOf(moving.to) : null;
  return {
    ...page,
    suggested: folderWords(options.suggested, home),
    suggestedLeft: options.suggestedLeft === true,
    savedAt:
      typeof view.savedAt === 'number' &&
      Number.isFinite(view.savedAt) &&
      view.savedAt > 0
        ? view.savedAt
        : null,
    waiting: countOf(view.waiting),
    newer: countOf(view.newer),
    damaged: countOf(view.damaged),
    newerIn: partWords(view.newerIn),
    damagedIn: partWords(view.damagedIn),
    missingIn: partWords(view.missingIn),
    moving:
      folder !== null && from !== null && to !== null
        ? { from: folderWords(from, home), to: folderWords(to, home) }
        : null,
    results: resultsPlace(options.saveFolder, folder, home),
    saveResults: options.saveResults ?? null,
    old: oldWords(folder, view.old, home),
    resultsGoBackTo: goBackWords(folder, view.resultsGoBackTo, home),
  };
}

/** The places the core says results go back to once the folder is
 *  stopped: where they were saved before, or the Download Folder. */
const GO_BACK_KINDS: readonly unknown[] = ['before', 'downloads'];

/**
 * Where results go once the folder is stopped, as the core says it, as
 * words: only while a folder is in use, and only a place the core names
 * as one it gives back. Null otherwise, as results then stay where they
 * are, or it can't be told yet.
 */
function goBackWords(
  folder: string | null,
  raw: unknown,
  home: string,
): string | null {
  if (folder === null || !isRecord(raw) || !GO_BACK_KINDS.includes(raw.kind)) {
    return null;
  }
  const place = pathOf(raw.path);
  return place === null ? null : folderWords(place, home);
}

/**
 * Where the folder was before its last move, as words: only while a folder
 * is in use, and never the folder in use itself, which the Trash must not
 * be offered for whatever the core said.
 */
function oldWords(
  folder: string | null,
  raw: unknown,
  home: string,
): string | null {
  const old = pathOf(raw);
  if (folder === null || old === null) return null;
  if (within(folder, old) || within(old, folder)) return null;
  return folderWords(old, home);
}

/** The view in an answer that holds one (`{ view }`), or the answer
 *  itself, which is one. */
export const viewIn = (answer: unknown): unknown =>
  isRecord(answer) && isRecord(answer.view) ? answer.view : answer;

/** What a move says of where results now go, and of the old folder,
 *  which Settings then offers to put in the Trash. Where the old copy is
 *  isn't said here: the row that offers it says so, just above. */
export function movedWords(answer: unknown): string | null {
  if (!isRecord(answer)) return null;
  const said: string[] = [];
  if (pathOf(answer.old) !== null) {
    said.push(
      'Your folder was copied and checked. Its old copy stays where it was until you choose what to do with it.',
    );
  }
  if (isRecord(answer.results) && typeof answer.results.note === 'string') {
    if (answer.results.note !== '') said.push(answer.results.note);
  }
  return said.length > 0 ? said.join(' ') : null;
}

/** What Check Folder says it found. */
export function checkedWords(answer: unknown): string {
  const view = isRecord(answer) ? answer : {};
  const takenIn = countOf(view.takenIn);
  const putRight = countOf(view.listsPutRight);
  if (takenIn === 0 && putRight === 0) {
    return 'Everything matched. Nothing needed putting right.';
  }
  const said: string[] = [];
  if (takenIn > 0) {
    said.push(
      `${takenIn} ${takenIn === 1 ? 'thing' : 'things'} this Mac lacked ${takenIn === 1 ? 'was' : 'were'} taken back from the folder.`,
    );
  }
  if (putRight > 0) {
    said.push(
      `${putRight} ${putRight === 1 ? 'list was' : 'lists were'} put right in the launcher.`,
    );
  }
  return said.join(' ');
}

/** The states in which results may be saved in the folder from now on:
 *  it is there, and is written to. */
const RESULTS_ALLOWED: ReadonlySet<unknown> = new Set(['ready', 'locked']);

/** Why results can't be saved in the folder, for each state that refuses
 *  it. Never a path. */
export const RESULTS_REFUSALS: Readonly<
  Record<Exclude<FolderState, 'ready' | 'locked'>, string>
> = {
  none: FOLDER_REFUSALS.notNow,
  away: 'Your Offlane folder can’t be found, so results can’t be saved in it now.',
  refused:
    'Offlane isn’t allowed to save to your Offlane folder, so results can’t be saved in it.',
  full: 'The disk with your Offlane folder is full, so results can’t be saved in it.',
  newer:
    'Your Offlane folder needs a newer version of Offlane before results can be saved in it.',
  migrating: 'Results can be saved in your Offlane folder once it’s updated.',
  elsewhere:
    'Another Mac is using your Offlane folder. Use it on this Mac before saving results in it.',
  damaged:
    'Your Offlane folder needs checking before results can be saved in it.',
  restore:
    'Bring back what you had from your Offlane folder before saving results in it.',
};

/** Said while the folder is being moved. */
export const RESULTS_WHILE_MOVING =
  'Results can be saved in your Offlane folder once it’s moved.';

/**
 * Why results can't be saved in the folder now, or null when they can:
 * only while it is there and written to, and not while it moves. A state
 * this app doesn't know refuses, as one that writes nothing would.
 */
export function resultsHereRefusal(
  state: unknown,
  moving: boolean,
): string | null {
  if (moving) return RESULTS_WHILE_MOVING;
  if (RESULTS_ALLOWED.has(state)) return null;
  return typeof state === 'string' && Object.hasOwn(RESULTS_REFUSALS, state)
    ? RESULTS_REFUSALS[state as keyof typeof RESULTS_REFUSALS]
    : FOLDER_REFUSALS.notNow;
}

/** What is said once the old copy of a moved folder is dealt with: the
 *  core's note where it is one of those it is known to say, which name no
 *  place, or else `fallback`. */
export function oldNote(answer: unknown, fallback: string): string {
  const note = isRecord(answer) ? answer.note : undefined;
  return (Object.values(OLD_NOTES) as unknown[]).includes(note)
    ? (note as string)
    : fallback;
}

/** What the page says of the old copy of a moved folder, and asks before
 *  it goes in the Trash. */
export const OLD_COPY_WORDS = {
  note: 'Left as it was when your folder moved. Put it in the Trash once you’re sure you don’t need it.',
  // Asked under the old copy's row, which names where it is already.
  ask: 'This old copy goes in the Trash. You can take it back out until the Trash is emptied.',
} as const;

/** What the page says of a forgotten password: where this Mac keeps the
 *  folder's key, it can set a new one without the old one; where it
 *  doesn't, only a Mac where the password was typed before can. */
export const FORGOT_WORDS = {
  here: 'This Mac keeps your folder’s key, so it can set a new password without the old one. Macs that opened the folder before carry on as they are; on any other Mac, type the new one.',
  elsewhere:
    'Forgotten it? Set a new one on a Mac where it was typed before, then type that here.',
} as const;

/** Said first of results while Save Results is Beside the Original: they
 *  are saved there with a folder in use and without one, so only those
 *  with no original, which always go to the save folder, change place. */
const BESIDE_STAYS = 'Results keep saving beside the original.';
const NO_ORIGINAL = 'Those with no original, such as a download,';

/** What the page says under where results are saved, while a folder is in
 *  use: whether that place is inside the folder, and so comes along when it
 *  is copied. While Save Results is Beside the Original, only results with
 *  no original are saved there, and it says so first. Where the setting
 *  isn't known, it speaks of the place alone, as before. */
export function resultsPlaceWords(
  inFolder: boolean,
  saveResults: SaveResults = 'folder',
): string {
  const where = inFolder
    ? 'are saved in your Offlane folder, so they come along when you copy it.'
    : 'are saved outside your Offlane folder, so they don’t come along when you copy it.';
  return saveResults === 'beside'
    ? `Results are saved beside the original. ${NO_ORIGINAL} ${where}`
    : `Results ${where}`;
}

/** Said once Stop Using has put results back where they were saved before
 *  the folder, as they were saved inside the folder no longer used. It
 *  names the place only, as words: that place may be any folder the person
 *  picked, so it is never called the Download Folder. While Save Results is
 *  Beside the Original, only those with no original went there, and it
 *  says so. */
export const resultsBackWords = (
  where: string,
  saveResults: SaveResults = 'folder',
): string =>
  saveResults === 'beside'
    ? `${BESIDE_STAYS} ${NO_ORIGINAL} save to ${where} again.`
    : `Results save to ${where} again.`;

/** Said where they couldn't be put back, with where they still go, as
 *  words, and where in Settings another place is chosen. */
export const resultsNotBackWords = (
  where: string,
  saveResults: SaveResults = 'folder',
): string =>
  saveResults === 'beside'
    ? `${BESIDE_STAYS} ${NO_ORIGINAL} still save to ${where}. Choose where they go in Settings › Preferences › Downloads.`
    : `Results still save to ${where}. Choose where they go in Settings › Preferences › Downloads.`;

/** Said when Move Here comes with no place kept to move to. */
export const NOTHING_TO_MOVE = 'Choose where to move it first.';

// ---- Words Settings shows

/** When something was last saved, as words. */
export function savedWords(savedAt: number | null, now: number): string {
  if (savedAt === null) return 'Nothing saved yet';
  const at = new Date(savedAt);
  const today = new Date(now);
  const time = at.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (at.toDateString() === today.toDateString()) {
    return `Last saved today at ${time}`;
  }
  return `Last saved ${at.toLocaleDateString(undefined, { dateStyle: 'medium' })} at ${time}`;
}

/** How many changes wait to be saved, as words; empty when none do. */
export const waitingWords = (waiting: number): string =>
  waiting === 0
    ? ''
    : `${waiting} ${waiting === 1 ? 'change waits' : 'changes wait'} to be saved.`;

/** What is said of files that need a newer Offlane. */
export const newerWords = (newer: number, parts: readonly string[]): string =>
  newer === 0
    ? ''
    : `${newer} ${newer === 1 ? 'thing here needs' : 'things here need'} a newer version of Offlane${
        parts.length > 0 ? ` (${parts.join(', ')})` : ''
      }. They’re safe, and will show once you update.`;

/** What is said of files that couldn't be read. */
export const damagedWords = (
  damaged: number,
  parts: readonly string[],
): string =>
  damaged === 0
    ? ''
    : `${damaged} ${damaged === 1 ? 'file' : 'files'} couldn’t be read${
        parts.length > 0 ? ` (${parts.join(', ')})` : ''
      }. ${damaged === 1 ? 'It’s' : 'They’re'} left as ${damaged === 1 ? 'it is' : 'they are'}.`;

/** What is said of parts the folder is missing. */
export const missingWords = (parts: readonly string[]): string =>
  parts.length === 0
    ? ''
    : `Missing from the folder: ${parts.join(', ')}. Offlane writes them again from this Mac.`;

/**
 * Why Set Password or Unlock can't be pressed yet, said beside it, or null
 * when it can. `again` is the second typing of a password being set, which
 * waits until both fields hold something; null where there is only one
 * field, to unlock the folder, which waits only for that.
 */
export const passwordWaits = (
  password: string,
  again: string | null,
): string | null => {
  if (again === null) {
    return password === '' ? 'Type the folder’s password to unlock it.' : null;
  }
  return password === '' || again === ''
    ? 'Type the password twice to set it.'
    : null;
};

/** What Settings says while no folder is in use: nothing is saved to one
 *  yet, or no longer. `intro` is for a Mac that never used a folder;
 *  `usedIntro` for one that did, as "not chosen yet" would be wrong there.
 *  Where results go is said after either (see noFolderIntro). */
export const NO_FOLDER_WORDS = {
  status: 'Not in use',
  intro:
    'No folder chosen yet. Choose one to keep your settings and everything you make in one place you can copy to another Mac.',
  usedIntro:
    'No folder in use. Choose one to keep your settings and everything you make in one place you can copy to another Mac.',
} as const;

/** What is said under the folder suggested while none is in use: the one
 *  Offlane suggests, or the one Stop Using just let go of, which is
 *  suggested until another is used. */
export const SUGGESTED_WORDS = {
  usual:
    'The folder Offlane suggests. You can choose another, or one you copied from another Mac.',
  left: 'The folder you just stopped using. You can choose another, or one you copied from another Mac.',
} as const;

/** The intro's last sentence, of where results go, as Settings ›
 *  Launcher › Save Results says: they go on as they did, to the Download
 *  Folder or beside the original. */
export const NO_FOLDER_RESULTS = {
  folder: 'Results keep saving to your Download Folder.',
  beside: BESIDE_STAYS,
} as const;

/** What Settings says with no folder in use, whether one was used before,
 *  and then where results go, as Save Results says. Where that isn't
 *  known nothing is said of it, rather than a place that may be wrong.
 *  Where the page already says under it where results go now, as it does
 *  once Stop Using is done, the intro leaves its own sentence of that out,
 *  so it is said once, and never two ways. */
export function noFolderIntro(
  usedBefore: boolean,
  saveResults: SaveResults,
  resultsSaid = false,
) {
  const intro = usedBefore ? NO_FOLDER_WORDS.usedIntro : NO_FOLDER_WORDS.intro;
  return resultsSaid || saveResults === null
    ? intro
    : `${intro} ${NO_FOLDER_RESULTS[saveResults]}`;
}

/** The question before Stop Using, in the order things happen: the
 *  scripts come back to this Mac, then saving stops; what stays; and that
 *  Home offers a folder again, as it does once none is in use. */
export const STOP_WORDS =
  'Your scripts are copied back to this Mac, then Offlane stops saving to this folder. The folder stays as it is, and this Mac keeps everything it has. Home then offers to choose a folder again.';

/** Said under the question before Stop Using where results saved inside
 *  the folder go elsewhere once it stops, named as words, as the core
 *  gives the place. While Save Results is Beside the Original, only those
 *  with no original go there, and it says so. */
export const stopResultsWords = (
  where: string,
  saveResults: SaveResults = 'folder',
): string =>
  saveResults === 'beside'
    ? `${BESIDE_STAYS} ${NO_ORIGINAL} go back to ${where}.`
    : `Results go back to ${where}.`;

/** Said under the question instead where results are saved outside the
 *  folder: stopping changes nothing for them, and the question says so,
 *  with the place as words, rather than leave the person to wonder. While
 *  Save Results is Beside the Original, it is those with no original that
 *  are saved there. */
export const stopResultsStayWords = (
  where: string,
  saveResults: SaveResults = 'folder',
): string =>
  saveResults === 'beside'
    ? `${BESIDE_STAYS} ${NO_ORIGINAL} keep saving to ${where}.`
    : `Results keep saving to ${where}.`;

/**
 * What the question before Stop Using says of results, from how the folder
 * stands: where they go back to, while they are saved inside the folder
 * and the core names the place it gives back; or that they keep saving
 * where they are, while they are saved outside it. Null where neither can
 * be told, so nothing is said that may be wrong.
 */
export function stopResultsLine(
  view: Pick<FolderDetailsView, 'resultsGoBackTo' | 'results' | 'saveResults'>,
): string | null {
  if (view.resultsGoBackTo !== null) {
    return stopResultsWords(view.resultsGoBackTo, view.saveResults);
  }
  return view.results !== null && !view.results.inFolder
    ? stopResultsStayWords(view.results.place, view.saveResults)
    : null;
}

/** Said in the Results row where Keep Results Somewhere Else… chose the
 *  folder in use, or another still inside the Offlane folder: nothing has
 *  changed for results, and the row says why, rather than nothing. */
export const RESULTS_STILL_INSIDE =
  'That’s inside your Offlane folder, so results still come along with it.';

/** What the Results row says once a folder was chosen for results
 *  (`chose`; not when the dialog was closed), from how the folder then
 *  stands: that the place is still inside the Offlane folder, or nothing
 *  where results are now saved outside it, as the row itself shows that. */
export const resultsChosenWords = (
  chose: boolean,
  view: Pick<FolderDetailsView, 'results'>,
): string =>
  chose && view.results?.inFolder === true ? RESULTS_STILL_INSIDE : '';

/** What the page says of what is in the folder, who can read it, and what
 *  never goes in: the same as the folder's README says. */
export const PRIVACY_WORDS = {
  readable:
    'Anyone with a copy of the folder can read these, as they’re saved as ordinary files.',
  locked:
    'Locked with your folder’s password, so nobody can read them without it, us included.',
  lockedWithout:
    'Not saved to the folder until you set a password, so nothing private is ever written unlocked.',
  never: 'Never saved to the folder.',
  unlessOn: 'Not saved to the folder unless you turn it on.',
  stays:
    'The folder stays on this Mac. Nothing in it is sent anywhere, unless you copy it, or keep it in a folder a cloud service syncs.',
} as const;
