// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's show in the timing trace: from the hotkey (or the menu bar's
// Open Launcher) to the first rows drawn, one line per show, in the same
// format and on the same clock as each query's line (shared/launcher/trace).
// Main times the press, the first search it sends to the core after the show,
// and the show itself; the page reports when it had the answer and when its
// rows were drawn. It is off unless OFFLANE_TRACE=launcher is set, and while
// off nothing is timed and nothing is written. No Electron imports: the clock
// and the log are passed in, so the unit tests run it with fakes.
import {
  newTraceId,
  type ShowReport,
  TRACE_PREFIX,
} from '../../shared/launcher/trace';

/** What asked for the show: the hotkey, the menu bar's Open Launcher, or
 *  anything else (⌘⇧K, files handed over), which has no press to time. */
export type ShowVia = 'hotkey' | 'menu' | 'other';

/** The points of a show, in the order it passes them. */
export const SHOW_POINTS = [
  'hotkey',
  'asked',
  'shown',
  'answer',
  'paint',
] as const;

export type ShowPoint = (typeof SHOW_POINTS)[number];

/** The longest a show's point may be from its start: a minute, as for a
 *  query. A page's report of anything later is not believed. */
const MAX_POINT_MS = 60_000;

export interface ShowTrace {
  /** The hotkey or the menu's item was pressed: `act` is what it does, run
   *  at once. A show it leads to is timed from the press; a hide isn't. */
  press(via: Exclude<ShowVia, 'other'>, act: () => void): void;
  /** The panel's window was just shown. */
  shown(): void;
  /** A search is being sent to the core: the first after a show is the one
   *  asked for it. */
  asked(): void;
  /** The page's report of the show: untrusted, checked, and written once,
   *  only for the show waiting for it. */
  report(value: unknown): void;
}

const off: ShowTrace = {
  press: (_via, act) => act(),
  shown: () => {},
  asked: () => {},
  report: () => {},
};

/** A show's times on their way to its line. */
export interface ShowTimes {
  id: string;
  via: ShowVia;
  first: boolean;
  /** When the show began, in epoch ms: the press, or the show itself. */
  at: number;
  /** Each point's time from `at`, in ms. */
  ms: Partial<Record<ShowPoint, number>>;
}

/** Rounds a time to a tenth of a millisecond, as every line has it. */
const tenth = (ms: number): number => Math.round(ms * 10) / 10;

/** The line written for one show: the prefix, then one line of JSON. Only
 *  main's own values are in it, so a page can't put text in the log. */
export function showLine(show: ShowTimes): string {
  const ms: Record<string, number> = {};
  for (const point of SHOW_POINTS) {
    const time = show.ms[point];
    if (time !== undefined) ms[point] = tenth(time);
  }
  return (
    TRACE_PREFIX +
    JSON.stringify({
      side: 'classic',
      id: show.id,
      show: show.via,
      first: show.first,
      at: tenth(show.at),
      ms,
    })
  );
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * The page's report, which is untrusted: two times, the rows drawn no
 * earlier than the answer came, both no earlier than the show began and
 * within a minute of it. Anything else gives null.
 */
export function checkShowReport(value: unknown, at: number): ShowReport | null {
  if (typeof value !== 'object' || value === null) return null;
  const { answer, paint } = value as Record<string, unknown>;
  if (!isTime(answer) || !isTime(paint)) return null;
  if (answer < at || paint < answer) return null;
  if (paint - at > MAX_POINT_MS) return null;
  return { answer, paint };
}

/**
 * Main's half of the show's trace. One show waits for the page's report at
 * a time: a newer show writes the older one's line with the points it
 * reached, so each show still has its line, and nothing is kept beyond that
 * one, whatever the page sends. With the trace off it does nothing at all,
 * not even read the clock, but a press still does what it does.
 */
export function showTrace(deps: {
  on: boolean;
  /** Wall-clock time in epoch ms, with fractions. */
  now: () => number;
  log: (line: string) => void;
  newId?: () => string;
}): ShowTrace {
  if (!deps.on) return off;
  const { now, log, newId = newTraceId } = deps;
  /** The press being acted on now, and when it came. */
  let pressing: { via: ShowVia; at: number } | null = null;
  /** The show waiting for the page's report. */
  let pending: ShowTimes | null = null;
  /** Whether a show has been traced since the app started. */
  let showed = false;

  const write = (show: ShowTimes) => log(showLine(show));

  return {
    press(via, act) {
      pressing = { via, at: now() };
      try {
        act();
      } finally {
        pressing = null;
      }
    },
    shown() {
      const time = now();
      if (pending) write(pending);
      const press = pressing;
      pressing = null;
      const at = press?.at ?? time;
      pending = {
        id: newId(),
        via: press?.via ?? 'other',
        first: !showed,
        at,
        ms: { ...(press && { hotkey: 0 }), shown: time - at },
      };
      showed = true;
    },
    asked() {
      if (!pending || pending.ms.asked !== undefined) return;
      pending.ms.asked = now() - pending.at;
    },
    report(value) {
      if (!pending) return;
      const report = checkShowReport(value, pending.at);
      if (!report) return;
      const show = pending;
      pending = null;
      show.ms.answer = report.answer - show.at;
      show.ms.paint = report.paint - show.at;
      write(show);
    },
  };
}
