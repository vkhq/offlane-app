// The note the launcher's footer shows of what an action did ("Copied",
// "Paused 2 downloads", or why a held row can't be run): how long it stays,
// and whether it is drawn whole. No Electron, Node or React imports, so the
// launcher page and the unit tests load it.
import type { RunDone } from 'offlane-core/shared/launcher/types';

/** A note in the footer. */
export interface FooterNote {
  text: string;
  /** It takes reading, so it stays longer (RunDone.slow). */
  slow?: boolean;
  /** Its end matters as much as its start, so it wraps and is never cut
   *  short (RunDone.whole: See Why's reason). */
  whole?: boolean;
}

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
