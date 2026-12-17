// SPDX-License-Identifier: GPL-3.0-or-later
// A cold start in the launcher's timing trace: how long the app takes from
// its process starting to the launcher's panel being shown, so a slow first
// show (from a link that starts the app, say) can be put down to the part
// that is slow. One line per point, written as it is passed, so a start
// that stops part way still says how far it got. Each line has the same
// prefix and one-line JSON as a query's or a show's (shared/launcher/trace),
// with `at` the process's start in epoch ms and the point's time from it.
// It is off unless OFFLANE_TRACE=launcher is set, and while off nothing is
// timed and nothing is written. No Electron imports: the clock and the log
// are passed in, so the unit tests run it with fakes.
import { newTraceId, TRACE_PREFIX } from '../../shared/launcher/trace';

/** The points of a cold start, in the order it usually passes them: main's
 *  script running, the core's work begun and done (`work.start()`), the
 *  core turning the launcher on, the panel made, its page loaded, a show
 *  asked for (a link to the launcher, say), and the panel first shown. */
export const START_POINTS = [
  'main',
  'workStart',
  'workDone',
  'turnOn',
  'panel',
  'pageLoaded',
  'asked',
  'shown',
] as const;

export type StartPoint = (typeof START_POINTS)[number];

export interface StartTrace {
  /** A point was passed: its line is written the first time only, as only
   *  the start is timed, not a launcher turned on again later. */
  mark(point: StartPoint): void;
}

const off: StartTrace = { mark: () => {} };

/** Rounds a time to a tenth of a millisecond, as every line has it. */
const tenth = (ms: number): number => Math.round(ms * 10) / 10;

/** The line written for one point: the prefix, then one line of JSON. The
 *  id is the same on every line of one start, so they can be picked out
 *  together. */
export function startLine(
  id: string,
  origin: number,
  point: StartPoint,
  ms: number,
): string {
  return (
    TRACE_PREFIX +
    JSON.stringify({
      side: 'classic',
      id,
      start: point,
      at: tenth(origin),
      ms: { [point]: tenth(ms) },
    })
  );
}

/**
 * The start's trace. `sinceStart` is the time since the process started,
 * in ms (`performance.now()` in main), and `origin` when that was, in epoch
 * ms (`performance.timeOrigin`). With the trace off it does nothing at all,
 * not even read the clock.
 */
export function startTrace(deps: {
  on: boolean;
  sinceStart: () => number;
  origin: number;
  log: (line: string) => void;
  newId?: () => string;
}): StartTrace {
  if (!deps.on) return off;
  const { sinceStart, origin, log } = deps;
  const id = (deps.newId ?? newTraceId)();
  const passed = new Set<StartPoint>();
  return {
    mark(point) {
      if (passed.has(point)) return;
      passed.add(point);
      log(startLine(id, origin, point, sinceStart()));
    },
  };
}
