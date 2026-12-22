// The note the launcher's footer shows of what an action did ("Copied",
// "Paused 2 downloads", or why a held row can't be run): how long it stays,
// and whether it is drawn whole. No Electron, Node or React imports, so the
// launcher page and the unit tests load it.
import type { RunDone } from 'offlane-core/shared/launcher/types';

import { pageFilesNote } from '../acceptFiles';

/** A note in the footer. */
export interface FooterNote {
  text: string;
  /** It takes reading, so it stays longer (RunDone.slow). */
  slow?: boolean;
  /** Its end matters as much as its start, so it wraps and is never cut
   *  short (RunDone.whole: See Why's reason). */
  whole?: boolean;
  /** Which saying of it this is: a note said again in the same words, as
   *  a second ⌘Z answered as the first was, has another count, so it is
   *  drawn afresh and VoiceOver reads it again. */
  count?: number;
}

/** `note` said afresh after `shown`, the note in the footer now: with a
 *  count of its own, so it is never taken for the one already there, even
 *  in the same words. */
export const saidAfresh = (
  note: FooterNote,
  shown: FooterNote | null,
): FooterNote => ({ ...note, count: (shown?.count ?? 0) + 1 });

/** How long a note stays: a short one, and one that takes reading. */
export const NOTE_MS = 2000;
export const SLOW_NOTE_MS = 5000;

/** The least time a note that takes reading is seen, however it goes: by
 *  fading, or as the panel hides after it (laterHide.ts). */
export const SLOW_NOTE_LEAST_MS = 4000;

/** The note of an action's result, or null when it has nothing to say. */
export function noteOf(result: RunDone): FooterNote | null {
  if (!result.toast) return null;
  return {
    text: result.toast,
    ...(result.slow && { slow: true }),
    ...(result.whole && { whole: true }),
  };
}

/** How long a note stays before it fades. A note drawn whole is the reason
 *  something can't be done, so it is given time to be read even if the
 *  core didn't also say it takes reading. */
export const noteTime = (note: FooterNote): number =>
  note.slow || note.whole ? SLOW_NOTE_MS : NOTE_MS;

/**
 * What ⇥ says on the row of a tool that takes its files only on its page
 * (see pageFilesNote), as a note: drawn whole, as it is longer than the
 * footer's pill beside what ↵ does, and its end says what to do. So it
 * wraps, and stays long enough to read.
 */
export const pageFilesSaid = (tool: string): FooterNote => ({
  text: pageFilesNote(tool),
  whole: true,
});
