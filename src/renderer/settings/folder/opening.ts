// SPDX-License-Identifier: GPL-3.0-or-later
// Opening an Offlane folder that is in use already: the choices its screen
// offers, and how far taking it in has gone. The core takes the folder in,
// part by part, and says which parts are left; the screen asks it again
// until none are, or until all that is left waits for the folder's
// password, which the next screen asks for.
//
// No React and no `window` here, so it is tested without a page.
import {
  CLASH_CHOICES,
  CLASH_LABELS,
  CLASH_WORDS,
  type ClashChoice,
} from 'offlane-core/shared/folder/opening';
import type { FolderOpeningView } from '../../../shared/folderOpening';
import { listWords } from '../../../shared/offlaneFolder';

/** How often how the folder stands is asked again while it is taken in. */
export const OPENING_POLL_MS = 1000;

/** What is done where this Mac and the folder both have the same thing,
 *  as the screen offers it: Keep Both first, as nothing is lost. */
export const CLASH_OPTIONS: readonly {
  choice: ClashChoice;
  label: string;
  words: string;
}[] = CLASH_CHOICES.map((choice) => ({
  choice,
  label: CLASH_LABELS[choice],
  words: CLASH_WORDS[choice],
}));

/**
 * Whether the screen that shows the folder being taken in stays: while
 * parts are left that can be taken in now. Once all that is left is
 * locked, it waits for the folder's password, which the next screen asks
 * for; nothing left, or an older core that says nothing of it, is done.
 */
export const stillOpening = (opening: FolderOpeningView | undefined) =>
  opening !== undefined && opening.leftCount > 0 && !opening.waitsForPassword;

/**
 * How far taking the folder in has gone: the parts taken in of the most
 * that were ever left, as the core said. A count that went up (another
 * part joined) only makes the whole larger, so the bar never goes back.
 */
export function openingProgress(
  leftCount: number,
  most: number,
): { done: number; total: number; percent: number } {
  const total = Math.max(most, leftCount, 0);
  const done = total - Math.max(leftCount, 0);
  return {
    done,
    total,
    percent: total === 0 ? 100 : Math.round((done / total) * 100),
  };
}

/** What is said under the bar: how many parts are in, and what is left. */
export function progressWords(opening: FolderOpeningView, most: number) {
  const { done, total } = openingProgress(opening.leftCount, most);
  const count = `${done} of ${total} ${total === 1 ? 'part' : 'parts'} taken in.`;
  return opening.left.length === 0
    ? count
    : `${count} Still to come: ${listWords(opening.left)}.`;
}

/** What is said beside the choice to set this Mac up like the other of
 *  when that Mac last saved its own settings; empty when it isn't known. */
export function setUpLikeWords(savedAt: number | null, now: number): string {
  if (savedAt === null) return '';
  const at = new Date(savedAt);
  const day =
    at.toDateString() === new Date(now).toDateString()
      ? 'today'
      : `on ${at.toLocaleDateString(undefined, { dateStyle: 'medium' })}`;
  return `That Mac’s own settings were last saved ${day}.`;
}
