// SPDX-License-Identifier: GPL-3.0-or-later
// What the footprint bench decides, kept apart from what it does so tests
// can check it: which Offlane process is which, what each state's memory
// is over the rounds, whether it is within a budget, whether the panel or
// the main window shows, and whether Esc may be posted. The bench itself
// (run.ts) starts the app, moves it through its states the way a person
// would, and asks macOS's `footprint` at each.
//
// The states, in the order each round passes them:
// - S1 resting: the windows closed and the launcher hidden, measured 60 s
//   later.
// - S2 after a show: the launcher shown for 5 s and hidden again, measured
//   5 s and 60 s later.
// - S3 window open: the main window open on Home, measured 60 s later.
// - S4 closed again: the main window closed after S3, measured 60 s later.
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  fstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { PANEL_WIDTH } from '../../src/shared/launcher/size';
import { parseWindowLine, type WindowKind } from '../../src/main/windowLog';
import { executableOf, isCoreCommand } from '../start-time/measure';

/** The moments memory is measured at, in the order a round reaches them. */
export const MOMENTS = ['S1', 'S2+5', 'S2+60', 'S3', 'S4'] as const;
export type Moment = (typeof MOMENTS)[number];

export const MOMENT_WORDS: Readonly<Record<Moment, string>> = {
  S1: 'S1 resting',
  'S2+5': 'S2 after a show, +5 s',
  'S2+60': 'S2 after a show, +60 s',
  S3: 'S3 window open',
  S4: 'S4 closed again',
};

/** How long each wait is, in milliseconds. */
export const WAITS = {
  /** From a state being reached to its measure, for all but S2's first. */
  settle: 60_000,
  /** How long the launcher shows in S2, and S2's first measure after. */
  show: 5_000,
  /** The longest a state may take to be reached before the round fails. */
  reach: 10_000,
  /** The longest the app may take to load its launcher after it starts. */
  start: 60_000,
} as const;

/** What the bench was asked to do. */
export type Options = {
  /** The installed app (Offlane.app) or its executable. */
  app: string;
  rounds: number;
  /** The most the resting state's total may be, in MB; null for none, and
   *  then nothing fails. */
  budget: number | null;
  /** Where the results go as JSON; null for nowhere but the table. */
  out: string | null;
  /** Whether `footprint` is run through `sudo -n`, for a signed app whose
   *  memory macOS shows only to an administrator. */
  sudo: boolean;
  /** Whether only the resting state is measured: the main window is opened
   *  and closed once, and each round is then a minute's wait and a measure. */
  resting: boolean;
  /** Which launchers to measure side by side, each chosen through the
   *  launcher-kind file as Settings keeps it; null for the four states
   *  above alone, with whichever launcher is chosen. */
  launcher: LauncherChoice | null;
};

/** The launchers the bench can compare, one or both. */
export const LAUNCHER_CHOICES = ['classic', 'native', 'both'] as const;
export type LauncherChoice = (typeof LAUNCHER_CHOICES)[number];

/** The kinds a choice measures, in the order they run. */
export const kindsOf = (choice: LauncherChoice): ('classic' | 'native')[] =>
  choice === 'both' ? ['classic', 'native'] : [choice];

export const DEFAULTS = {
  app: '/Applications/Offlane.app',
  rounds: 3,
};

export const USAGE = `Measures the memory each Offlane process holds, in four states.

  npm run footprint -- [--app /Applications/Offlane.app] [--rounds 3]
                       [--budget <MB>] [--out <file.json>] [--sudo]
                       [--resting] [--launcher classic|native|both]

Quit Offlane first (⌘⌥Q); its core may keep running. The bench starts the
app, then opens and closes its windows and launcher through the menu bar,
an offlane:// link and Esc, as a person would. The terminal needs
Accessibility (System Settings › Privacy & Security). A round takes about
five minutes; leave the Mac alone while it runs.

--budget  the most the resting state's total may be, in MB
--out     also writes the results as JSON to this file
--sudo    runs footprint through sudo -n (run sudo -v first), where macOS
          won't show a signed app's memory otherwise
--resting measures only the resting state, after the main window was opened
          and closed once; a round is then a minute
--launcher measures the launchers instead, Classic, Native or both in one
          run, each chosen in turn through the launcher-kind file, which is
          put back as it was after: memory, CPU, and times from the trace
          (OFFLANE_TRACE=launcher), in one table. --out names the JSON,
          with the table beside it as .md; without it,
          launchers-<version>.json here. Takes about ten minutes a launcher.`;

/** A whole number within [min, max], or null. */
function whole(text: string | undefined, min: number, max: number) {
  if (text === undefined || !/^\d{1,6}$/.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

/**
 * Reads the bench's arguments. Gives the options, or what is wrong with
 * them in words.
 */
export function parseArgs(
  argv: readonly string[],
  cwd: string,
): Options | { error: string } {
  const options: Options = {
    app: DEFAULTS.app,
    rounds: DEFAULTS.rounds,
    budget: null,
    out: null,
    sudo: false,
    resting: false,
    launcher: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i];
    if (name === '--help' || name === '-h') return { error: USAGE };
    if (name === '--sudo') {
      options.sudo = true;
      continue;
    }
    if (name === '--resting') {
      options.resting = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      return { error: `${name} needs a value.\n\n${USAGE}` };
    }
    i += 1;
    switch (name) {
      case '--app':
        options.app = path.resolve(cwd, value);
        break;
      case '--rounds': {
        const rounds = whole(value, 1, 20);
        if (rounds === null) return { error: '--rounds is from 1 to 20.' };
        options.rounds = rounds;
        break;
      }
      case '--budget': {
        const budget = whole(value, 1, 100_000);
        if (budget === null) {
          return { error: '--budget is a whole number of MB.' };
        }
        options.budget = budget;
        break;
      }
      case '--out':
        options.out = path.resolve(cwd, value);
        break;
      case '--launcher':
        if (!(LAUNCHER_CHOICES as readonly string[]).includes(value)) {
          return { error: '--launcher is classic, native or both.' };
        }
        options.launcher = value as LauncherChoice;
        break;
      default:
        return { error: `${name} isn't known.\n\n${USAGE}` };
    }
  }
  if (options.launcher !== null && options.resting) {
    return { error: '--resting and --launcher measure different things.' };
  }
  return options;
}

/** The native launcher's name, as its bundle and its program are named. */
export const NATIVE_LAUNCHER_NAME = 'Offlane Launcher';

/** The app bundle's folder, the program in it that is the app, and the
 *  native launcher's program inside it (there or not). */
export function appPaths(app: string): {
  bundle: string;
  executable: string;
  launcher: string;
} {
  const executable = executableOf(app);
  const bundle = path.resolve(executable, '..', '..', '..');
  return {
    executable,
    bundle,
    launcher: path.join(
      bundle,
      'Contents',
      'Library',
      'LoginItems',
      `${NATIVE_LAUNCHER_NAME}.app`,
      'Contents',
      'MacOS',
      NATIVE_LAUNCHER_NAME,
    ),
  };
}

/** Whether `command` runs exactly the program `program`, with or without
 *  arguments. */
export function runsProgram(command: string, program: string): boolean {
  const line = command.trim();
  return (
    line.startsWith(program) &&
    (line.length === program.length || line[program.length] === ' ')
  );
}

/** The native launchers now running from `program`. */
export const launcherPids = (procs: readonly Proc[], program: string) =>
  procs.filter((p) => runsProgram(p.command, program)).map((p) => p.pid);

/** One process as `ps -axo pid=,ppid=,command=` lists it. */
export type Proc = { pid: number; ppid: number; command: string };

/** The processes `ps -axo pid=,ppid=,command=` lists. */
export function parsePs(text: string): Proc[] {
  const procs: Proc[] = [];
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*\S)\s*$/.exec(line);
    if (!match) continue;
    procs.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      command: match[3],
    });
  }
  return procs;
}

/** Whether `command` is the app itself started from `executable`: that
 *  program, and neither the core nor one of Chromium's helpers. */
export function isAppCommand(command: string, executable: string): boolean {
  const line = command.trim();
  if (!line.startsWith(executable)) return false;
  const rest = line.slice(executable.length);
  if (rest !== '' && !rest.startsWith(' ')) return false;
  const args = rest.split(/\s+/);
  return !args.includes('--core') && !args.some((a) => a.startsWith('--type='));
}

/** The app's own processes now running from `executable`. */
export const appPids = (procs: readonly Proc[], executable: string) =>
  procs.filter((p) => isAppCommand(p.command, executable)).map((p) => p.pid);

/** The renderer processes with a window, from the app's log: each page's
 *  latest process, while its window is open. */
export function windowsFromLog(
  lines: Iterable<string>,
): Map<number, WindowKind> {
  const byPage = new Map<number, { kind: WindowKind; pid: number }>();
  for (const line of lines) {
    const event = parseWindowLine(line);
    if (!event) continue;
    if (event.event === 'opened') {
      byPage.set(event.id, { kind: event.kind, pid: event.pid });
    } else if (byPage.get(event.id)?.pid === event.pid) {
      byPage.delete(event.id);
    }
  }
  const byPid = new Map<number, WindowKind>();
  for (const { kind, pid } of byPage.values()) byPid.set(pid, kind);
  return byPid;
}

/** The value of a `--name=value` argument, or null. */
const argument = (command: string, name: string): string | null => {
  const match = new RegExp(`(?:^|\\s)--${name}=(\\S+)`).exec(command);
  return match ? match[1] : null;
};

/**
 * What a helper process is, from its arguments: the GPU's, the network's,
 * another utility, or a page's. Under the core, a utility is the core's
 * worker; the file index is the only one started with a heap limit, which
 * shows in its arguments, and Activity Monitor's name for it is tried too.
 */
export function helperName(
  command: string,
  underCore: boolean,
  windows: ReadonlyMap<number, WindowKind>,
  pid: number,
): string {
  const type = argument(command, 'type');
  const owner = underCore ? 'core ' : '';
  if (type === 'gpu-process') return `${owner}gpu`;
  if (type === 'utility') {
    const sub = argument(command, 'utility-sub-type') ?? '';
    if (sub.startsWith('network.')) return `${owner}network`;
    if (underCore) {
      if (/--max-old-space-size=\d/.test(command)) return 'file index';
      if (/File Index/.test(command)) return 'file index';
      return 'core worker';
    }
    return 'utility';
  }
  if (type === 'renderer') {
    if (underCore) return 'core renderer';
    const kind = windows.get(pid);
    return kind ? `renderer: ${kind}` : 'renderer: no window';
  }
  return `${owner}${type ?? 'other'}`;
}

/** An Offlane process and the name it is reported under. */
export type Named = { pid: number; name: string };

/**
 * Every Offlane process from `executable` now running, named: the app
 * (main), its core, and everything each has started, however deep. Other
 * programs, another copy of Offlane included, are left out.
 */
export function nameProcesses(
  procs: readonly Proc[],
  executable: string,
  windows: ReadonlyMap<number, WindowKind>,
  /** The native launcher's program: its processes are Offlane's too, and
   *  are named "native launcher". */
  launcher?: string,
): Named[] {
  const children = new Map<number, Proc[]>();
  for (const proc of procs) {
    children.set(proc.ppid, [...(children.get(proc.ppid) ?? []), proc]);
  }
  const named: Named[] = [];
  const seen = new Set<number>();
  const walk = (root: Proc, name: string, underCore: boolean) => {
    if (seen.has(root.pid)) return;
    seen.add(root.pid);
    named.push({ pid: root.pid, name });
    const queue = [...(children.get(root.pid) ?? [])];
    while (queue.length > 0) {
      const proc = queue.shift()!;
      if (seen.has(proc.pid)) continue;
      seen.add(proc.pid);
      named.push({
        pid: proc.pid,
        name: helperName(proc.command, underCore, windows, proc.pid),
      });
      queue.push(...(children.get(proc.pid) ?? []));
    }
  };
  for (const proc of procs) {
    if (isCoreCommand(proc.command, executable)) walk(proc, 'core', true);
  }
  for (const proc of procs) {
    if (isAppCommand(proc.command, executable)) walk(proc, 'main', false);
  }
  if (launcher) {
    for (const proc of procs) {
      if (runsProgram(proc.command, launcher)) {
        walk(proc, NATIVE_PROCESS, false);
      }
    }
  }
  return named;
}

/** The name the native launcher's process is reported under. */
export const NATIVE_PROCESS = 'native launcher';

/** The launcher-kind file, as it was before the bench changed it. */
export type SavedFile =
  | { exists: false }
  | { exists: true; bytes: Buffer; mode: number };

/** Reads the file as it is now, to put back later. A link is refused: the
 *  app never reads the choice through one, and the bench writes nothing
 *  through one either. The file is opened once, without following a link
 *  and without waiting on a pipe, and what is checked is what was opened,
 *  so nothing put in its place in between can be read in its stead. */
export function saveFile(file: string): SavedFile {
  const refused = () =>
    new Error(`${file} isn’t a plain file, so the bench leaves it be.`);
  let fd;
  try {
    fd = openSync(
      file,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { exists: false };
    // O_NOFOLLOW answers ELOOP for a link (and EMLINK on some systems).
    if (code === 'ELOOP' || code === 'EMLINK') throw refused();
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw refused();
    return { exists: true, bytes: readFileSync(fd), mode: stat.mode & 0o777 };
  } finally {
    closeSync(fd);
  }
}

/** Puts the file back as it was: its bytes and mode, or gone. */
export function restoreFile(file: string, saved: SavedFile): void {
  if (!saved.exists) {
    rmSync(file, { force: true });
    return;
  }
  // Made anew, never written through whatever is there by then.
  rmSync(file, { force: true });
  writeFileSync(file, saved.bytes, { mode: saved.mode, flag: 'wx' });
  chmodSync(file, saved.mode);
}

/**
 * Runs `run` with the launcher-kind file saying `kind`, as the app writes
 * it (the one word, for this person alone), and puts the file back as it
 * was afterwards, whether `run` succeeded or failed.
 */
export async function withLauncherKind<T>(
  file: string,
  kind: 'classic' | 'native',
  run: () => Promise<T>,
): Promise<T> {
  const saved = saveFile(file);
  try {
    rmSync(file, { force: true });
    writeFileSync(file, kind, { mode: 0o600, flag: 'wx' });
    return await run();
  } finally {
    restoreFile(file, saved);
  }
}

/** What `footprint` said: each process's footprint in MB, and the total
 *  with pages they share counted once, where it gives one. */
export type Footprint = { byPid: Map<number, number>; shared: number | null };

const TO_MB: Readonly<Record<string, number>> = {
  B: 1 / (1024 * 1024),
  bytes: 1 / (1024 * 1024),
  KB: 1 / 1024,
  MB: 1,
  GB: 1024,
};

/**
 * Reads `footprint`'s text: a heading per process ("Name [pid]: 64-bit
 * Footprint: 92 MB …") and, for more than one, a total of them all.
 */
export function parseFootprint(text: string): Footprint {
  const byPid = new Map<number, number>();
  let shared: number | null = null;
  // Capital F and a word of its own, so a detail such as phys_footprint
  // isn't read as a total.
  const amount = /(?<!\w)Footprint:\s*([\d.]+)\s*(bytes|B|KB|MB|GB)\b/;
  for (const line of text.split('\n')) {
    const found = amount.exec(line);
    if (!found) continue;
    const mb = Number(found[1]) * TO_MB[found[2]];
    if (!Number.isFinite(mb)) continue;
    const pid = /\[(\d+)\]\s*:/.exec(line);
    if (pid) byPid.set(Number(pid[1]), mb);
    else shared = mb;
  }
  return { byPid, shared };
}

/** One measure: MB under each name (a name's processes added up), their
 *  sum, and footprint's own total where it gave one. */
export type Sample = {
  byName: Record<string, number>;
  total: number;
  shared: number | null;
};

/** The sample from the named processes and what footprint said of them.
 *  A process footprint didn't report (it ended in between) is left out. */
export function sampleOf(
  named: readonly Named[],
  footprint: Footprint,
): Sample {
  const byName: Record<string, number> = {};
  let total = 0;
  for (const { pid, name } of named) {
    const mb = footprint.byPid.get(pid);
    if (mb === undefined) continue;
    byName[name] = (byName[name] ?? 0) + mb;
    total += mb;
  }
  return { byName, total, shared: footprint.shared };
}

/** The middle of some numbers; null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** One line of the results, in the core soak's shape. */
export type Line = {
  what: string;
  value: number;
  budget: number | null;
  unit: 'MB';
  ok: boolean;
};

const tenth = (value: number) => Math.round(value * 10) / 10;

/** Names in a fixed order: main and the core first, then by name. */
const ORDER = ['main', 'core'];
const byOrder = (a: string, b: string) => {
  const ia = ORDER.indexOf(a);
  const ib = ORDER.indexOf(b);
  if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  return a.localeCompare(b);
};

/**
 * The results: at each moment, the median over the rounds of each name's
 * memory, of the total, and of footprint's own total. Only the resting
 * total is judged, against `budget`; with none, nothing fails. A name is
 * the median of the rounds it was seen in.
 */
export function results(
  samples: Readonly<Partial<Record<Moment, readonly Sample[]>>>,
  budget: number | null,
): Line[] {
  const lines: Line[] = [];
  for (const moment of MOMENTS) {
    const taken = samples[moment] ?? [];
    if (taken.length === 0) continue;
    const words = MOMENT_WORDS[moment];
    const names = [...new Set(taken.flatMap((s) => Object.keys(s.byName)))];
    for (const name of names.sort(byOrder)) {
      const value = median(
        taken.flatMap((s) => (name in s.byName ? [s.byName[name]] : [])),
      );
      if (value === null) continue;
      lines.push({
        what: `${words}: ${name}`,
        value: tenth(value),
        budget: null,
        unit: 'MB',
        ok: true,
      });
    }
    const total = median(taken.map((s) => s.total))!;
    const judged = moment === 'S1' ? budget : null;
    lines.push({
      what: `${words}: total`,
      value: tenth(total),
      budget: judged,
      unit: 'MB',
      ok: judged === null || total <= judged,
    });
    const shared = median(
      taken.flatMap((s) => (s.shared === null ? [] : [s.shared])),
    );
    if (shared !== null) {
      lines.push({
        what: `${words}: total, shared pages once`,
        value: tenth(shared),
        budget: null,
        unit: 'MB',
        ok: true,
      });
    }
  }
  return lines;
}

/** Whether every line is within its budget. */
export const allWithin = (lines: readonly Line[]): boolean =>
  lines.every((line) => line.ok);

/** Whether a file index process was seen in any measure. */
export const sawIndex = (
  samples: Readonly<Partial<Record<Moment, readonly Sample[]>>>,
): boolean =>
  Object.values(samples).some((taken) =>
    (taken ?? []).some((sample) => 'file index' in sample.byName),
  );

/** The table the bench prints at the end. */
export function report(lines: readonly Line[], index: boolean): string {
  const out = ['Footprint, median over the rounds:'];
  let moment = '';
  for (const line of lines) {
    const [words, name] = line.what.split(': ');
    if (words !== moment) {
      moment = words;
      out.push('', `  ${words}`);
    }
    const budget =
      line.budget === null
        ? ''
        : `  (budget ${line.budget} MB) ${line.ok ? 'OK' : 'OVER'}`;
    out.push(
      `    ${name.padEnd(28)} ${line.value.toFixed(1).padStart(8)} MB${budget}`,
    );
  }
  if (!index) {
    out.push(
      '',
      'No file index process was seen, so it is left out. The bench never creates one.',
    );
  }
  return out.join('\n');
}

/** The JSON the bench writes with --out. */
export const resultFile = (
  version: string,
  rounds: number,
  when: Date,
  lines: readonly Line[],
) => ({
  name: 'footprint',
  version,
  rounds,
  when: when.toISOString(),
  lines,
  ok: allWithin(lines),
});

/** One of Offlane's windows on screen, as macOS lists it. */
export type ScreenWindow = {
  pid: number;
  layer: number;
  width: number;
  height: number;
};

/** The windows a listing of them gives; anything else in it is left out. */
export function parseScreenWindows(text: string): ScreenWindow[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const windows: ScreenWindow[] = [];
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const { pid, layer, width, height } = entry as Record<string, unknown>;
    if ([pid, layer, width, height].every((n) => typeof n === 'number')) {
      windows.push({
        pid: pid as number,
        layer: layer as number,
        width: width as number,
        height: height as number,
      });
    }
  }
  return windows;
}

/** The main window's smallest size, which nothing else of the app has. */
const MAIN_MIN = { width: 940, height: 560 };

/**
 * What shows of the app `pid`: whether the main window is on screen (a
 * normal window at least its smallest size), and whether the launcher's
 * panel is (a window above the normal ones, the panel's width).
 */
export function screenState(
  windows: readonly ScreenWindow[],
  pid: number,
): { mainWindow: boolean; panel: boolean } {
  const own = windows.filter((w) => w.pid === pid);
  return {
    mainWindow: own.some(
      (w) =>
        w.layer === 0 &&
        w.width >= MAIN_MIN.width &&
        w.height >= MAIN_MIN.height,
    ),
    panel: own.some((w) => w.layer > 0 && Math.abs(w.width - PANEL_WIDTH) < 2),
  };
}

/** Whether each state shows what it should before it is measured. */
export function stateShows(
  moment: Moment,
  shows: { mainWindow: boolean; panel: boolean },
): boolean {
  if (moment === 'S3') return shows.mainWindow && !shows.panel;
  return !shows.mainWindow && !shows.panel;
}

/**
 * Whether Esc may be posted to the app `offlane`: only to a real process,
 * and only while its panel shows. It is posted to that process alone
 * (POST_ESC), so it never reaches the app the person has in front; the
 * panel takes keys without coming forward, and macOS won't say reliably
 * that it has them.
 */
export function mayPostEsc(at: { offlane: number; panel: boolean }): boolean {
  return at.panel && Number.isSafeInteger(at.offlane) && at.offlane > 0;
}

// The scripts macOS runs for the bench (osascript). Each takes Offlane's
// pid as its argument, and none takes text from anywhere else. The menu
// scripts name the process by its pid each time: kept in a variable, System
// Events looks it up again by name, and the core is called Offlane too.

/** Lists the on-screen windows of the pid given, as JSON. */
export const LIST_WINDOWS = `ObjC.import('CoreGraphics');
function run(argv) {
  const pid = Number(argv[0]);
  const list = ObjC.deepUnwrap(
    ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)),
  ) || [];
  return JSON.stringify(
    list
      .filter((w) => w.kCGWindowOwnerPID === pid)
      .map((w) => ({
        pid: w.kCGWindowOwnerPID,
        layer: w.kCGWindowLayer,
        width: w.kCGWindowBounds.Width,
        height: w.kCGWindowBounds.Height,
      })),
  );
}`;

/** Posts Esc, down and up, to the pid given and no other process. */
export const POST_ESC = `ObjC.import('CoreGraphics');
function run(argv) {
  const pid = Number(argv[0]);
  for (const down of [true, false]) {
    $.CGEventPostToPid(pid, $.CGEventCreateKeyboardEvent($(), 53, down));
  }
}`;

/** Presses Open Launcher in the app's menu bar icon's menu. */
export const OPEN_LAUNCHER = `on run argv
  set offlanePid to (item 1 of argv) as integer
  tell application "System Events"
    tell menu bar item 1 of menu bar 2 of (first process whose unix id is offlanePid)
      click
      click menu item "Open Launcher" of menu 1
    end tell
  end tell
end run`;

/** Presses the main window's red close button. The menu's own Close Windows
 *  is hidden, so a script can't press it. */
export const CLOSE_WINDOWS = `on run argv
  set offlanePid to (item 1 of argv) as integer
  tell application "System Events"
    click (first button of window 1 of (first process whose unix id is offlanePid) whose subrole is "AXCloseButton")
  end tell
end run`;

/**
 * What the bench must put back if it is stopped part-way (^C): each undo
 * is run once, newest first, and every one is tried whatever the others
 * do. Each must be synchronous, as the process ends right after.
 */
export class Undos {
  readonly #undos: (() => void)[] = [];

  /** Adds an undo; gives a way to drop it once it was done in turn. */
  add(undo: () => void): () => void {
    this.#undos.push(undo);
    return () => {
      const at = this.#undos.indexOf(undo);
      if (at !== -1) this.#undos.splice(at, 1);
    };
  }

  runAll(): void {
    for (const undo of this.#undos.splice(0).reverse()) {
      try {
        undo();
      } catch {
        // Each is tried, whatever the others do.
      }
    }
  }
}

/**
 * Runs `run` with a setting changed to `value`, and puts the setting back
 * as `read` found it afterwards, whether `run` succeeded or failed. A stop
 * part-way puts it back too, through `undos`.
 */
export async function withSetting<S, T>(
  setting: { read: () => S; write: (value: S) => void },
  value: S,
  undos: Undos,
  run: () => Promise<T>,
): Promise<T> {
  const was = setting.read();
  const done = undos.add(() => setting.write(was));
  try {
    setting.write(value);
    return await run();
  } finally {
    setting.write(was);
    done();
  }
}

/** The menu bar gauges the bench turns on: those every Mac can show. */
export const BENCH_GAUGES = ['cpu', 'memory', 'network'] as const;

/**
 * The launcher's stored settings (launcher.json, as the core keeps them
 * for Settings › Launcher) with the menu bar gauges on, and all else as it
 * was. The file's layout is version 1; one that is missing gives a file
 * with this setting alone, and one of another layout, or that can't be
 * read, is refused rather than overwritten.
 */
export function gaugesOnText(text: string | null): string {
  let data: Record<string, unknown> = { v: 1 };
  if (text !== null) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error('launcher.json can’t be read, so it was left alone.');
    }
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      (value as { v?: unknown }).v !== 1
    ) {
      throw new Error(
        'launcher.json isn’t of the layout the bench knows, so it was left alone.',
      );
    }
    data = value as Record<string, unknown>;
  }
  const settings = data.settings;
  return `${JSON.stringify({
    ...data,
    settings: {
      ...(typeof settings === 'object' &&
      settings !== null &&
      !Array.isArray(settings)
        ? settings
        : {}),
      menuBarGauges: [...BENCH_GAUGES],
    },
  })}\n`;
}

/**
 * Runs `run` with the menu bar gauges on in `file` (launcher.json), and
 * puts the file back as it was afterwards, whether `run` succeeded or
 * failed. The core reads the file as it starts and keeps it in memory, so
 * the caller stops the core before; `stopped` is awaited before the file is
 * put back, so the core can't write its own copy over it, and a stop
 * part-way calls `stoppedNow` before putting it back.
 */
export async function withGaugesOn<T>(
  file: string,
  undos: Undos,
  core: { stopped: () => Promise<void>; stoppedNow: () => void },
  run: () => Promise<T>,
): Promise<T> {
  const saved = saveFile(file);
  const done = undos.add(() => {
    core.stoppedNow();
    restoreFile(file, saved);
  });
  try {
    const text = gaugesOnText(
      saved.exists ? saved.bytes.toString('utf8') : null,
    );
    rmSync(file, { force: true });
    writeFileSync(file, text, {
      mode: saved.exists ? saved.mode : 0o600,
      flag: 'wx',
    });
    return await run();
  } finally {
    try {
      await core.stopped();
    } finally {
      restoreFile(file, saved);
      done();
    }
  }
}

/** Why a wait was cut short: the bench's time for a launcher ran out. */
export class OutOfTime extends Error {}

/**
 * The time the bench has left for one launcher. Every wait goes through
 * it, so none outlasts it: a wait that would end past the deadline fails at
 * once with why, and the measures still to come are written as not taken,
 * so the table is always written within the job's limit.
 */
export class Deadline {
  readonly #end: number;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #what: string;

  constructor(deps: {
    end: number;
    what: string;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  }) {
    this.#end = deps.end;
    this.#what = deps.what;
    this.#now = deps.now ?? Date.now;
    this.#sleep =
      deps.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  }

  /** The ms left, never below 0. */
  left(): number {
    return Math.max(0, this.#end - this.#now());
  }

  /** Fails if the time is up. */
  check(): void {
    if (this.left() <= 0) {
      throw new OutOfTime(`${this.#what} ran out of time`);
    }
  }

  /** Waits `ms`, or fails at once if that would pass the deadline. */
  async wait(ms: number): Promise<void> {
    if (ms > this.left()) {
      throw new OutOfTime(`${this.#what} ran out of time`);
    }
    await this.#sleep(ms);
  }

  /** The longest a program may run now: `most`, or what is left if less,
   *  and at least a second so a program can still answer. */
  limit(most: number): number {
    return Math.max(1000, Math.min(most, this.left()));
  }
}

/** How a launcher's panel may be shown here. The only way is its real
 *  hotkey posted to the session, which reaches every app, so it is done
 *  only on GitHub's Macs, where nobody else is; on a person's Mac the
 *  bench never posts input system-wide. */
export function showWayOf(
  env: Readonly<Record<string, string | undefined>>,
): { way: 'session' } | { notTaken: string } {
  return env.GITHUB_ACTIONS === 'true'
    ? { way: 'session' }
    : {
        notTaken:
          'needs GitHub’s Mac (the hotkey is posted system-wide only there)',
      };
}

/** What the launchers' bench does about a copy of Offlane already running. */
export type Running = {
  /** The app's and the native launcher's pids now (never the core's). */
  pids: () => Promise<number[]>;
  /** Asks each to quit, as a person's quit does. */
  quit: () => Promise<void>;
  /** Makes them quit. */
  kill: (pids: readonly number[]) => void;
  wait: (ms: number) => Promise<void>;
  now: () => number;
};

/** How long a running Offlane has to quit when asked, and then to go once
 *  made to. */
export const QUIT_WAIT = { asked: 30_000, made: 5_000 } as const;

/**
 * Makes sure no copy of the app nor of the native launcher runs before the
 * bench starts its own. On GitHub's Mac, where the install may leave
 * Offlane open and nobody uses it, the bench quits it: asked first, and
 * made to after 30 s. On a person's Mac it is theirs, so the bench refuses
 * and says how to quit it. The core is left running either way, as a quit
 * leaves it. Gives null once none runs, else why the bench can't go on.
 */
export async function quitRunning(
  env: Readonly<Record<string, string | undefined>>,
  running: Running,
): Promise<string | null> {
  if ((await running.pids()).length === 0) return null;
  if (env.GITHUB_ACTIONS !== 'true') {
    return 'Offlane is running. Quit it first (⌘⌥Q).';
  }
  console.log('Offlane is running (left by the install); quitting it.');
  // A quit that fails to be asked is made to happen below all the same.
  await running.quit().catch(() => {});
  const goneBy = async (ms: number) => {
    const end = running.now() + ms;
    for (;;) {
      const left = await running.pids();
      if (left.length === 0) return [];
      if (running.now() >= end) return left;
      await running.wait(250);
    }
  };
  const left = await goneBy(QUIT_WAIT.asked);
  if (left.length === 0) return null;
  running.kill(left);
  return (await goneBy(QUIT_WAIT.made)).length === 0
    ? null
    : 'Offlane kept running after it was quit and then killed.';
}
