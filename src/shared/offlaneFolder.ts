// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder, as the main window's page draws it: the folder
// Offlane saves everything to, so it can be copied to another Mac. The
// folder's one owner is the core, which answers its `folder.*` methods; here
// are only the page's messages, what main tells the page of the core's
// answers, and the words the page shows.
//
// The page never gets a path. Main turns each one into words from the home
// folder ("~/Offlane"), keeps the place the person picked while it asks the
// page to confirm it, and is the only one that names a folder to the core.
// A folder is picked only in macOS's own dialog, or is the one Offlane
// suggests, which main works out from the home folder.
//
// No Electron, Node or React here: main, the preload, the page and the unit
// tests load it.
import { FOLDER_REFUSALS } from 'offlane-core/shared/folder/api';
import { KINDS } from 'offlane-core/shared/folder/kinds';
import { ONE_FILES } from 'offlane-core/shared/folder/oneFiles';
import { folderPasswordProblem } from 'offlane-core/shared/folder/password';
import { PICK_NOTES, within } from 'offlane-core/shared/folder/pick';
import {
  FOLDER_STATE_WORDS,
  FOLDER_STATES,
  type FolderState,
  type Part,
  PRIVATE_WORDS,
  type PrivateState,
} from 'offlane-core/shared/folder/saving';
import { folderWords } from './recordings';

/** The main window's messages for Settings › Offlane Folder. */
export const OFFLANE_FOLDER_IPC = {
  /** How the folder stands, and where results are saved. */
  state: 'offlane-folder:state',
  /** How much the folder holds on the disk. */
  size: 'offlane-folder:size',
  /** Asks to use the folder Offlane suggests, in the home folder. */
  chooseSuggested: 'offlane-folder:choose-suggested',
  /** Shows macOS's folder dialog, and asks to use the folder picked. */
  choose: 'offlane-folder:choose',
  /** Uses the folder last asked about, once the person said to. */
  confirmChoose: 'offlane-folder:confirm-choose',
  /** Shows macOS's folder dialog, and asks to move the folder there. */
  move: 'offlane-folder:move',
  /** Moves the folder where it was last asked, once the person said to. */
  confirmMove: 'offlane-folder:confirm-move',
  /** Another Mac named the folder; the person said to use it here. */
  useHere: 'offlane-folder:use-here',
  setPassword: 'offlane-folder:set-password',
  unlock: 'offlane-folder:unlock',
  check: 'offlane-folder:check',
  stop: 'offlane-folder:stop',
  /** Shows the folder in Finder. */
  reveal: 'offlane-folder:reveal',
  /** Saves results in the folder's `data` from now on. */
  resultsHere: 'offlane-folder:results-here',
} as const;

/** Where results are saved, as the page is told. */
export interface ResultsPlace {
  /** The save folder, as words from the home folder. */
  place: string;
  /** Whether it is inside the Offlane folder, so it moves with it. */
  inFolder: boolean;
}

/** How the Offlane folder stands, as the page is told. */
export interface OfflaneFolderView {
  /** The folder in use, as words ("~/Offlane"); null when there is none. */
  place: string | null;
  /** The folder Offlane suggests when there is none, as words. */
  suggested: string;
  state: FolderState;
  /** What to say of `state`. */
  words: string;
  private: PrivateState;
  /** What to say of `private`. */
  privateWords: string;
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
  /** What the person should know of where the folder is. */
  notes: string[];
  /** Where the folder is being moved from and to, as words, while it is. */
  moving: { from: string; to: string } | null;
  /** Where results are saved; null while there is no folder, or the
   *  setting couldn't be read. */
  results: ResultsPlace | null;
}

/** What the person is asked before a folder is used or the folder moved:
 *  the place as words, and what would be done there. */
export type FolderAsk =
  /** The picked folder holds other things: make one inside it, at `place`.
   *  `found` is an Offlane folder already inside it, if there is one. */
  | { use: 'inside'; place: string; found: string | null; notes: string[] }
  /** The picked folder is an Offlane folder already: use it as it is. */
  | { use: 'open'; place: string; notes: string[] };

/** What choosing or moving answers: null when the dialog was closed
 *  without a choice; the question to ask; or the folder as it now stands,
 *  with what to tell the person besides. */
export type FolderChoice =
  | null
  | { done: false; ask: FolderAsk }
  | { done: true; view: OfflaneFolderView; said: string | null };

/** What an action answers: the folder as it now stands, and what to tell
 *  the person, if anything. */
export interface FolderDone {
  view: OfflaneFolderView;
  said: string | null;
}

/** How much the folder holds on the disk. */
export interface FolderSize {
  bytes: number;
  files: number | null;
}

/** What the main window's preload exposes as `window.offlaneFolder`. */
export interface OfflaneFolderApi {
  state(): Promise<OfflaneFolderView>;
  /** Null when it couldn't be measured. */
  size(): Promise<FolderSize | null>;
  chooseSuggested(): Promise<FolderChoice>;
  choose(): Promise<FolderChoice>;
  confirmChoose(): Promise<FolderChoice>;
  move(): Promise<FolderChoice>;
  confirmMove(): Promise<FolderChoice>;
  useHere(): Promise<FolderDone>;
  setPassword(password: string): Promise<FolderDone>;
  unlock(password: string): Promise<FolderDone>;
  check(): Promise<FolderDone>;
  stop(): Promise<FolderDone>;
  reveal(): Promise<void>;
  resultsHere(): Promise<FolderDone>;
}

// ---- What each part is called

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

/** The parts named in a list from the core, as words, each once. */
const partWords = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter(isNamedPart))].map((part) => PART_WORDS[part])
    : [];

// ---- What the page is told of the core's answers

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The longest of the core's own words that is shown as it is. */
const MAX_WORDS = 500;

const wordsOr = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_WORDS
    ? value
    : fallback;

const countOf = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;

/** Said of a folder in a state this app doesn't know, when the core gave
 *  no words of its own. */
const UNKNOWN_STATE = 'Offlane can’t say how your Offlane folder stands.';

const isState = (value: unknown): value is FolderState =>
  (FOLDER_STATES as readonly unknown[]).includes(value);

const isPrivate = (value: unknown): value is PrivateState =>
  typeof value === 'string' && Object.hasOwn(PRIVATE_WORDS, value);

const pathOf = (value: unknown): string | null =>
  typeof value === 'string' && value.startsWith('/') ? value : null;

/** The folder in the core's answer, as it is, for main alone: the dialog
 *  opens near it, results are saved in it, and Finder shows it. */
export const folderPathOf = (view: unknown): string | null =>
  isRecord(view) ? pathOf(view.path) : null;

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

/** The core's notes on where a folder is, as words; ones this app doesn't
 *  know are left out. */
const notesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value)]
        .filter(
          (note): note is keyof typeof PICK_NOTES =>
            typeof note === 'string' && Object.hasOwn(PICK_NOTES, note),
        )
        .map((note) => PICK_NOTES[note])
    : [];

/**
 * What the page is told of the core's `folder.state` answer: every path as
 * words from the home folder, every count a count, and every state one the
 * app knows. An answer that isn't what it should be reads as no folder, so
 * the page offers to choose one, and nothing it holds can act on a folder.
 * `suggested` is the folder Offlane suggests, and `saveFolder` where
 * results are saved, both as they are.
 */
export function folderView(
  answer: unknown,
  options: { home: string; suggested: string; saveFolder: string | null },
): OfflaneFolderView {
  const { home } = options;
  const view = isRecord(answer) ? answer : {};
  const folder = pathOf(view.path);
  const known = isState(view.state);
  // A state a later core added is shown in its own words, as one in which
  // nothing is asked of the page.
  const state: FolderState =
    folder !== null && known ? (view.state as FolderState) : 'none';
  const privateState = isPrivate(view.private) ? view.private : 'no-password';
  const moving = isRecord(view.moving) ? view.moving : null;
  const from = moving ? pathOf(moving.from) : null;
  const to = moving ? pathOf(moving.to) : null;
  return {
    place: folder === null ? null : folderWords(folder, home),
    suggested: folderWords(options.suggested, home),
    state,
    words:
      folder === null
        ? FOLDER_STATE_WORDS.none
        : wordsOr(
            view.words,
            known ? FOLDER_STATE_WORDS[state] : UNKNOWN_STATE,
          ),
    private: privateState,
    privateWords: wordsOr(view.privateWords, PRIVATE_WORDS[privateState]),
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
    notes: notesOf(view.notes),
    moving:
      from !== null && to !== null
        ? { from: folderWords(from, home), to: folderWords(to, home) }
        : null,
    results: resultsPlace(options.saveFolder, folder, home),
  };
}

/** A picked folder the core said could be used, kept by main until the
 *  person says to go ahead: where, and what to do there. */
export interface Pending {
  path: string;
  use: 'make' | 'open' | 'inside';
}

/**
 * What the core said can be done with a picked folder (`folder.choose` or
 * `folder.move` asked without `use`): what to keep until the person says
 * to go ahead, and what to ask them. Null where the answer isn't one.
 */
export function pickOf(
  answer: unknown,
  home: string,
): { pending: Pending; ask: FolderAsk | null } | null {
  if (!isRecord(answer) || answer.done !== false || !isRecord(answer.pick)) {
    return null;
  }
  const { use, found } = answer.pick;
  const path = pathOf(answer.pick.path);
  if (path === null) return null;
  const notes = notesOf(answer.pick.notes);
  const place = folderWords(path, home);
  switch (use) {
    case 'make':
      // An empty folder, or one still to be made: what the person picked
      // is what is done, without asking again.
      return { pending: { path, use }, ask: null };
    case 'open':
      return { pending: { path, use }, ask: { use, place, notes } };
    case 'inside': {
      const there = pathOf(found);
      return {
        pending: { path, use },
        ask: {
          use,
          place,
          found: there === null ? null : folderWords(there, home),
          notes,
        },
      };
    }
    default:
      return null;
  }
}

/** The view in an answer that holds one (`{ view }`), or the answer
 *  itself, which is one. */
export const viewIn = (answer: unknown): unknown =>
  isRecord(answer) && isRecord(answer.view) ? answer.view : answer;

/** What a move says of where results now go, and of the old folder. */
export function movedWords(answer: unknown, home: string): string | null {
  if (!isRecord(answer)) return null;
  const said: string[] = [];
  const old = pathOf(answer.old);
  if (old !== null) {
    said.push(
      `Your old folder is still at ${folderWords(old, home)}. Put it in the Trash once you’re sure you don’t need it.`,
    );
  }
  if (isRecord(answer.results)) {
    const note = wordsOr(answer.results.note, '');
    if (note !== '') said.push(note);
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

/** The longest password taken from the page: far more than anyone types,
 *  and little enough to refuse before it is sent on. */
export const MAX_PASSWORD = 1024;

/** A password from the page, checked as text of a sound length. A new one
 *  must also be one the folder takes, by the same rules the core uses. */
export function passwordParam(raw: unknown, isNew: boolean): string {
  if (typeof raw !== 'string' || raw === '' || raw.length > MAX_PASSWORD) {
    throw new Error('Type a password.');
  }
  if (isNew) {
    const problem = folderPasswordProblem(raw);
    if (problem !== null) throw new Error(problem);
  }
  return raw;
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

/** Said when the folder main was asked about is no longer waiting. */
export const NOTHING_ASKED = FOLDER_REFUSALS.changed;

// ---- Words the page shows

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
