// SPDX-License-Identifier: GPL-3.0-or-later
// A moment to play from, found by Search Recordings, on its way to the page
// that plays it: the Recordings Library's for a recording, and a run's
// transcript in History for a file transcribed there. The page that opens
// takes it once, as its player is ready, so going back to the page later
// doesn't jump again.
import type { SaidMoment } from 'offlane-core/shared/recordings/said';

/** A recording of the Recordings Library, or a run, by its id. */
export type MomentOf = { recording: string } | { job: string };

const waiting = new Map<string, number>();

const keyOf = (which: MomentOf) =>
  'recording' in which ? `recording:${which.recording}` : `job:${which.job}`;

/** Keeps `moment` for the page about to open. Only the latest one asked for
 *  is kept: an older one never plays after it. */
export function playFromSoon(moment: SaidMoment): void {
  waiting.clear();
  waiting.set(keyOf(moment), moment.at);
}

/** The moment waiting for this recording or run, taken: null if none. */
export function takePlayFrom(which: MomentOf): number | null {
  const key = keyOf(which);
  const at = waiting.get(key);
  if (at === undefined) return null;
  waiting.delete(key);
  return at;
}

/** Whether a moment waits for this recording, without taking it. */
export const waitsFor = (which: MomentOf) => waiting.has(keyOf(which));
