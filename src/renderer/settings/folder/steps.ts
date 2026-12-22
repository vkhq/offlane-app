// SPDX-License-Identifier: GPL-3.0-or-later
// Asking for the Offlane folder: which screen the window shows as it first
// starts, and whether Home asks instead. A new install is asked before it
// chooses its toolkits; an install set up before is asked once, by a card
// on Home, and nothing moves until the person chooses.
//
// The launcher never asks: it works whether or not a folder is chosen, and
// the window asks when it is first opened.
//
// No React and no `window` here, so it is tested without a page: where the
// card's answer is kept is passed in.
import type { FolderState } from 'offlane-core/shared/folder/saving';
import type { FolderPageView } from '../../../shared/offlaneFolder';
import {
  type FocusRoot,
  holdTab,
  TABBABLE,
  type TabPress,
} from '../../focusTrap';

/**
 * How the folder stands as the page knows it: null until main has
 * answered, or `unknown` when main couldn't say (the core away, or a page
 * without the bridge). Not knowing never asks for a folder: one may be
 * chosen already.
 */
export type FolderKnown = FolderState | 'unknown' | null;

/**
 * Where a new install is with its first steps: waiting to know, choosing
 * the folder, its password (set, or typed for a folder that has one),
 * choosing toolkits, or done.
 */
export type FirstStep =
  | 'wait'
  | 'folder'
  | 'password'
  | 'unlock'
  | 'toolkits'
  | 'done';

/**
 * The step a launch begins on. `onboarded` is whether the toolkits were
 * chosen before, null until known: an install that has is past its first
 * start, and is asked on Home instead. A new install with no folder is
 * asked for one first; with one already (chosen, then quit before the
 * toolkits) or when it can't be known, it goes on to the toolkits.
 */
export function firstStep(
  onboarded: boolean | null,
  folder: FolderKnown,
): FirstStep {
  if (onboarded === null) return 'wait';
  if (onboarded) return 'done';
  if (folder === null) return 'wait';
  return folder === 'none' ? 'folder' : 'toolkits';
}

/** What is said once the screens close after Set Password: the screen
 *  goes with its button, so the page that had them says it instead. */
export const PASSWORD_SET_WORDS = 'Password set';

/** What Settings says once a folder's password is changed there. */
export const PASSWORD_CHANGED_WORDS = 'Password changed';

/** The button that opens the screens for choosing the Offlane folder, on
 *  Home's card and in Settings: which folder it chooses is in its words,
 *  so what is seen and what VoiceOver reads are the same. */
export const CHOOSE_FOLDER_WORDS = 'Choose Offlane Folder…';

/** How long a password's news ("Password set") stays beside the Password
 *  section's heading on Settings' page for the folder: long enough to
 *  read, then it goes, as the section says the same from then on in its
 *  own words ("Password Set"). */
export const PASSWORD_NEWS_MS = 8000;

/** What is known of an Offlane folder already, from the screen that opened
 *  it, which offered a Password field: whether the folder has a password,
 *  and whether one was typed there. */
export type OpenedLock = { hasPassword: boolean; typed: boolean };

/**
 * What the screen that opens an Offlane folder already knows of its
 * password: the folder has one where what it holds says so, or, where that
 * couldn't be read, where one was typed and the folder took it. Where that
 * couldn't be read and nothing was typed, it isn't known, but the field was
 * offered and left empty. Null where the folder is known to have none, so
 * no field was offered.
 */
export function openedLock(
  locked: boolean | undefined,
  typed: boolean,
): OpenedLock | null {
  if (locked === true) return { hasPassword: true, typed };
  if (locked === undefined) return { hasPassword: typed, typed };
  return null;
}

/** Said on the screen that opens an Offlane folder with a password, as Open
 *  Folder is pressed with its Password field empty. */
export const PASSWORD_NEEDED =
  'Type the folder’s password to open what’s locked in it, or press Open Folder again to type it later.';

/**
 * Whether Open Folder, pressed on the screen that opens an Offlane folder,
 * keeps the screen and asks for the folder's password there, rather than
 * opening the folder and asking for it on a screen of its own, which would
 * ask the person twice. Only for a folder known to have a password, last
 * used on another Mac or on one not known, as this Mac may keep the key of
 * a folder it used; only while the field is empty; and only once (`asked`),
 * so a second press opens it without, the password then typed later.
 */
export const opensAskingPassword = (
  inside: { locked: boolean; usedBy: string } | null,
  password: string,
  asked: boolean,
): boolean =>
  inside?.locked === true &&
  inside.usedBy !== 'this' &&
  password === '' &&
  !asked;

/**
 * The password step after a folder is used, or null when there is none:
 * a new folder asks for a password; one made before that has a password
 * asks for it on this Mac; one whose key this Mac has already needs
 * neither.
 *
 * `opened` is what the screen that opened an Offlane folder already knew
 * of its password. The core answers a folder it was only just given before
 * it has read it as not known (an older core, as having no password), so
 * a folder known to have one is never asked to have one set: where its
 * password was typed as it opened, nothing more is asked, unless the folder
 * is still locked. Where the Password field was left empty, the password
 * isn't asked for again at once on a screen of its own, which would ask
 * the person twice: a folder that is locked is shown so in Settings ›
 * Offlane Folder, with its Unlock button there.
 */
export function passwordStep(
  view: Pick<FolderPageView, 'private'>,
  opened: OpenedLock | null = null,
): 'password' | 'unlock' | null {
  if (opened?.hasPassword) {
    if (view.private === 'saved' || !opened.typed) return null;
    return view.private === 'locked' ? 'unlock' : null;
  }
  // The field was offered, and left empty, for a folder not known to have
  // a password: one that turns out locked isn't asked for again either.
  if (opened && !opened.typed && view.private === 'locked') return null;
  // Not read yet is how the core answers a folder just given to it, as an
  // older core answered with no password: with nothing known of one, a
  // password is offered, as it always was.
  if (view.private === 'no-password' || view.private === 'unknown') {
    return 'password';
  }
  if (view.private === 'locked') return 'unlock';
  return null;
}

/** What decides the first screen's Cancel, or Choose Later. */
export type CloseFacts = {
  /** Opened from Home, so it can be closed at any time. */
  cancellable: boolean;
  /** Something failed, so a first start can be left too. */
  failed: boolean;
  /** One of main's steps is under way. */
  busy: boolean;
  /** Use This Folder is under way. */
  using: boolean;
  /** macOS's folder dialog is open over the window, or closing. */
  asking?: boolean;
};

/**
 * Whether the first screen offers a way out, and whether it can be pressed.
 * From Home it can be closed while a folder is judged, so a slow disk holds
 * nobody there. Never while Use This Folder is under way: the folder may be
 * in use a moment later, and a screen closed by then would skip its
 * password and leave Home asking for a folder the core already has. Nor
 * while macOS's folder dialog is over the window: a press or an Escape
 * meant for that dialog, as it closes, would close the screens instead,
 * and the folder picked would open nothing.
 */
export function closeButton({
  cancellable,
  failed,
  busy,
  using,
  asking = false,
}: CloseFacts): 'none' | 'on' | 'off' {
  if (!cancellable && !failed) return 'none';
  if (using || asking) return 'off';
  return busy && !cancellable ? 'off' : 'on';
}

/**
 * The first line of the folder's first screen. From Settings or Home the
 * install keeps its save folder, so results aren't promised to the folder.
 */
export const folderIntro = (keepsResults: boolean): string =>
  keepsResults
    ? 'Your settings and everything you make are saved here. To move to another Mac, copy this folder to it.'
    : 'Your results, settings and everything you make are saved here. To move to another Mac, copy this folder to it.';

/** Where results stay, naming the place in Settings that holds where
 *  they are kept: `place` is its path, as "Offlane Folder › Results". Said
 *  as the Results setting says it, outside this folder, so it agrees with
 *  the screen's first line, which leaves results out. */
export const resultsStay = (place: string): string =>
  `Results keep their current place, outside this folder, until you change it in Settings › ${place}.`;

/**
 * Which button the first screen's focus starts on: Cancel where there is
 * one, else Change…. Never Use This Folder, so a stray Return or Space
 * can't make a folder and put it to use.
 */
export const firstFocus = (cancellable: boolean): 'cancel' | 'change' =>
  cancellable ? 'cancel' : 'change';

/** What VoiceOver says for Change…: what it does, and the folder shown. */
export const changeLabel = (where: string | null): string =>
  where === null ? 'Change Folder…' : `Change folder, now ${where}`;

/** A key pressed while a dialog is open, as `dialogEscape` reads it. */
export type DialogKeyEvent = {
  key: string;
  /** Set for the presses a held key makes by itself. */
  repeat?: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
};

/**
 * Escape in a dialog, heard before anything else on the page: it is the
 * dialog's alone, and closes it where it can be closed now (`onEscape`),
 * never Settings behind it. Answers whether it was Escape.
 */
export function dialogEscape(
  event: DialogKeyEvent,
  onEscape: (() => void) | undefined,
): boolean {
  if (event.key !== 'Escape') return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  onEscape?.();
  return true;
}

/**
 * A key pressed while a dialog is open: Escape as `dialogEscape` says, and
 * Tab and Shift-Tab kept going round the dialog's own controls, never out
 * to the window behind it. Tab is the dialog's alone, as Escape is: the
 * dialog is drawn over the whole window, outside Settings, so Settings'
 * own hold on Tab would otherwise take the focus back to its controls.
 */
export function dialogKeys(
  event: DialogKeyEvent & TabPress,
  dialog: FocusRoot,
  active: unknown,
  onEscape: (() => void) | undefined,
): void {
  if (dialogEscape(event, onEscape)) return;
  if (heldKey(event)) return;
  if (event.key !== 'Tab') return;
  holdTab(event, dialog, active);
  event.stopImmediatePropagation();
}

/**
 * Return held down, which a dialog never takes as a press: it may have
 * been pressed in macOS's folder dialog, and held as it closed, so its
 * repeats would press Open Folder or a button in a screen the person
 * hasn't seen yet. Space is left alone: a button takes it only as it is
 * let go, and held in a field it types. Answers whether it was stopped.
 */
export function heldKey(event: DialogKeyEvent): boolean {
  if (event.repeat !== true || event.key !== 'Enter') return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  return true;
}

/**
 * Which presses a screen's buttons take: any click not made with a pointer
 * (the keyboard, VoiceOver), and a pointer's click only where its press
 * began on that same button while the screen was shown. A click whose
 * press began anywhere else, before the screen was drawn or while macOS's
 * folder dialog was over it, is one the person never aimed at it: that
 * dialog's own buttons were where Cancel, Back and Open Folder are.
 */
export type PressGuard = {
  /** The screen is shown, and can be pressed from now. */
  shown(): void;
  /** The screen is covered, or gone: nothing begun now counts. */
  hidden(): void;
  /** A pointer's press began on `target`. */
  down(target: unknown): void;
  /** Whether a click on `target` is taken. */
  counts(target: unknown, fromPointer: boolean): boolean;
};

export function pressGuard(): PressGuard {
  let showing = false;
  let downOn: unknown = null;
  return {
    shown() {
      showing = true;
      downOn = null;
    },
    hidden() {
      showing = false;
      downOn = null;
    },
    down(target) {
      downOn = showing ? target : null;
    },
    counts(target, fromPointer) {
      if (!showing) return false;
      if (!fromPointer) return true;
      const began = downOn === target;
      downOn = null;
      return began;
    },
  };
}

/** What of a click says whether a pointer made it. */
export type ClickFacts = { detail: number; pointerType?: unknown };

/**
 * Whether a click was made with a pointer. The browser names the pointer
 * of a click; one made from the keyboard or by VoiceOver names none. Where
 * no pointer is named at all, a click from the keyboard counts no clicks.
 */
export const clickFromPointer = ({ detail, pointerType }: ClickFacts) =>
  typeof pointerType === 'string' ? pointerType !== '' : detail !== 0;

/** The control a dialog's focus starts on, where it names one. */
export const FIRST_FOCUS = '[data-first-focus]:not([disabled])';

/** A dialog the focus is brought into. */
export type FocusBox = FocusRoot & { contains(node: unknown): boolean };

/**
 * Brings the focus into `dialog` where it is anywhere else: on the control
 * the dialog names to start on, else the first Tab reaches. A screen drawn
 * while the window isn't the one in front, as the folder dialog closes,
 * has its own first focus ignored by macOS, and the window comes back with
 * the focus on nothing, or on the control that opened the folder dialog,
 * which has gone. Answers whether it moved the focus.
 */
export function bringFocusIn(dialog: FocusBox, active: unknown): boolean {
  if (active !== null && active !== undefined && dialog.contains(active)) {
    return false;
  }
  const drawn = (selector: string) =>
    Array.from(dialog.querySelectorAll(selector)).filter(
      (item) => item.getClientRects().length > 0,
    );
  const target = drawn(FIRST_FOCUS)[0] ?? drawn(TABBABLE)[0];
  if (!target) return false;
  target.focus();
  return true;
}

/** How far a scrolling part is scrolled, and how much it holds. */
export type ScrollPlace = {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
};

/** Whether more is below what a scrolling part shows, so its edge says
 *  so. A pixel's rounding is no more. */
export const moreBelow = ({
  scrollTop,
  clientHeight,
  scrollHeight,
}: ScrollPlace): boolean => scrollTop + clientHeight < scrollHeight - 1;

/** What decides whether Home asks for the folder. */
export type CardFacts = {
  /** Whether the toolkits were chosen before, null until known. */
  onboarded: boolean | null;
  folder: FolderKnown;
  /** Whether the card was answered before. */
  answered: boolean;
  /** Whether another question is on Home now: one is put at a time. */
  asking: boolean;
};

/**
 * Whether Home asks for the folder: only an install past its first start,
 * with no folder, that hasn't answered before. Never while it isn't known
 * how the folder stands, and never beside another question.
 */
export const folderCardShows = ({
  onboarded,
  folder,
  answered,
  asking,
}: CardFacts): boolean =>
  onboarded === true && folder === 'none' && !answered && !asking;

/** Where the card's answer is kept, in this browser profile only. It says
 *  that the card was answered and nothing else, and Settings › Support can
 *  drop it. */
export const CARD_KEY = 'folder-card';
const ANSWERED = 'answered';

/** Where it is kept that a folder was in use on this Mac, in this browser
 *  profile only: once one was, the page with none says no folder is in
 *  use, not that none was chosen yet, and the card asks again plainly. It
 *  says that and nothing else, and goes with the rest of the page's
 *  storage. */
export const USED_KEY = 'folder-used';
const USED = 'used';

/** The part of the page's storage this uses. */
export type CardStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** One mark kept in the page's storage across launches, which the page
 *  can watch: set, or dropped again. */
function createMark(storage: () => CardStorage, key: string, value: string) {
  const read = (): boolean => {
    try {
      return storage().getItem(key) === value;
    } catch {
      // Storage is unavailable: the mark reads as never set.
      return false;
    }
  };

  let set = read();
  const listeners = new Set<() => void>();

  return {
    get: (): boolean => set,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(): void {
      if (set) return;
      set = true;
      try {
        storage().setItem(key, value);
      } catch {
        // Storage is full or unavailable; it still holds for this session.
      }
      listeners.forEach((listener) => listener());
    },
    drop(): void {
      try {
        storage().removeItem(key);
      } catch {
        // Storage is unavailable, so nothing was kept there to drop.
      }
      if (!set) return;
      set = false;
      listeners.forEach((listener) => listener());
    },
  };
}

/** Whether the card was answered, remembered across launches. Storage that
 *  fails reads as not answered: the card may show again, never less. */
export function createCardAnswer(storage: () => CardStorage) {
  const mark = createMark(storage, CARD_KEY, ANSWERED);
  return {
    get: mark.get,
    subscribe: mark.subscribe,
    /** Not Now, or a folder chosen: the card isn't put again unless the
     *  answer is dropped (see `forget`). */
    answer: mark.set,
    /** Settings › Support's Show the Offlane Folder Card Again, and Stop
     *  Using in Settings › Offlane Folder: the answer is dropped, so Home
     *  puts the card again while no folder is chosen. */
    forget: mark.drop,
  };
}

/** Whether a folder was in use on this Mac, remembered across launches.
 *  It is only ever noted: a folder no longer used was still used before. */
export function createFolderUsed(storage: () => CardStorage) {
  const mark = createMark(storage, USED_KEY, USED);
  return { get: mark.get, subscribe: mark.subscribe, note: mark.set };
}

/** What Home's card says: the first time, that there is a folder to
 *  choose now; once a folder was in use and no longer is, what one is for,
 *  as the person knows it already. */
export const CARD_WORDS = {
  first:
    'Offlane can now save your settings and everything you make to one folder, so you can copy it to another Mac.',
  usedBefore:
    'Choose a folder to save your settings and everything you make, so you can copy it to another Mac.',
} as const;

/** What the card says, whether a folder was in use before or not. */
export const cardWords = (usedBefore: boolean): string =>
  usedBefore ? CARD_WORDS.usedBefore : CARD_WORDS.first;
