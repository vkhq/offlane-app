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
};

export const DEFAULTS = {
  app: '/Applications/Offlane.app',
  rounds: 3,
};

export const USAGE = `Measures the memory each Offlane process holds, in four states.

  npm run footprint -- [--app /Applications/Offlane.app] [--rounds 3]
                       [--budget <MB>] [--out <file.json>] [--sudo]

Quit Offlane first (⌘⌥Q); its core may keep running. The bench starts the
app, then opens and closes its windows and launcher through the menu bar,
an offlane:// link and Esc, as a person would. The terminal needs
Accessibility (System Settings › Privacy & Security). A round takes about
five minutes; leave the Mac alone while it runs.

--budget  the most the resting state's total may be, in MB
--out     also writes the results as JSON to this file
--sudo    runs footprint through sudo -n (run sudo -v first), where macOS
          won't show a signed app's memory otherwise`;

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
  };
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i];
    if (name === '--help' || name === '-h') return { error: USAGE };
    if (name === '--sudo') {
      options.sudo = true;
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
      default:
        return { error: `${name} isn't known.\n\n${USAGE}` };
    }
  }
  return options;
}

/** The app bundle's folder and the program in it that is the app. */
export function appPaths(app: string): { bundle: string; executable: string } {
  const executable = executableOf(app);
  return {
    executable,
    bundle: path.resolve(executable, '..', '..', '..'),
  };
}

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
  return named;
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
 * Whether Esc may be posted to the app `offlane`: only while its panel
 * shows and Offlane has the keys, as the app in front or the one macOS
 * says is focused (the panel takes the keys without bringing the app
 * forward). Anywhere else, the key could reach what the person is doing.
 */
export function mayPostEsc(at: {
  offlane: number;
  front: number | null;
  focused: number | null;
  panel: boolean;
}): boolean {
  if (!at.panel || at.offlane <= 0) return false;
  return at.front === at.offlane || at.focused === at.offlane;
}

/** Who has the keys, as the check for it says, or null if it said
 *  something else. */
export function parseKeys(
  text: string,
): { front: number | null; focused: number | null } | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { front, focused } = value as Record<string, unknown>;
  const pid = (n: unknown) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null;
  return { front: pid(front), focused: pid(focused) };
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

/** Says which app is in front, and which one macOS says is focused. */
export const WHO_HAS_KEYS = `ObjC.import('AppKit');
ObjC.import('ApplicationServices');
function run() {
  const app = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  const front = app.isNil() ? null : app.processIdentifier;
  let focused = null;
  const element = Ref();
  const system = $.AXUIElementCreateSystemWide();
  if ($.AXUIElementCopyAttributeValue(system, $('AXFocusedApplication'), element) === 0) {
    const pid = Ref();
    if ($.AXUIElementGetPid(element[0], pid) === 0) focused = pid[0];
  }
  return JSON.stringify({ front, focused });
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
