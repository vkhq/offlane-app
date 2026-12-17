// SPDX-License-Identifier: GPL-3.0-or-later
// The Offlane folder, as the main window's first start and Home ask for it:
// one folder where results, settings and everything the person makes are
// saved, so it can be copied to another Mac. The folder has one owner, the
// core (`folder.*`); here are only the page's messages and what main tells
// the page of the core's answers.
//
// A page never names a folder, and is never told where one is: main keeps
// the folder a page is shown, and the page asks main to use "the one shown".
// What it is told is the folder as words from the home folder, as the
// Notes Folder does.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import type {
  FolderPick,
  FolderUse,
  FolderView,
} from 'offlane-core/shared/folder/api';
import { folderPasswordProblem } from 'offlane-core/shared/folder/password';
import {
  type PickNote,
  PICK_NOTES,
  namesOf,
} from 'offlane-core/shared/folder/pick';
import {
  FOLDER_STATES,
  type FolderState,
  type PrivateState,
} from 'offlane-core/shared/folder/saving';
import { folderWords } from './recordings';

/** The main window's messages for choosing the Offlane folder. */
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
} as const;

/** How the folder stands, as the page is told. */
export interface FolderPageView {
  state: FolderState;
  /** What to say of `state`, in the core's words. */
  words: string;
  /** Whether what is private is saved to the folder. */
  private: PrivateState;
  /** What to say of `private`, in the core's words. */
  privateWords: string;
  /** The folder in use as words from the home folder ("~/Offlane"), or
   *  null when there is none. */
  where: string | null;
  /** What the person should know of where it is, as sentences. */
  notes: string[];
}

/** A folder the page may use, as the page is told. */
export interface FolderPickView {
  /** Make a new folder, open one made before, or make one inside it. */
  use: FolderUse;
  /** Where the folder used would be, as words from the home folder. */
  where: string;
  /** An Offlane folder already inside the one picked, as words, if any. */
  found: string | null;
  /** What the person should know of where it is, as sentences: a cloud
   *  folder, another disk, or a place macOS asks about. */
  notes: string[];
}

/** What a password set is answered with. */
export interface FolderPasswordView {
  view: FolderPageView;
  /** Said once a password is made, so nobody learns it too late. */
  note: string;
}

/** What the main window's preload exposes as `window.offlaneFolder`. */
export interface OfflaneFolderApi {
  state(): Promise<FolderPageView>;
  suggest(): Promise<FolderPickView>;
  /** Null when the dialog was closed without a choice. */
  change(): Promise<FolderPickView | null>;
  /** Null when the dialog was closed without a choice. */
  open(): Promise<FolderPickView | null>;
  use(): Promise<FolderPageView>;
  setPassword(password: string): Promise<FolderPasswordView>;
  unlock(password: string): Promise<FolderPageView>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const USES: readonly FolderUse[] = ['make', 'open', 'inside'];
const PRIVATE_STATES: readonly PrivateState[] = [
  'saved',
  'no-password',
  'locked',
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

/**
 * What the page is told of `folder.state`: the folder as words from the
 * home folder, never where it is. A state this app doesn't know yet is
 * told as it is not ready, never as none: the folder is there, and the
 * page mustn't ask for another.
 */
export function folderPageView(answer: unknown, home: string): FolderPageView {
  if (!isRecord(answer)) return NONE;
  const path = pathOf(answer.path);
  const known = FOLDER_STATES.includes(answer.state as FolderState);
  const state: FolderState =
    path === null ? 'none' : known ? (answer.state as FolderState) : 'damaged';
  return {
    state,
    words: typeof answer.words === 'string' ? answer.words : NONE.words,
    private: PRIVATE_STATES.includes(answer.private as PrivateState)
      ? (answer.private as PrivateState)
      : 'no-password',
    privateWords:
      typeof answer.privateWords === 'string' ? answer.privateWords : '',
    where: path === null ? null : folderWords(path, home),
    notes: path === null ? [] : noteWords(answer.notes),
  };
}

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
  return use === 'inside'
    ? { use, path, notes: kept, ...(inside !== null && { found: inside }) }
    : { use: use as 'make' | 'open', path, notes: kept };
}

/** What the page is told of a pick: words, never where it is. */
export const pickView = (pick: FolderPick, home: string): FolderPickView => ({
  use: pick.use,
  where: folderWords(pick.path, home),
  found:
    pick.use === 'inside' && pick.found !== undefined
      ? folderWords(pick.found, home)
      : null,
  notes: noteWords(pick.notes),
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

/** Why a new password can't be set, said before it is sent: the core's
 *  own rules, and the two typings must match. Null when it can. */
export function newPasswordProblem(
  password: string,
  again: string,
): string | null {
  const problem = folderPasswordProblem(password);
  if (problem !== null) return `${problem}.`;
  return password === again ? null : 'The two passwords aren’t the same.';
}

/** Said when the folder picked to open isn't an Offlane folder. */
export const NOT_AN_OFFLANE_FOLDER =
  'That isn’t an Offlane folder. Choose the folder you copied, or use a new one.';

/** Said when Use This Folder comes with no folder shown to use. */
export const NOTHING_TO_USE = 'Choose a folder first.';
