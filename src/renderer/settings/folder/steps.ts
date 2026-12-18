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
import { type FocusRoot, holdTab, type TabPress } from '../../focusTrap';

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

/**
 * The password step after a folder is used, or null when there is none:
 * a new folder asks for a password; one made before that has a password
 * asks for it on this Mac; one whose key this Mac has already needs
 * neither.
 */
export function passwordStep(
  view: Pick<FolderPageView, 'private'>,
): 'password' | 'unlock' | null {
  if (view.private === 'no-password') return 'password';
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
};

/**
 * Whether the first screen offers a way out, and whether it can be pressed.
 * From Home it can be closed while a folder is judged, so a slow disk holds
 * nobody there. Never while Use This Folder is under way: the folder may be
 * in use a moment later, and a screen closed by then would skip its
 * password and leave Home asking for a folder the core already has.
 */
export function closeButton({
  cancellable,
  failed,
  busy,
  using,
}: CloseFacts): 'none' | 'on' | 'off' {
  if (!cancellable && !failed) return 'none';
  if (using) return 'off';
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
 * to the window behind it.
 */
export function dialogKeys(
  event: DialogKeyEvent & TabPress,
  dialog: FocusRoot,
  active: unknown,
  onEscape: (() => void) | undefined,
): void {
  if (dialogEscape(event, onEscape)) return;
  holdTab(event, dialog, active);
}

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

/** The part of the page's storage this uses. */
export type CardStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Whether the card was answered, remembered across launches. */
export function createCardAnswer(storage: () => CardStorage) {
  const read = (): boolean => {
    try {
      return storage().getItem(CARD_KEY) === ANSWERED;
    } catch {
      // Storage is unavailable: the card may show again, never less.
      return false;
    }
  };

  let answered = read();
  const listeners = new Set<() => void>();

  return {
    get: (): boolean => answered,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Not Now, or a folder chosen: the card isn't put again unless the
     *  answer is dropped (see `forget`). */
    answer(): void {
      if (answered) return;
      answered = true;
      try {
        storage().setItem(CARD_KEY, ANSWERED);
      } catch {
        // Storage is full or unavailable; it still holds for this session.
      }
      listeners.forEach((listener) => listener());
    },
    /** Settings › Support's Show the Offlane Folder Card Again: the answer
     *  is dropped, so Home puts the card again while no folder is chosen. */
    forget(): void {
      try {
        storage().removeItem(CARD_KEY);
      } catch {
        // Storage is unavailable, so nothing was kept there to drop.
      }
      if (!answered) return;
      answered = false;
      listeners.forEach((listener) => listener());
    },
  };
}
