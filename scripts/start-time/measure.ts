// SPDX-License-Identifier: GPL-3.0-or-later
// What the start-time script decides, kept apart from what it does so tests
// can check it: which way each run reaches the core, which window is the
// one that counts, when it first painted, and whether the times are within
// what was allowed. The script itself (run.ts) starts the packaged app,
// reads the window's paint through its debugging port and quits it.
//
// Three ways the app starts are timed against each other:
// - inproc: the core in the app's own process, as before it had one of its
//   own. What the others are measured against.
// - warm: the core already running in its own process; the app only joins
//   it.
// - cold: no core running; the app starts one and waits for it.
// The app may take at most 10 % longer than inproc to first paint when the
// core is running already, and at most 25 % longer when it has to start
// one.
import path from 'node:path';

export type Mode = 'inproc' | 'warm' | 'cold';

export const MODES: readonly Mode[] = ['inproc', 'cold', 'warm'];

/** How much longer than inproc each way may take, at the median. */
export const BUDGETS: Readonly<Record<Exclude<Mode, 'inproc'>, number>> = {
  warm: 0.1,
  cold: 0.25,
};

/** What the script was asked to do. */
export type Options = {
  /** The packaged app (Offlane.app) or its executable. */
  app: string;
  /** Rounds that count, each starting the app once in every mode. */
  rounds: number;
  /** Rounds run first and not counted: the disk's caches fill. */
  warmUp: number;
  /** The app's debugging port, on this computer only. */
  port: number;
  /** The modes to time; inproc is always among them, as the others are
   *  judged against it. */
  modes: Mode[];
};

export const DEFAULTS = {
  rounds: 5,
  warmUp: 1,
  port: 9339,
};

/** The packaged app Forge makes in this checkout, for this Mac. */
export const defaultApp = (cwd: string, arch: string): string =>
  path.join(cwd, 'out', `Offlane-darwin-${arch}`, 'Offlane.app');

/** The program to start: an app bundle's own, or the one given. */
export const executableOf = (app: string): string =>
  /\.app\/?$/.test(app)
    ? path.join(app.replace(/\/$/, ''), 'Contents', 'MacOS', 'Offlane')
    : app;

/** A whole number within [min, max], or null. */
function whole(text: string | undefined, min: number, max: number) {
  if (text === undefined || !/^\d{1,6}$/.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

export const USAGE = `Times Offlane's start to its first paint, three ways.

  npm run start-time -- [--app <Offlane.app>] [--rounds 5] [--warm-up 1]
                        [--port 9339] [--modes inproc,cold,warm]

Quit Offlane first (⌘⌥Q), and stop any development build (npm run stop).
Between runs the script stops the app's core, so don't run it while the
core has work under way. While it runs, the app's debugging port is open
to programs on this Mac.`;

/**
 * Reads the script's arguments. Gives the options, or what is wrong with
 * them in words.
 */
export function parseArgs(
  argv: readonly string[],
  where: { cwd: string; arch: string },
): Options | { error: string } {
  const options: Options = {
    app: defaultApp(where.cwd, where.arch),
    rounds: DEFAULTS.rounds,
    warmUp: DEFAULTS.warmUp,
    port: DEFAULTS.port,
    modes: [...MODES],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i];
    const value = argv[i + 1];
    if (name === '--help' || name === '-h') return { error: USAGE };
    if (value === undefined || value.startsWith('--')) {
      return { error: `${name} needs a value.\n\n${USAGE}` };
    }
    i += 1;
    switch (name) {
      case '--app':
        options.app = path.resolve(where.cwd, value);
        break;
      case '--rounds': {
        const rounds = whole(value, 1, 50);
        if (rounds === null) return { error: '--rounds is from 1 to 50.' };
        options.rounds = rounds;
        break;
      }
      case '--warm-up': {
        const warmUp = whole(value, 0, 10);
        if (warmUp === null) return { error: '--warm-up is from 0 to 10.' };
        options.warmUp = warmUp;
        break;
      }
      case '--port': {
        const port = whole(value, 1024, 65535);
        if (port === null) {
          return { error: '--port is from 1024 to 65535.' };
        }
        options.port = port;
        break;
      }
      case '--modes': {
        const asked = value.split(',').map((mode) => mode.trim());
        const unknown = asked.filter(
          (mode) => !(MODES as readonly string[]).includes(mode),
        );
        if (unknown.length > 0 || asked.length === 0) {
          return { error: `--modes takes ${MODES.join(', ')}.` };
        }
        // In the order runs are made, inproc always among them.
        options.modes = MODES.filter(
          (mode) => mode === 'inproc' || asked.includes(mode),
        );
        break;
      }
      default:
        return { error: `${name} isn't known.\n\n${USAGE}` };
    }
  }
  return options;
}

/**
 * The environment the app is started with in `mode`. Only the way it
 * reaches the core changes; a development checkout of the core is never
 * used, as a packaged app ignores it anyway.
 */
export function envFor(
  mode: Mode,
  base: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined) continue;
    if (name === 'OFFLANE_CORE' || name === 'OFFLANE_CORE_DIR') continue;
    env[name] = value;
  }
  if (mode === 'inproc') env.OFFLANE_CORE = 'inproc';
  return env;
}

/** What each mode needs of the core before the app starts: none running
 *  (inproc would be a second owner of the core's data; cold must start
 *  one), or one running. */
export const coreBefore = (mode: Mode): 'stopped' | 'running' =>
  mode === 'warm' ? 'running' : 'stopped';

/** The app's arguments: its debugging port, which Chromium opens on this
 *  computer's own address only. */
export const appArgs = (port: number): string[] => [
  `--remote-debugging-port=${port}`,
];

/** A page the debugging port lists, as far as the script needs it. */
export type Target = { url: string; socket: string };

/**
 * The main window's page in what the debugging port lists, or null: a
 * page whose address is the main window's, reached through this computer.
 * The launcher's panel and anything else are left alone.
 */
export function mainWindowOf(listed: unknown, port: number): Target | null {
  if (!Array.isArray(listed)) return null;
  for (const entry of listed as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const { type, url, webSocketDebuggerUrl } = entry as Record<
      string,
      unknown
    >;
    if (type !== 'page' || typeof url !== 'string') continue;
    if (typeof webSocketDebuggerUrl !== 'string') continue;
    if (!/\/main_window\//.test(url)) continue;
    const local = new RegExp(`^ws://(127\\.0\\.0\\.1|localhost):${port}/`);
    if (!local.test(webSocketDebuggerUrl)) continue;
    return { url, socket: webSocketDebuggerUrl };
  }
  return null;
}

/**
 * What the page is asked, in its own context: when it first painted
 * something, as a time on the wall clock (its time origin plus the
 * paint's). It waits for the paint if it hasn't come yet.
 */
export const PAINT_EXPRESSION = `new Promise((done) => {
  const answer = (entry) => done({
    origin: performance.timeOrigin,
    paint: entry.startTime,
    name: entry.name,
  });
  const pick = (entries) =>
    entries.find((entry) => entry.name === 'first-contentful-paint') ??
    entries.find((entry) => entry.name === 'first-paint');
  const now = pick(performance.getEntriesByType('paint'));
  if (now) return answer(now);
  new PerformanceObserver((list, observer) => {
    const found = pick(list.getEntries());
    if (!found) return;
    observer.disconnect();
    answer(found);
  }).observe({ type: 'paint', buffered: true });
})`;

/** When the page says it painted, on the wall clock, or null if what it
 *  said isn't that. */
export function paintedAt(answer: unknown): number | null {
  if (!answer || typeof answer !== 'object') return null;
  const { origin, paint } = answer as Record<string, unknown>;
  if (typeof origin !== 'number' || typeof paint !== 'number') return null;
  if (!Number.isFinite(origin) || !Number.isFinite(paint)) return null;
  if (origin <= 0 || paint < 0) return null;
  return origin + paint;
}

/** The longest a start may take before it counts as broken, not slow. */
export const START_LIMIT_MS = 60_000;

/**
 * From the app's start to its first paint, in milliseconds, or null when
 * the two can't be from the same start (before it, or far after).
 */
export function startToPaint(
  startedAt: number,
  painted: number,
): number | null {
  const took = painted - startedAt;
  return took >= 0 && took <= START_LIMIT_MS ? took : null;
}

export type Summary = {
  count: number;
  median: number;
  best: number;
  worst: number;
};

/** The middle, best and worst of some times; null for none. */
export function summarise(times: readonly number[]): Summary | null {
  if (times.length === 0) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  return {
    count: sorted.length,
    median,
    best: sorted[0],
    worst: sorted[sorted.length - 1],
  };
}

export type Verdict = {
  mode: Exclude<Mode, 'inproc'>;
  /** How much longer than inproc it took at the median (0.08 = 8 %). */
  slower: number;
  allowed: number;
  ok: boolean;
};

/**
 * Each mode's median against inproc's, and whether it is within what is
 * allowed. Nothing is judged without inproc's own times.
 */
export function judge(
  summaries: Partial<Record<Mode, Summary | null>>,
): Verdict[] {
  const base = summaries.inproc;
  if (!base || base.median <= 0) return [];
  const verdicts: Verdict[] = [];
  for (const mode of ['warm', 'cold'] as const) {
    const summary = summaries[mode];
    if (!summary) continue;
    const slower = summary.median / base.median - 1;
    const allowed = BUDGETS[mode];
    // Compared as times, not as the ratio, so exactly the budget passes.
    const ok = summary.median <= base.median * (1 + allowed);
    verdicts.push({ mode, slower, allowed, ok });
  }
  return verdicts;
}

const WORDS: Record<Mode, string> = {
  inproc: 'Core in the app',
  warm: 'Core already running',
  cold: 'Core started by the app',
};

const ms = (value: number) => `${Math.round(value)} ms`;
const percent = (value: number) =>
  `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)} %`;

/** The table the script prints at the end. */
export function report(
  summaries: Partial<Record<Mode, Summary | null>>,
  failed: Partial<Record<Mode, number>>,
  coreMemoryMb: number | null,
): string {
  const lines = ['Start to first paint (median, best, worst):'];
  for (const mode of MODES) {
    if (!(mode in summaries) && !(mode in failed)) continue;
    const summary = summaries[mode];
    const misses = failed[mode] ?? 0;
    const missed = misses > 0 ? `, ${misses} failed` : '';
    lines.push(
      summary
        ? `  ${WORDS[mode].padEnd(24)} ${ms(summary.median).padStart(8)} ${ms(summary.best).padStart(8)} ${ms(summary.worst).padStart(8)}  (${summary.count} runs${missed})`
        : `  ${WORDS[mode].padEnd(24)} no times${missed}`,
    );
  }
  const verdicts = judge(summaries);
  if (verdicts.length > 0) lines.push('', 'Against the core in the app:');
  for (const verdict of verdicts) {
    lines.push(
      `  ${WORDS[verdict.mode].padEnd(24)} ${percent(verdict.slower).padStart(8)}  (allowed ${percent(verdict.allowed)})  ${verdict.ok ? 'OK' : 'TOO SLOW'}`,
    );
  }
  if (coreMemoryMb !== null) {
    lines.push(
      '',
      `The core's memory with the app closed: ${coreMemoryMb.toFixed(0)} MB (with its helper processes)`,
    );
  }
  return lines.join('\n');
}

/** Whether every judged mode is within what is allowed, and inproc and at
 *  least one other mode were timed. */
export const allWithin = (
  summaries: Partial<Record<Mode, Summary | null>>,
): boolean => {
  const verdicts = judge(summaries);
  return verdicts.length > 0 && verdicts.every((verdict) => verdict.ok);
};

/**
 * Whether `command` (as `ps` shows it) is Offlane's core started from
 * `executable`: that program, with --core among its arguments. No other
 * process is ever stopped, another copy of the app's core included.
 */
export function isCoreCommand(command: string, executable: string): boolean {
  const line = command.trim();
  if (!line.startsWith(executable)) return false;
  const rest = line.slice(executable.length);
  if (rest !== '' && !rest.startsWith(' ')) return false;
  return rest.split(/\s+/).includes('--core');
}

/**
 * The processes in `ps -axo pid=,command=` that are this app's cores
 * (see isCoreCommand), found by what they are rather than by the core's
 * lock, so none is missed wherever its data folder is.
 */
export function coresIn(psOutput: string, executable: string): number[] {
  const found: number[] = [];
  for (const line of psOutput.split('\n')) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    if (pid > 0 && isCoreCommand(match[2], executable)) found.push(pid);
  }
  return found;
}

/**
 * The memory of the process `root` and every process under it, in MB, from
 * `ps -axo pid=,ppid=,rss=` (RSS in KB); null when `root` isn't listed.
 */
export function treeMemoryMb(psOutput: string, root: number): number | null {
  const children = new Map<number, number[]>();
  const rss = new Map<number, number>();
  for (const line of psOutput.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    if (!match) continue;
    const [pid, ppid, kb] = match.slice(1).map(Number);
    rss.set(pid, kb);
    children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  if (!rss.has(root)) return null;
  let total = 0;
  const seen = new Set<number>();
  const queue = [root];
  while (queue.length > 0) {
    const pid = queue.pop()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    total += rss.get(pid) ?? 0;
    queue.push(...(children.get(pid) ?? []));
  }
  return total / 1024;
}
