// The launcher's frame trace, beside the query and show trace (trace.ts):
// how long a key that changes what the panel shows (⌘K's actions, Clipboard
// History, a grid, Esc back) takes to its first frame, and how many frames a
// scroll of the list drops. Same prefix, same clock and the same one-line
// JSON as the other lines, so a bench reads them all alike. It is off unless
// OFFLANE_TRACE=launcher is set, and while off nothing is timed or written.
// No Electron, Node or React imports, so main, the launcher page and the
// unit tests all load it.
import { newTraceId, TRACE_PREFIX } from './trace';

/** What the panel shows, as the frame trace names it. */
export const FRAME_SCREENS = [
  'main',
  'actions',
  'clipboard',
  'grid',
  'view',
] as const;

export type FrameScreen = (typeof FRAME_SCREENS)[number];

/** A key changed what the panel shows: when it was pressed and when the
 *  first frame showing the change was drawn, both in epoch ms. */
export interface ViewReport {
  kind: 'view';
  view: FrameScreen;
  at: number;
  paint: number;
}

/** A scroll of the list, from its first frame to its last: how long it
 *  took, how many frames were drawn, how many were missed, and the time
 *  between two frames the display gives, all as the page saw them. */
export interface ScrollReport {
  kind: 'scroll';
  at: number;
  ms: number;
  frames: number;
  dropped: number;
  interval: number;
}

export type FrameReport = ViewReport | ScrollReport;

/** The longest a report's times may span: a minute, as for a query. */
const MAX_MS = 60_000;

/** The most frames a minute's scroll can draw, at 240 Hz with room. */
const MAX_FRAMES = 20_000;

/** The shortest and longest time between frames believed: 240 Hz to 1 Hz. */
const MIN_INTERVAL = 4;
const MAX_INTERVAL = 1000;

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isCount = (value: unknown, max: number): value is number =>
  Number.isSafeInteger(value) &&
  (value as number) >= 0 &&
  (value as number) <= max;

/**
 * A report from the page, which is untrusted: one of the two kinds, with
 * only its own fields, each a number in range, a screen from the list, and
 * the times in order and within a minute. Anything else gives null.
 */
export function checkFrameReport(value: unknown): FrameReport | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const fields = value as Record<string, unknown>;
  if (fields.kind === 'view') {
    const { view, at, paint } = fields;
    if (Object.keys(fields).length !== 4) return null;
    if (!(FRAME_SCREENS as readonly unknown[]).includes(view)) return null;
    if (!isTime(at) || !isTime(paint)) return null;
    if (paint < at || paint - at > MAX_MS) return null;
    return { kind: 'view', view: view as FrameScreen, at, paint };
  }
  if (fields.kind === 'scroll') {
    const { at, ms, frames, dropped, interval } = fields;
    if (Object.keys(fields).length !== 6) return null;
    if (!isTime(at)) return null;
    if (typeof ms !== 'number' || !(ms >= 0 && ms <= MAX_MS)) return null;
    if (!isCount(frames, MAX_FRAMES) || !isCount(dropped, MAX_FRAMES)) {
      return null;
    }
    if (typeof interval !== 'number') return null;
    if (!(interval >= MIN_INTERVAL && interval <= MAX_INTERVAL)) return null;
    return { kind: 'scroll', at, ms, frames, dropped, interval };
  }
  return null;
}

/** Rounds a time to a tenth of a millisecond, as every line has it. */
const tenth = (ms: number): number => Math.round(ms * 10) / 10;

/** The line written for one report: the prefix, then one line of JSON made
 *  of main's id and the checked numbers alone, so a page can't put text of
 *  its own in the log. */
export function frameLine(report: FrameReport, id: string): string {
  const body =
    report.kind === 'view'
      ? {
          side: 'classic',
          id,
          view: report.view,
          at: tenth(report.at),
          ms: { paint: tenth(report.paint - report.at) },
        }
      : {
          side: 'classic',
          id,
          scroll: true,
          at: tenth(report.at),
          ms: { scroll: tenth(report.ms), interval: tenth(report.interval) },
          frames: report.frames,
          dropped: report.dropped,
        };
  return TRACE_PREFIX + JSON.stringify(body);
}

/**
 * The frames missed between frames drawn at these times (epoch ms, in
 * order), and the display's time between frames, taken as the shortest gap
 * seen (no shorter than 240 Hz's). A gap of n intervals, rounded, missed
 * n - 1 frames. Fewer than two frames miss none.
 */
export function droppedFrames(times: readonly number[]): {
  dropped: number;
  interval: number;
} {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i += 1) {
    const gap = times[i] - times[i - 1];
    if (gap > 0) gaps.push(gap);
  }
  if (gaps.length === 0) return { dropped: 0, interval: MIN_INTERVAL };
  const interval = Math.max(MIN_INTERVAL, Math.min(...gaps));
  let dropped = 0;
  for (const gap of gaps) {
    dropped += Math.max(0, Math.round(gap / interval) - 1);
  }
  return { dropped, interval: Math.min(interval, MAX_INTERVAL) };
}

/** The most lines main writes for the page in a minute: a person changes
 *  view or scrolls far less often, and a hostile page can't fill the log. */
export const FRAME_LINES_PER_MINUTE = 120;

/**
 * Main's half of the frame trace: checks each report and writes its line,
 * with an id of main's making, at most FRAME_LINES_PER_MINUTE a minute.
 * With the trace off it does nothing at all.
 */
export function mainFrameTrace(deps: {
  on: boolean;
  /** Wall-clock time in epoch ms. */
  now: () => number;
  log: (line: string) => void;
  newId?: () => string;
}): (value: unknown) => void {
  if (!deps.on) return () => {};
  const { now, log, newId = newTraceId } = deps;
  /** When each line of the last minute was written, oldest first. */
  const written: number[] = [];
  return (value) => {
    const report = checkFrameReport(value);
    if (!report) return;
    const time = now();
    while (written.length > 0 && time - written[0] >= 60_000) written.shift();
    if (written.length >= FRAME_LINES_PER_MINUTE) return;
    written.push(time);
    log(frameLine(report, newId()));
  };
}
