// SPDX-License-Identifier: GPL-3.0-or-later
// What the launchers' bench decides about time, kept apart from what it
// does so tests can check it: the trace lines both launchers and the core
// write with OFFLANE_TRACE=launcher (the app's on its output, the core's in
// core.log, the native launcher's in the unified log), lined up by trace
// id; the medians each measure takes from them; and the one table that
// puts Classic, Native and the budgets side by side.
//
// Every line has the same shape (see src/shared/launcher/trace.ts): the
// prefix "launcher-trace ", then one JSON object with the side, the trace
// id, the query, the time of its first point and each point's time from it.
// A query's last point is Classic's `paint` and native's `laidOut`. A show's
// line carries `show`, a change of view `view`, a scroll `scroll`; the
// native launcher's are read in the same shape where it writes them.
import { TRACE_PREFIX } from '../../src/shared/launcher/trace';

export type Side = 'core' | 'classic' | 'native';
export type Kind = 'classic' | 'native';
export const KINDS: readonly Kind[] = ['classic', 'native'];

/** One trace line, as read. */
export type TraceLine = {
  side: Side;
  id: string;
  /** The query, for a query's line. */
  q?: string;
  /** The time of the side's first point, in epoch ms. */
  at: number;
  ms: Record<string, number>;
  /** How a show was asked for, and whether it was the first. */
  show?: string;
  first?: boolean;
  /** The view a key changed to. */
  view?: string;
  /** A scroll's frames drawn and missed. */
  scroll?: boolean;
  frames?: number;
  dropped?: number;
  error?: true;
};

const SIDES: readonly Side[] = ['core', 'classic', 'native'];
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** The trace line in a line of a log, wherever in it the prefix is; null
 *  for any other line, or one whose JSON isn't a trace line's. */
export function parseTraceLine(text: string): TraceLine | null {
  const start = text.indexOf(TRACE_PREFIX);
  if (start === -1) return null;
  let value: unknown;
  try {
    value = JSON.parse(text.slice(start + TRACE_PREFIX.length));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const fields = value as Record<string, unknown>;
  const { side, id, q, at, ms } = fields;
  if (!SIDES.includes(side as Side)) return null;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}$/.test(id)) return null;
  if (!isNumber(at) || typeof ms !== 'object' || ms === null) return null;
  const points: Record<string, number> = {};
  for (const [point, time] of Object.entries(ms)) {
    if (isNumber(time)) points[point] = time;
  }
  const line: TraceLine = { side: side as Side, id, at, ms: points };
  if (typeof q === 'string') line.q = q;
  if (typeof fields.show === 'string') line.show = fields.show;
  if (typeof fields.first === 'boolean') line.first = fields.first;
  if (typeof fields.view === 'string') line.view = fields.view;
  if (fields.scroll === true) line.scroll = true;
  if (isNumber(fields.frames)) line.frames = fields.frames;
  if (isNumber(fields.dropped)) line.dropped = fields.dropped;
  if (fields.error === true) line.error = true;
  return line;
}

/** Every trace line in a log's text, the app's or the core's. */
export const traceLinesOf = (text: string): TraceLine[] =>
  text.split('\n').flatMap((line) => parseTraceLine(line) ?? []);

/** The native launcher's subsystem in the unified log, and its trace's
 *  category. */
export const NATIVE_SUBSYSTEM = 'app.offlane.launcher';
export const NATIVE_TRACE_CATEGORY = 'trace';

/** One entry of the unified log, as `log stream --style ndjson` gives it. */
export type LogEntry = {
  /** When it was logged, in epoch ms. */
  time: number;
  subsystem: string;
  category: string;
  message: string;
};

/** The time in `log`'s "2026-12-17 10:11:12.345678+0000" form, as epoch
 *  ms; null when it isn't one. */
export function logTime(text: string): number | null {
  const match =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?([+-]\d{2}):?(\d{2})$/.exec(
      text.trim(),
    );
  if (!match) return null;
  const [, day, clock, fraction = '', zoneHours, zoneMinutes] = match;
  const whole = Date.parse(`${day}T${clock}${zoneHours}:${zoneMinutes}`);
  if (!Number.isFinite(whole)) return null;
  return whole + (fraction ? Number(`0${fraction}`) * 1000 : 0);
}

/** The entries of `log`'s ndjson text; any other line is left out. */
export function parseUnifiedLog(text: string): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof value !== 'object' || value === null) continue;
    const { timestamp, subsystem, category, eventMessage } = value as Record<
      string,
      unknown
    >;
    if (typeof timestamp !== 'string' || typeof eventMessage !== 'string') {
      continue;
    }
    const time = logTime(timestamp);
    if (time === null) continue;
    entries.push({
      time,
      subsystem: typeof subsystem === 'string' ? subsystem : '',
      category: typeof category === 'string' ? category : '',
      message: eventMessage,
    });
  }
  return entries;
}

/** The native launcher's trace lines among the unified log's entries. */
export const nativeTraceLines = (entries: readonly LogEntry[]): TraceLine[] =>
  entries.flatMap((entry) =>
    entry.subsystem === NATIVE_SUBSYSTEM &&
    entry.category === NATIVE_TRACE_CATEGORY
      ? (parseTraceLine(entry.message) ?? [])
      : [],
  );

/** A query's lines from each side, by trace id. */
export type Lined = Partial<Record<Side, TraceLine>>;

/** Lines up every side's lines of the same query by their trace id. Shows,
 *  views and scrolls have ids of their own and line up with nothing. */
export function lineUp(lines: readonly TraceLine[]): Map<string, Lined> {
  const byId = new Map<string, Lined>();
  for (const line of lines) {
    const lined = byId.get(line.id) ?? {};
    lined[line.side] = line;
    byId.set(line.id, lined);
  }
  return byId;
}

/** Each launcher's last point for a query: when its rows were drawn. */
export const END_POINT: Readonly<Record<Kind, string>> = {
  classic: 'paint',
  native: 'laidOut',
};

/** A query line's time from its key to its rows drawn; null if it never
 *  got there. */
export function endOf(line: TraceLine): number | null {
  if (line.side === 'core') return null;
  const end = line.ms[END_POINT[line.side]];
  return end === undefined ? null : end;
}

/** A show's time to its first frame: its rows drawn where it says, else
 *  the panel shown. */
export function showFrameOf(line: TraceLine): number | null {
  for (const point of ['paint', 'laidOut', 'frame', 'shown']) {
    if (line.ms[point] !== undefined) return line.ms[point];
  }
  return null;
}

/** A stretch of the bench, in epoch ms: lines whose first point is in it
 *  belong to it. */
export type Stretch = { from: number; to: number };

export const within = (lines: readonly TraceLine[], stretch: Stretch) =>
  lines.filter((line) => line.at >= stretch.from && line.at <= stretch.to);

/** The middle of some numbers; null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** A measure as taken: a number, or why it wasn't taken. */
export type Taken = number | { notTaken: string };

export const notTaken = (why: string): Taken => ({ notTaken: why });
export const isTaken = (taken: Taken | undefined): taken is number =>
  typeof taken === 'number';

/** The median of some numbers, or why there were none. */
export const medianOr = (values: readonly number[], why: string): Taken =>
  median(values) ?? notTaken(why);

/** The median time to rows drawn of the queries `q` in these lines. */
export function queryMedian(
  lines: readonly TraceLine[],
  side: Kind,
  q: string,
): Taken {
  const ends = lines.flatMap((line) =>
    line.side === side && line.q === q && !line.error
      ? (endOf(line) ?? [])
      : [],
  );
  return medianOr(ends, `no ${side} trace line for “${q}”`);
}

/** The median time to the first frame of these lines' shows, the first
 *  after start or the others. */
export function showMedian(
  lines: readonly TraceLine[],
  side: Kind,
  first: boolean,
): Taken {
  const frames = lines.flatMap((line) =>
    line.side === side && line.show !== undefined && !!line.first === first
      ? (showFrameOf(line) ?? [])
      : [],
  );
  return medianOr(
    frames,
    `no ${side} trace line for a ${first ? 'first' : 'later'} show`,
  );
}

/** The median time from a key to the first frame of view `view`. */
export function viewMedian(
  lines: readonly TraceLine[],
  side: Kind,
  view: string,
): Taken {
  const frames = lines.flatMap((line) =>
    line.side === side && line.view === view && line.ms.paint !== undefined
      ? [line.ms.paint]
      : [],
  );
  return medianOr(frames, `no ${side} trace line for the ${view} view`);
}

/** When the bench posted an Esc: from just before the call to just after
 *  it returned, in epoch ms. */
export type EscapeAt = { from: number; to: number };

/**
 * The median time from Esc to the first frame of the search again: only
 * the changes to main whose key came within an Esc the bench posted, so a
 * change after another key (↵, a letter) isn't counted.
 */
export function escapeBackMedian(
  lines: readonly TraceLine[],
  side: Kind,
  escapes: readonly EscapeAt[],
): Taken {
  const frames = lines.flatMap((line) =>
    line.side === side &&
    line.view === 'main' &&
    line.ms.paint !== undefined &&
    escapes.some((esc) => line.at >= esc.from && line.at <= esc.to)
      ? [line.ms.paint]
      : [],
  );
  return medianOr(frames, `no ${side} trace line for Esc back to the search`);
}

/** The share of frames missed while scrolling, in percent, and the
 *  display's rate as the frames say; or why there is none. */
export function scrollDrops(
  lines: readonly TraceLine[],
  side: Kind,
): { dropped: Taken; hz: number | null } {
  let frames = 0;
  let dropped = 0;
  const intervals: number[] = [];
  for (const line of lines) {
    if (line.side !== side || !line.scroll) continue;
    frames += line.frames ?? 0;
    dropped += line.dropped ?? 0;
    if (line.ms.interval !== undefined) intervals.push(line.ms.interval);
  }
  if (frames + dropped === 0) {
    return {
      dropped: notTaken(`no ${side} trace line for a scroll`),
      hz: null,
    };
  }
  const interval = median(intervals);
  return {
    dropped: (dropped / (frames + dropped)) * 100,
    hz: interval ? Math.round(1000 / interval) : null,
  };
}

/** Every time to rows drawn, per key, of typing `text` one key at a time:
 *  for each prefix of it, the median over the runs. */
export function perKey(
  lines: readonly TraceLine[],
  side: Kind,
  text: string,
): number[] {
  const keys: number[] = [];
  for (let length = 1; length <= text.length; length += 1) {
    const taken = queryMedian(lines, side, text.slice(0, length));
    if (isTaken(taken)) keys.push(taken);
  }
  return keys;
}

/** The first line of a log that says the launcher is ready, as `ready` on
 *  its own; not one that says it is getting ready, is late, failed, or
 *  couldn't be got ready (any "not" or "n't", either apostrophe). Null
 *  when there is none. */
export function firstReady(
  entries: readonly { time: number; message: string }[],
): number | null {
  for (const entry of entries) {
    if (
      /\bready\b/i.test(entry.message) &&
      !/\bfail|\bnot\b|n['’]t\b|\bgetting\b.*\bready|taking a while/i.test(
        entry.message,
      )
    ) {
      return entry.time;
    }
  }
  return null;
}

/** The lines of core.log, each with its time: "<ISO time> <level> <text>". */
export function coreLogEntries(
  text: string,
): { time: number; message: string }[] {
  const entries: { time: number; message: string }[] = [];
  for (const line of text.split('\n')) {
    const match =
      /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s+\S+\s+(.*)$/.exec(
        line,
      );
    if (!match) continue;
    const time = Date.parse(match[1]);
    if (Number.isFinite(time)) entries.push({ time, message: match[2] });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// What one launcher gave, and the table.

export const MEMORY_MOMENTS = ['S1', 'S2+5', 'S2+60', 'Q50'] as const;
export type MemoryMoment = (typeof MEMORY_MOMENTS)[number];

export const MEMORY_WORDS: Readonly<Record<MemoryMoment, string>> = {
  S1: 'S1 rest (hidden, 60 s settled)',
  'S2+5': 'S2 + 5 s after one show',
  'S2+60': 'S2 + 60 s after one show',
  Q50: 'after 50 queries',
};

export const FIRST_LETTERS = ['s', 'z'] as const;
/** The letter typed after each first letter, for a later key to compare. */
export const SECOND_LETTER: Readonly<
  Record<(typeof FIRST_LETTERS)[number], string>
> = {
  s: 'a',
  z: 'o',
};
export const BURST_WORDS = ['safari', 'weather tokyo'] as const;
export const BURST_GAPS = [5, 80] as const;
export const LONG_QUERY = 'convert video to gif';
export const VIEWS = ['actions', 'clipboard', 'grid', 'main'] as const;
export const VIEW_WORDS: Readonly<Record<(typeof VIEWS)[number], string>> = {
  actions: '⌘K actions',
  clipboard: 'Clipboard History',
  grid: 'a grid view',
  main: 'Esc back',
};

/** CPU at rest over a minute: the launcher's process, and all of Offlane
 *  (whichever process draws the menu bar's gauges among them). */
export type RestUse = {
  launcherCpu: Taken;
  launcherWakeups: Taken;
  allCpu: Taken;
  allWakeups: Taken;
};

/** Every measure of a rest, not taken for the same reason. */
export const restUntaken = (why: string): RestUse => {
  const none = notTaken(why);
  return {
    launcherCpu: none,
    launcherWakeups: none,
    allCpu: none,
    allWakeups: none,
  };
};

/** Everything measured of one launcher. */
export type KindResult = {
  memory: Record<MemoryMoment, { launcher: Taken; all: Taken }>;
  /** At rest with the menu bar gauges off (as installed), then on. */
  rest: { gaugesOff: RestUse; gaugesOn: RestUse };
  /** CPU seconds of all of Offlane across the 20 queries. */
  typingCpu: Taken;
  show: { cold: Taken; warm: Taken };
  firstLetter: Record<
    (typeof FIRST_LETTERS)[number],
    { first: Taken; later: Taken }
  >;
  burst: Record<
    (typeof BURST_WORDS)[number],
    Record<(typeof BURST_GAPS)[number], Taken>
  >;
  longQuery: { median: Taken; worst: Taken };
  scroll: { dropped: Taken; hz: number | null };
  views: Record<(typeof VIEWS)[number], Taken>;
  start: { launcher: Taken; core: Taken };
  /** How its panel was shown, in words. */
  shownBy: string;
};

/** A result with every measure not taken, for the same reason. */
export function untaken(why: string): KindResult {
  const none = notTaken(why);
  const pair = { launcher: none, all: none };
  return {
    memory: { S1: pair, 'S2+5': pair, 'S2+60': pair, Q50: pair },
    rest: { gaugesOff: restUntaken(why), gaugesOn: restUntaken(why) },
    typingCpu: none,
    show: { cold: none, warm: none },
    firstLetter: {
      s: { first: none, later: none },
      z: { first: none, later: none },
    },
    burst: {
      safari: { 5: none, 80: none },
      'weather tokyo': { 5: none, 80: none },
    },
    longQuery: { median: none, worst: none },
    scroll: { dropped: none, hz: null },
    views: { actions: none, clipboard: none, grid: none, main: none },
    start: { launcher: none, core: none },
    shownBy: `not shown: ${why}`,
  };
}

/** One row of the table. A cell is null for a launcher that wasn't run.
 *  `ok` is the budget's verdict on the native launcher, which the budgets
 *  are for; null where there is no budget or nothing to judge. */
export type Row = {
  id: string;
  what: string;
  unit: string;
  /** A measure, or words where the row says how something was done. */
  classic: Taken | string | null;
  native: Taken | string | null;
  budget: string;
  ok: boolean | null;
};

/** Whether a measure is within a budget: null when it can't be told. */
type Judge = (native: number, classic: Taken | null) => boolean | null;

const below =
  (limit: number): Judge =>
  (value) =>
    value < limit;

/**
 * The table's rows from what each launcher gave (null for one not run).
 * Every budget is judged on the native launcher, with Classic beside it.
 */
export function tableRows(
  classic: KindResult | null,
  native: KindResult | null,
): Row[] {
  const rows: Row[] = [
    {
      id: 'Show',
      what: 'Shown by',
      unit: '',
      classic: classic ? classic.shownBy : null,
      native: native ? native.shownBy : null,
      budget: '',
      ok: null,
    },
  ];
  const add = (
    id: string,
    what: string,
    unit: string,
    pick: (result: KindResult) => Taken,
    budget = '',
    judge: Judge | null = null,
  ) => {
    const c = classic ? pick(classic) : null;
    const n = native ? pick(native) : null;
    rows.push({
      id,
      what,
      unit,
      classic: c,
      native: n,
      budget,
      ok: judge && isTaken(n ?? undefined) ? judge(n as number, c) : null,
    });
  };
  /** Within `factor` of another of the native launcher's measures, and no
   *  slower than Classic's same measure where that was taken. */
  const relative =
    (
      other: (result: KindResult) => Taken,
      factor: number,
      andClassic: boolean,
    ): Judge =>
    (value, c) => {
      if (!native) return null;
      const base = other(native);
      if (!isTaken(base)) return null;
      if (value > base * factor) return false;
      if (andClassic && isTaken(c ?? undefined) && value > (c as number))
        return false;
      return true;
    };
  const notSlower: Judge = (value, c) =>
    isTaken(c ?? undefined) ? value <= (c as number) : null;

  for (const moment of MEMORY_MOMENTS) {
    add(
      'Memory',
      `Memory, ${MEMORY_WORDS[moment]}: launcher process`,
      'MB',
      (r) => r.memory[moment].launcher,
      '< 40 MB',
      below(40),
    );
    add(
      'Memory',
      `Memory, ${MEMORY_WORDS[moment]}: all of Offlane`,
      'MB',
      (r) => r.memory[moment].all,
      '< 150 MB',
      below(150),
    );
  }
  for (const gauges of ['off', 'on'] as const) {
    const rest = (r: KindResult) =>
      gauges === 'off' ? r.rest.gaugesOff : r.rest.gaugesOn;
    add(
      'CPU at rest',
      `CPU at rest, 60 s, gauges ${gauges}: launcher process`,
      '%',
      (r) => rest(r).launcherCpu,
      '< 0.1 %',
      below(0.1),
    );
    add(
      'CPU at rest',
      `Idle wakeups at rest, gauges ${gauges}: launcher process`,
      '/s',
      (r) => rest(r).launcherWakeups,
      '< 1 /s',
      below(1),
    );
    add(
      'CPU at rest',
      `CPU at rest, 60 s, gauges ${gauges}: all of Offlane`,
      '%',
      (r) => rest(r).allCpu,
    );
    add(
      'CPU at rest',
      `Idle wakeups at rest, gauges ${gauges}: all of Offlane`,
      '/s',
      (r) => rest(r).allWakeups,
    );
  }
  add(
    'CPU typing',
    'CPU time while typing 20 queries: all of Offlane',
    's',
    (r) => r.typingCpu,
    '≤ Classic',
    notSlower,
  );
  add(
    'Show',
    'Show, to first frame: cold (first after start)',
    'ms',
    (r) => r.show.cold,
    '< 150 ms',
    below(150),
  );
  add(
    'Show',
    'Show, to first frame: warm',
    'ms',
    (r) => r.show.warm,
    '< 30 ms',
    below(30),
  );
  for (const letter of FIRST_LETTERS) {
    add(
      'First letter',
      `First letter “${letter}” from the empty query`,
      'ms',
      (r) => r.firstLetter[letter].first,
      '≤ 1.5× a later key, ≤ Classic',
      relative((r) => r.firstLetter[letter].later, 1.5, true),
    );
    add(
      'First letter',
      `Later key “${letter}${SECOND_LETTER[letter]}”`,
      'ms',
      (r) => r.firstLetter[letter].later,
    );
  }
  for (const word of BURST_WORDS) {
    for (const gap of BURST_GAPS) {
      add(
        'Burst',
        `Burst “${word}”, keys ${gap} ms apart: last key`,
        'ms',
        (r) => r.burst[word][gap],
        '≤ 1.5× a single key',
        relative((r) => r.firstLetter.s.later, 1.5, false),
      );
    }
  }
  add(
    'Long query',
    `“${LONG_QUERY}” 80 ms a key: median key`,
    'ms',
    (r) => r.longQuery.median,
  );
  add(
    'Long query',
    `“${LONG_QUERY}” 80 ms a key: slowest key`,
    'ms',
    (r) => r.longQuery.worst,
  );
  rows.push(
    (() => {
      const c = classic ? classic.scroll.dropped : null;
      const n = native ? native.scroll.dropped : null;
      const hz = native?.scroll.hz ?? null;
      let ok: boolean | null = null;
      if (isTaken(n ?? undefined) && hz !== null) {
        ok = hz <= 61 ? (n as number) === 0 : (n as number) < 1;
      }
      return {
        id: 'Scroll',
        what: 'Scrolling 500 file rows: frames dropped',
        unit: '%',
        classic: c,
        native: n,
        budget: 'none at 60 Hz, < 1 % at 120 Hz',
        ok,
      };
    })(),
  );
  for (const view of VIEWS) {
    add(
      'Views',
      `${VIEW_WORDS[view]}, to first frame`,
      'ms',
      (r) => r.views[view],
      '< 50 ms',
      below(50),
    );
  }
  add(
    'Start',
    'Start to the launcher’s first ready line',
    'ms',
    (r) => r.start.launcher,
  );
  add(
    'Start',
    'Start to the core’s line that the launcher is ready',
    'ms',
    (r) => r.start.core,
  );
  return rows;
}

/** A number as the table shows it. */
function shown(value: number, unit: string): string {
  const digits = unit === '%' || unit === '/s' || unit === 's' ? 2 : 1;
  return `${value.toFixed(digits)} ${unit}`;
}

/** A cell of the table. */
export function cellText(taken: Taken | string | null, unit: string): string {
  if (taken === null) return 'not run';
  if (typeof taken === 'string') return taken;
  if (!isTaken(taken)) return `not taken: ${taken.notTaken}`;
  return shown(taken, unit);
}

/** Pipes and line breaks would break a Markdown table. Backslashes are
 *  escaped first, so one already before a pipe can't undo the pipe's. */
const safe = (text: string) =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' ');

/** The table as Markdown, for the run's summary page and the terminal. */
export function markdownTable(rows: readonly Row[]): string {
  const out = [
    '| Measure | What | Classic | Native | Budget (native) |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const verdict = row.ok === null ? '' : row.ok ? ' ✅' : ' ❌';
    out.push(
      `| ${row.id} | ${safe(row.what)} | ${safe(cellText(row.classic, row.unit))} | ${safe(cellText(row.native, row.unit))}${verdict} | ${safe(row.budget)} |`,
    );
  }
  return out.join('\n');
}

/** The JSON the bench writes, beside the table. */
export const launchersFile = (
  version: string,
  when: Date,
  results: Partial<Record<Kind, KindResult>>,
  rows: readonly Row[],
) => ({
  name: 'launchers',
  version,
  when: when.toISOString(),
  launchers: KINDS.filter((kind) => results[kind] !== undefined),
  results,
  rows,
});
