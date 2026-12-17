// SPDX-License-Identifier: GPL-3.0-or-later
// Measures the two launchers, Classic (drawn by the app) and Native (the
// Offlane Launcher app inside it), the same way in one run, so they can be
// compared fairly: memory, CPU at rest and while typing, and the times the
// trace gives (OFFLANE_TRACE=launcher). Each launcher is chosen in turn
// through the launcher-kind file in Offlane's data folder, as Settings ›
// Launcher keeps the choice, and the file is put back as it was afterwards,
// whatever happens. So are the native launcher's trace default and, after
// a stretch with them on, the menu bar gauges in launcher.json.
//
// For each launcher it starts the installed app three times. First with
// the trace off: memory at rest, after one show and after 50 queries, and
// CPU at rest. Then, the trace still off, with the menu bar gauges on, for
// CPU at rest again; the core is stopped around that stretch, as it reads
// the gauges only as it starts. Then with the trace on: the start, the
// show, the keys, the views and a scroll, each read from the lines both
// launchers write. Both launchers are shown the same way, by their hotkey
// posted to the launcher's process by its pid, and every key is posted to
// that process alone, never to the app in front nor system-wide. No menu
// is clicked and no other app is scripted.
//
// It is for a Mac in CI (see .github/workflows/memory.yml): it changes
// which launcher is chosen while it runs, and leaves the Mac alone only
// once it has put it back. latency.ts and cpu.ts decide what is measured.
import {
  type ChildProcess,
  execFile,
  execFileSync,
  spawn,
} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  closeSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import { BACKGROUND_ARG } from '../../src/main/loginItem';
import { WINDOW_LOG_PREFIX } from '../../src/main/windowLog';
import { parseTopIdlew, parsePsTimes, useBetween } from './cpu';
import {
  BURST_GAPS,
  BURST_WORDS,
  coreLogEntries,
  FIRST_LETTERS,
  firstReady,
  isTaken,
  type Kind,
  type KindResult,
  launchersFile,
  LONG_QUERY,
  markdownTable,
  medianOr,
  NATIVE_SUBSYSTEM,
  nativeTraceLines,
  notTaken,
  parseUnifiedLog,
  perKey,
  queryMedian,
  scrollDrops,
  SECOND_LETTER,
  showMedian,
  type Stretch,
  tableRows,
  type Taken,
  traceLinesOf,
  type TraceLine,
  untaken,
  viewMedian,
  within,
} from './latency';
import {
  appPaths,
  appPids,
  kindsOf,
  launcherPids,
  LIST_WINDOWS,
  NATIVE_PROCESS,
  nameProcesses,
  type Options,
  parseFootprint,
  parsePs,
  parseScreenWindows,
  restoreFile,
  sampleOf,
  saveFile,
  screenState,
  withLauncherKind,
  windowsFromLog,
  Undos,
  withGaugesOn,
  withSetting,
} from './measure';
import { isCoreCommand } from '../start-time/measure';
import {
  hotkeyInSettings,
  hotkeyKey,
  hotkeyWords,
  isKeyList,
  keysOf,
  KEY,
  POST_KEYS,
  SCROLL,
  type Key,
} from './keys';

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Runs a program and gives what it printed; fails with what it said. */
function run(
  file: string,
  args: readonly string[],
  timeout = 120_000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout },
      (error, stdout, stderr) => {
        if (error) {
          const said = stderr.trim().split('\n').slice(-2).join(' ');
          reject(new Error(`${file} failed${said ? `: ${said}` : ''}`));
        } else {
          resolve(stdout);
        }
      },
    );
  });
}

/** Offlane's data folder and the files the bench reads or changes in it. */
const DATA = path.join(homedir(), 'Library', 'Application Support', 'Offlane');
const KIND_FILE = path.join(DATA, 'launcher-kind');
const CORE_LOG = path.join(homedir(), 'Library', 'Logs', 'Offlane', 'core.log');
/** The launcher's stored settings, which the core keeps for Settings ›
 *  Launcher: its hotkey, and the menu bar gauges. */
const LAUNCHER_SETTINGS = path.join(DATA, 'launcher.json');

/** A file's text, read once without following a link; null for none. */
function readText(file: string): string | null {
  const saved = saveFile(file);
  return saved.exists ? saved.bytes.toString('utf8') : null;
}

/** The native launcher's own default that turns its trace on. The native
 *  launcher reads it itself as it starts, beside OFFLANE_TRACE in its own
 *  environment: the app opens it with `open`, which passes no environment
 *  on, so the default is how the bench turns the trace on. */
const NATIVE_DOMAIN = 'app.offlane.launcher';
const NATIVE_TRACE_KEY = 'OfflaneTrace';

/** How long each wait is, in milliseconds. */
const WAIT = {
  start: 60_000,
  settle: 60_000,
  rest: 60_000,
  show: 5_000,
  reach: 10_000,
  /** After a query is typed, for its rows to be drawn. */
  rows: 700,
  /** Between runs, so each starts from a still launcher. */
  pause: 1_000,
} as const;

/** The queries typed for memory after 50 queries, and the 20 timed for CPU. */
const QUERIES = [
  'safari',
  'weather tokyo',
  '6ft to cm',
  'calculator',
  'compress video',
  'notes',
  'f report',
  '2 plus 2',
  'system settings',
  'convert video to gif',
];

/** What is put back when the bench is stopped part-way (^C). */
const undos = new Undos();

/** Puts back what the bench changed, and stops what it started, at once;
 *  for a stop part-way. */
export function stopNow(): void {
  undos.runAll();
}

/**
 * Stops Offlane's processes at once, without waiting: the app's own, the
 * native launcher's, and with `core` the core's too. Each is asked to quit
 * (the core is made to, so it can't write its settings again on the way
 * out). For a stop part-way, where nothing can be awaited.
 */
function stopSync(executable: string, launcher: string, core: boolean): void {
  const procs = parsePs(
    execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' }),
  );
  const signals: [number, NodeJS.Signals][] = [
    ...appPids(procs, executable).map(
      (pid) => [pid, 'SIGTERM'] as [number, NodeJS.Signals],
    ),
    ...launcherPids(procs, launcher).map(
      (pid) => [pid, 'SIGTERM'] as [number, NodeJS.Signals],
    ),
    ...(core ? corePids(procs, executable) : []).map(
      (pid) => [pid, 'SIGKILL'] as [number, NodeJS.Signals],
    ),
  ];
  for (const [pid, signal] of signals) {
    try {
      process.kill(pid, signal);
    } catch {
      // Gone meanwhile.
    }
  }
}

/** The core's processes now running from `executable`. */
const corePids = (procs: ReturnType<typeof parsePs>, executable: string) =>
  procs.filter((p) => isCoreCommand(p.command, executable)).map((p) => p.pid);

/** The native launcher's trace setting, as it was: null for none. */
function readNativeTrace(): string | null {
  try {
    return execFileSync('defaults', ['read', NATIVE_DOMAIN, NATIVE_TRACE_KEY], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function setNativeTrace(value: string | null): void {
  if (value === null) {
    try {
      execFileSync('defaults', ['delete', NATIVE_DOMAIN, NATIVE_TRACE_KEY], {
        stdio: 'ignore',
      });
    } catch {
      // There was none.
    }
  } else {
    execFileSync(
      'defaults',
      ['write', NATIVE_DOMAIN, NATIVE_TRACE_KEY, '-string', value],
      {
        stdio: 'ignore',
      },
    );
  }
}

/** The size of a file now; 0 while there is none. */
const sizeOf = (file: string) => {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
};

/** What a file gained since it was `from` bytes long; all of it if it was
 *  started afresh. At most 16 MB is read. */
function tail(file: string, from: number): string {
  const size = sizeOf(file);
  const start = size < from ? 0 : from;
  const length = Math.min(size - start, 16 * 1024 * 1024);
  if (length <= 0) return '';
  const buffer = Buffer.alloc(length);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buffer, 0, length, start);
  } finally {
    closeSync(fd);
  }
  return buffer.toString('utf8');
}

/** The app as started for one stretch: its process, and every line it
 *  wrote with the time it came. */
type Started = {
  child: ChildProcess;
  pid: number;
  at: number;
  lines: { time: number; text: string }[];
};

/** One launcher's run: the app's paths, and how its panel is shown. */
class Bench {
  readonly kind: Kind;
  readonly executable: string;
  readonly launcher: string;
  readonly options: Options;
  app: Started | null = null;
  /** The launcher's hotkey, as launcher.json keeps it. */
  readonly hotkey: string;

  constructor(
    kind: Kind,
    paths: { executable: string; launcher: string },
    options: Options,
  ) {
    this.kind = kind;
    this.executable = paths.executable;
    this.launcher = paths.launcher;
    this.options = options;
    this.hotkey = hotkeyInSettings(readText(LAUNCHER_SETTINGS));
  }

  async procs() {
    return parsePs(await run('ps', ['-axo', 'pid=,ppid=,command=']));
  }

  /** The launcher's process: the app's for Classic, its own for native. */
  async launcherPid(): Promise<number> {
    if (this.kind === 'classic') return this.appPid();
    const pids = launcherPids(await this.procs(), this.launcher);
    if (pids.length !== 1) {
      throw new Error(
        pids.length === 0
          ? 'The native launcher isn’t running.'
          : 'More than one native launcher runs.',
      );
    }
    return pids[0];
  }

  appPid(): number {
    if (!this.app) throw new Error('Offlane isn’t running.');
    return this.app.pid;
  }

  /** Every Offlane process now, named, the native launcher's included. */
  async named() {
    const windows = windowsFromLog(
      (this.app?.lines ?? [])
        .filter(({ text }) => text.includes(WINDOW_LOG_PREFIX))
        .map(({ text }) => text),
    );
    return nameProcesses(
      await this.procs(),
      this.executable,
      windows,
      this.launcher,
    );
  }

  /** The name the launcher's own process is reported under. */
  get launcherName(): string {
    return this.kind === 'classic' ? 'renderer: launcher' : NATIVE_PROCESS;
  }

  /** Whether the launcher's panel shows now. */
  async panelShows(): Promise<boolean> {
    const pid = await this.launcherPid();
    const text = await run('osascript', [
      '-l',
      'JavaScript',
      '-e',
      LIST_WINDOWS,
      String(pid),
    ]);
    return screenState(parseScreenWindows(text), pid).panel;
  }

  async until(
    shows: boolean,
    what: string,
    ms: number = WAIT.reach,
  ): Promise<boolean> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if ((await this.panelShows()) === shows) return true;
      await sleep(100);
    }
    if (what) throw new Error(`${what} didn’t happen within ${ms / 1000} s.`);
    return false;
  }

  /** Posts keys to the launcher's process alone, `gap` ms apart. */
  async keys(keys: readonly Key[], gap = 0): Promise<void> {
    if (!isKeyList(keys) || !(gap >= 0 && gap <= 1000)) {
      throw new Error('Those aren’t keys the bench posts.');
    }
    const pid = await this.launcherPid();
    await run('osascript', [
      '-l',
      'JavaScript',
      '-e',
      POST_KEYS,
      String(pid),
      String(gap),
      JSON.stringify(keys),
    ]);
  }

  /** Types `text` into the launcher, `gap` ms a key. */
  type = (text: string, gap = 80) => this.keys(keysOf(text), gap);

  /** Clears what is typed: ⌘A, then Delete. */
  clear = () => this.keys([KEY.selectAll, KEY.backspace], 20);

  /**
   * Shows the panel the same way for both launchers: the hotkey, as
   * launcher.json keeps it, posted to the launcher's own process by its pid
   * (CGEventPostToPid). No menu is clicked and no other app is scripted.
   */
  async show(): Promise<void> {
    if (await this.panelShows()) throw new Error('The launcher shows already.');
    const key = hotkeyKey(this.hotkey);
    if (!key) {
      throw new Error(`the hotkey ${this.hotkey} isn’t one the bench can post`);
    }
    await this.keys([key]);
    if (await this.until(true, '', WAIT.reach)) return;
    throw new Error(
      `the panel didn’t show for ${hotkeyWords(key)} posted to its process`,
    );
  }

  /** Hides the panel with Esc, posted to the launcher alone, and waits. */
  async hide(): Promise<void> {
    if (!(await this.panelShows())) return;
    await this.keys([KEY.escape]);
    if (await this.until(false, '', 2000)) return;
    // Esc first clears what is typed or closes a view; then it hides.
    await this.keys([KEY.escape, KEY.escape], 100);
    await this.until(false, 'Hiding the launcher');
  }

  /** Every Offlane process's memory, now, in MB: the launcher's and all. */
  async memory(): Promise<{ launcher: Taken; all: Taken }> {
    if (await this.panelShows()) throw new Error('The launcher still shows.');
    const named = await this.named();
    const args = named.flatMap(({ pid }) => ['-p', String(pid)]);
    const text = this.options.sudo
      ? await run('sudo', ['-n', 'footprint', ...args])
      : await run('footprint', args);
    const sample = sampleOf(named, parseFootprint(text));
    const launcher = sample.byName[this.launcherName];
    return {
      launcher:
        launcher ??
        notTaken(`footprint said nothing of the ${this.launcherName} process`),
      all: sample.total > 0 ? sample.total : notTaken('footprint said nothing'),
    };
  }

  /** Each Offlane process's CPU time and idle wakeups now. */
  async cpuReading() {
    const named = await this.named();
    const pids = named.map(({ pid }) => pid).join(',');
    const [ps, top] = await Promise.all([
      run('ps', ['-o', 'pid=,time=', '-p', pids]),
      run('top', ['-l', '1', '-c', 'e', '-stats', 'pid,idlew']).catch(() => ''),
    ]);
    return {
      named,
      times: parsePsTimes(ps),
      wakeups: parseTopIdlew(top),
      at: Date.now(),
    };
  }

  /** Starts the app, with the trace on or off, and waits for its launcher
   *  to be there. Gives when it was started. */
  async start(trace: boolean): Promise<number> {
    const env = { ...process.env };
    delete env.OFFLANE_TRACE;
    if (trace) env.OFFLANE_TRACE = 'launcher';
    const at = Date.now();
    // Started as the core starts it at login, so that each launcher runs
    // as it does day to day: with the native one chosen, the app opens it
    // and quits.
    const child = spawn(this.executable, [BACKGROUND_ARG], {
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    child.on('error', () => {});
    if (child.pid === undefined) throw new Error('Offlane didn’t start.');
    const started: Started = { child, pid: child.pid, at, lines: [] };
    this.app = started;
    let partial = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (text: string) => {
      const lines = (partial + text).split('\n');
      partial = lines.pop() ?? '';
      if (partial.length > 64 * 1024) partial = '';
      const time = Date.now();
      for (const line of lines) {
        // Only the lines the bench reads are kept.
        if (
          line.includes(WINDOW_LOG_PREFIX) ||
          line.includes('launcher-trace ')
        ) {
          started.lines.push({ time, text: line });
        }
      }
    });
    const end = Date.now() + WAIT.start;
    for (;;) {
      if (Date.now() > end) {
        throw new Error(
          `The ${this.kind} launcher wasn’t there within a minute.`,
        );
      }
      if (this.kind === 'classic') {
        if (child.exitCode !== null) {
          throw new Error('Offlane quit as it started.');
        }
        const lines = started.lines.map((line) => line.text);
        if ([...windowsFromLog(lines).values()].includes('launcher')) break;
      } else if (launcherPids(await this.procs(), this.launcher).length > 0) {
        // The app may have gone already: it isn't needed beside it.
        break;
      }
      await sleep(250);
    }
    return at;
  }

  /** When Classic's launcher page first had a window, from the app's log. */
  classicReady(): number | null {
    const first = this.app?.lines.find(({ text }) => {
      const windows = windowsFromLog([text]);
      return [...windows.values()].includes('launcher');
    });
    return first?.time ?? null;
  }

  /** Quits the app it started and the native launcher, and waits for both
   *  to be gone. The core stays, as it does when a person quits. */
  async stop(): Promise<void> {
    const app = this.app;
    this.app = null;
    if (app && app.child.exitCode === null && app.child.signalCode === null) {
      const ended = new Promise<void>((done) =>
        app.child.once('exit', () => done()),
      );
      app.child.kill('SIGTERM');
      if (
        !(await Promise.race([
          ended.then(() => true),
          sleep(20_000).then(() => false),
        ]))
      ) {
        app.child.kill('SIGKILL');
      }
    }
    // Any other copy the core opened meanwhile, and the native launcher.
    for (let tries = 0; tries < 20; tries += 1) {
      const procs = await this.procs();
      const left = [
        ...appPids(procs, this.executable),
        ...launcherPids(procs, this.launcher),
      ];
      if (left.length === 0) return;
      for (const pid of left) {
        try {
          process.kill(pid, tries < 10 ? 'SIGTERM' : 'SIGKILL');
        } catch {
          // Gone meanwhile.
        }
      }
      await sleep(500);
    }
    throw new Error('Offlane’s processes couldn’t be stopped.');
  }

  /** Stops the core too, after the app and the native launcher, and waits
   *  until none has run for 3 s: the next start of the app starts a new
   *  one, which reads the launcher's settings afresh. */
  async stopAll(): Promise<void> {
    await this.stop();
    let still = 0;
    for (let tries = 0; tries < 120; tries += 1) {
      const left = corePids(await this.procs(), this.executable);
      if (left.length === 0) {
        still += 1;
        if (still >= 6) return;
      } else {
        still = 0;
        for (const pid of left) {
          try {
            process.kill(pid, tries < 60 ? 'SIGTERM' : 'SIGKILL');
          } catch {
            // Gone meanwhile.
          }
        }
      }
      await sleep(500);
    }
    throw new Error('The core couldn’t be stopped.');
  }
}

/** Runs `step`, and keeps why it failed in place of what it would have
 *  given; the bench goes on with the next measure. */
async function attempt<T>(
  step: () => Promise<T>,
  failed: (why: string) => T,
): Promise<T> {
  try {
    return await step();
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    console.log(`    not taken: ${why}`);
    return failed(why);
  }
}

/** Every Offlane process's CPU use and idle wakeups over a minute's rest. */
async function restUse(bench: Bench) {
  const start = await bench.cpuReading();
  await sleep(WAIT.rest);
  const end = await bench.cpuReading();
  return useBetween(
    start.named,
    { start: start.times, end: end.times },
    { start: start.wakeups, end: end.wakeups },
    (end.at - start.at) / 1000,
  );
}

/** The first stretch, trace off: memory, and CPU at rest with the menu bar
 *  gauges off (as installed), then on. */
async function quietStretch(bench: Bench, result: KindResult): Promise<void> {
  await bench.start(false);
  console.log('  Started with the trace off; settling a minute.');
  await sleep(WAIT.settle);
  result.memory.S1 = await bench.memory();

  const use = await restUse(bench);
  const own = use.byName[bench.launcherName];
  const noTop = 'top gave no idle wakeups';
  result.rest = {
    launcherCpu: own
      ? own.percent
      : notTaken(`no CPU time read for the ${bench.launcherName}`),
    launcherWakeups: own?.wakeups ?? notTaken(noTop),
    allCpu: use.total.percent,
    allWakeups: use.total.wakeups ?? notTaken(noTop),
    gaugesOn: notTaken('the run stopped before it'),
  };

  await attempt(
    async () => {
      await bench.show();
      await sleep(WAIT.show);
      await bench.hide();
      await sleep(WAIT.show);
      result.memory['S2+5'] = await bench.memory();
      await sleep(WAIT.settle - WAIT.show);
      result.memory['S2+60'] = await bench.memory();
    },
    (why) => {
      result.memory['S2+5'] = { launcher: notTaken(why), all: notTaken(why) };
      result.memory['S2+60'] = { launcher: notTaken(why), all: notTaken(why) };
    },
  );

  await attempt(
    async () => {
      await bench.show();
      for (let at = 0; at < 50; at += 1) {
        await bench.type(QUERIES[at % QUERIES.length]);
        await sleep(WAIT.rows / 2);
        await bench.clear();
      }
      await bench.hide();
      await sleep(WAIT.show);
      result.memory.Q50 = await bench.memory();
    },
    (why) => {
      result.memory.Q50 = { launcher: notTaken(why), all: notTaken(why) };
    },
  );

  // Gauges on, set as Settings › Launcher keeps them, for a core started
  // afresh to read; put back as they were, with that core stopped first.
  result.rest.gaugesOn = await attempt(
    async () => {
      await bench.stopAll();
      return withGaugesOn(
        LAUNCHER_SETTINGS,
        undos,
        {
          stopped: () => bench.stopAll(),
          stoppedNow: () => stopSync(bench.executable, bench.launcher, true),
        },
        async () => {
          await bench.start(false);
          console.log('  Gauges on; settling a minute.');
          await sleep(WAIT.settle);
          const on = (await restUse(bench)).byName[bench.launcherName];
          if (!on) {
            throw new Error(`no CPU time read for the ${bench.launcherName}`);
          }
          return on.percent;
        },
      );
    },
    (why) => notTaken(why),
  );
  await bench.stop();
}

/** The second stretch, trace on: the start, shows, keys, views, a scroll
 *  and CPU while typing. Gives the stretches of each measure, by name. */
async function tracedStretch(
  bench: Bench,
  result: KindResult,
): Promise<{ marks: Map<string, Stretch>; started: number; coreFrom: number }> {
  const marks = new Map<string, Stretch>();
  const mark = async (name: string, step: () => Promise<void>) => {
    const from = Date.now();
    try {
      await step();
    } finally {
      marks.set(name, { from, to: Date.now() });
    }
  };
  const coreFrom = sizeOf(CORE_LOG);
  const started = await bench.start(true);
  console.log('  Started with the trace on.');
  await sleep(WAIT.show);

  await attempt(
    () =>
      mark('show', async () => {
        for (let at = 0; at < 11; at += 1) {
          await bench.show();
          await sleep(WAIT.pause);
          await bench.hide();
          await sleep(WAIT.pause);
        }
      }),
    () => {},
  );

  await attempt(
    async () => {
      await bench.show();
      for (const letter of FIRST_LETTERS) {
        await mark(`letter ${letter}`, async () => {
          for (let at = 0; at < 10; at += 1) {
            await bench.clear();
            await sleep(WAIT.pause);
            await bench.type(letter);
            await sleep(WAIT.rows);
            await bench.type(SECOND_LETTER[letter]);
            await sleep(WAIT.rows);
          }
        });
      }
      for (const word of BURST_WORDS) {
        for (const gap of BURST_GAPS) {
          await mark(`burst ${word} ${gap}`, async () => {
            for (let at = 0; at < 10; at += 1) {
              await bench.clear();
              await sleep(WAIT.pause);
              await bench.type(word, gap);
              await sleep(WAIT.pause);
            }
          });
        }
      }
      await mark('long', async () => {
        for (let at = 0; at < 5; at += 1) {
          await bench.clear();
          await sleep(WAIT.pause);
          await bench.type(LONG_QUERY, 80);
          await sleep(WAIT.pause);
        }
      });
      await bench.clear();
    },
    () => {},
  );

  result.typingCpu = await attempt(
    async () => {
      await sleep(WAIT.pause);
      const start = await bench.cpuReading();
      for (let at = 0; at < 20; at += 1) {
        await bench.type(QUERIES[at % QUERIES.length]);
        await sleep(WAIT.rows);
        await bench.clear();
      }
      const end = await bench.cpuReading();
      return useBetween(
        start.named,
        { start: start.times, end: end.times },
        null,
        (end.at - start.at) / 1000,
      ).total.seconds;
    },
    (why) => notTaken(why),
  );

  await attempt(
    () =>
      mark('views', async () => {
        for (let at = 0; at < 5; at += 1) {
          // The actions of the first row, and back.
          await bench.clear();
          await bench.type('safari');
          await sleep(WAIT.pause);
          await bench.keys([KEY.actions]);
          await sleep(WAIT.pause);
          await bench.keys([KEY.escape]);
          await sleep(WAIT.pause);
          // Clipboard History, by its own scope, and back.
          await bench.clear();
          await bench.type('c ');
          await sleep(WAIT.pause);
          await bench.clear();
          await sleep(WAIT.pause);
          // A grid: the emoji, opened from the first row.
          await bench.type('emoji');
          await sleep(WAIT.pause);
          await bench.keys([KEY.enter]);
          await sleep(WAIT.pause);
          if (!(await bench.panelShows())) {
            await bench.show();
            continue;
          }
          await bench.keys([KEY.escape]);
          await sleep(WAIT.pause);
        }
      }),
    () => {},
  );

  await attempt(
    () =>
      mark('scroll', async () => {
        if (!(await bench.panelShows())) await bench.show();
        await bench.clear();
        await bench.type('f ');
        await sleep(2 * WAIT.pause);
        const pid = await bench.launcherPid();
        for (let at = 0; at < 3; at += 1) {
          await run('osascript', [
            '-l',
            'JavaScript',
            '-e',
            SCROLL,
            String(pid),
            '120',
            '-40',
          ]);
          await sleep(WAIT.pause);
        }
        await bench.clear();
      }),
    () => {},
  );
  await attempt(
    () => bench.hide(),
    () => {},
  );
  await sleep(WAIT.pause);
  return { marks, started, coreFrom };
}

/** One launcher, both stretches; what couldn't be taken says why. */
async function measureKind(
  kind: Kind,
  paths: { executable: string; launcher: string },
  options: Options,
): Promise<KindResult> {
  const result = untaken('the run stopped before it');
  const bench = new Bench(kind, paths, options);
  // Stopped part-way, the app and the native launcher are stopped at once,
  // as Bench.stop does; the core stays, as when a person quits.
  const dropStop = undos.add(() =>
    stopSync(paths.executable, paths.launcher, false),
  );
  console.log(`The ${kind} launcher:`);

  const key = hotkeyKey(bench.hotkey);
  result.shownBy = key
    ? `${hotkeyWords(key)} posted to the ${kind === 'classic' ? 'app' : 'native launcher'}’s process by pid`
    : `not shown: the hotkey ${bench.hotkey} isn’t one the bench can post`;
  const traced: { stretch: Awaited<ReturnType<typeof tracedStretch>> | null } =
    { stretch: null };
  // The native launcher's lines are read from the unified log as they come.
  const log = spawn(
    'log',
    [
      'stream',
      '--style',
      'ndjson',
      '--level',
      'debug',
      '--predicate',
      `subsystem == "${NATIVE_SUBSYSTEM}"`,
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
  log.on('error', () => {});
  let logText = '';
  log.stdout?.setEncoding('utf8');
  log.stdout?.on('data', (text: string) => {
    // Bounded: a launcher that writes without end can't fill the memory.
    if (logText.length < 64 * 1024 * 1024) logText += text;
  });
  const dropLog = undos.add(() => log.kill('SIGTERM'));

  // The native launcher's trace default is off for the first stretch and
  // on for the second, and put back as it was after both, or at a stop.
  const nativeTrace = { read: readNativeTrace, write: setNativeTrace };
  let failure: string | null = null;
  try {
    await withSetting(nativeTrace, null, undos, async () => {
      await bench.stop();
      await quietStretch(bench, result);
      setNativeTrace('launcher');
      traced.stretch = await tracedStretch(bench, result);
    });
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    console.log(`  Stopped: ${failure}`);
  } finally {
    const appLines = bench.app?.lines ?? [];
    await bench.stop().catch(() => {});
    log.kill('SIGTERM');
    dropLog();
    dropStop();
    if (traced.stretch) {
      fillTraced(kind, result, traced.stretch, appLines, logText, bench);
    }
  }
  if (failure !== null)
    replaceUntaken(result, `the run stopped first: ${failure}`);
  return result;
}

/** Fills in every measure the trace gives, from the lines of each side. */
function fillTraced(
  kind: Kind,
  result: KindResult,
  stretch: { marks: Map<string, Stretch>; started: number; coreFrom: number },
  appLines: readonly { time: number; text: string }[],
  logText: string,
  bench: Bench,
): void {
  const entries = parseUnifiedLog(logText);
  const lines: TraceLine[] = [
    ...traceLinesOf(appLines.map(({ text }) => text).join('\n')),
    ...nativeTraceLines(entries),
  ];
  const coreText = tail(CORE_LOG, stretch.coreFrom);
  const at = (name: string): TraceLine[] => {
    const mark = stretch.marks.get(name);
    return mark ? within(lines, mark) : [];
  };
  const shows = at('show');
  result.show = {
    cold: showMedian(shows, kind, true),
    warm: showMedian(shows, kind, false),
  };
  for (const letter of FIRST_LETTERS) {
    const taken = at(`letter ${letter}`);
    result.firstLetter[letter] = {
      first: queryMedian(taken, kind, letter),
      later: queryMedian(taken, kind, letter + SECOND_LETTER[letter]),
    };
  }
  for (const word of BURST_WORDS) {
    for (const gap of BURST_GAPS) {
      result.burst[word][gap] = queryMedian(
        at(`burst ${word} ${gap}`),
        kind,
        word,
      );
    }
  }
  const keys = perKey(at('long'), kind, LONG_QUERY);
  result.longQuery = {
    median: medianOr(keys, `no ${kind} trace line for “${LONG_QUERY}”`),
    worst:
      keys.length > 0
        ? Math.max(...keys)
        : notTaken(`no ${kind} trace line for “${LONG_QUERY}”`),
  };
  const views = at('views');
  result.views = {
    actions: viewMedian(views, kind, 'actions'),
    clipboard: viewMedian(views, kind, 'clipboard'),
    grid: viewMedian(views, kind, 'grid'),
    main: viewMedian(views, kind, 'main'),
  };
  const scroll = scrollDrops(at('scroll'), kind);
  result.scroll = isTaken(scroll.dropped)
    ? scroll
    : {
        dropped: notTaken(
          `${scroll.dropped.notTaken} (the files view needs a file index with 500 rows, which a new Mac hasn’t, and the bench never makes one)`,
        ),
        hz: null,
      };
  const launcherReady =
    kind === 'classic'
      ? bench.classicReady()
      : firstReady(entries.filter((entry) => entry.time >= stretch.started));
  const coreReady = firstReady(
    coreLogEntries(coreText).filter(
      (entry) =>
        entry.time >= stretch.started && /launcher/i.test(entry.message),
    ),
  );
  result.start = {
    launcher:
      launcherReady === null
        ? notTaken(
            kind === 'classic'
              ? 'the app wrote no line for its launcher’s window'
              : 'the native launcher wrote no line saying it was ready',
          )
        : launcherReady - stretch.started,
    core:
      coreReady === null
        ? notTaken('the core’s log has no line saying the launcher is ready')
        : coreReady - stretch.started,
  };
}

/** Every measure still not taken for the first reason gets this one. */
function replaceUntaken(result: KindResult, why: string): void {
  const walk = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, inner] of Object.entries(value)) {
      if (
        typeof inner === 'object' &&
        inner !== null &&
        (inner as { notTaken?: string }).notTaken ===
          'the run stopped before it'
      ) {
        (value as Record<string, unknown>)[key] = notTaken(why);
      } else {
        walk(inner);
      }
    }
  };
  walk(result);
}

/**
 * Measures the launchers `options.launcher` names, and writes the JSON and
 * the Markdown table beside it. Gives 0 once measured (the budgets are
 * printed, not enforced), 2 when it couldn't start at all.
 */
export async function compareLaunchers(options: Options): Promise<number> {
  if (process.platform !== 'darwin') {
    console.error('The launchers’ bench needs a Mac.');
    return 2;
  }
  if (options.launcher === null) return 2;
  const paths = appPaths(options.app);
  if (!existsSync(paths.executable)) {
    console.error(`No app at ${options.app}. Name it with --app.`);
    return 2;
  }
  const executable = realpathSync(paths.executable);
  const bundle = realpathSync(paths.bundle);
  const launcher = path.join(
    bundle,
    path.relative(paths.bundle, paths.launcher),
  );
  if (!existsSync(DATA)) {
    console.error(
      `Offlane has no data folder yet (${DATA}): open it once first.`,
    );
    return 2;
  }
  const procs = parsePs(await run('ps', ['-axo', 'pid=,ppid=,command=']));
  if (
    appPids(procs, executable).length > 0 ||
    launcherPids(procs, launcher).length > 0
  ) {
    console.error('Offlane is running. Quit it first (⌘⌥Q).');
    return 2;
  }
  const version = (
    await run('plutil', [
      '-extract',
      'CFBundleShortVersionString',
      'raw',
      path.join(bundle, 'Contents', 'Info.plist'),
    ])
  ).trim();
  if (!/^[\w.+-]{1,40}$/.test(version)) {
    console.error('The app’s version couldn’t be read.');
    return 2;
  }

  // Put back at a stop part-way too, before anything is changed.
  const kindWas = saveFile(KIND_FILE);
  const dropKind = undos.add(() => restoreFile(KIND_FILE, kindWas));

  const results: Partial<Record<Kind, KindResult>> = {};
  for (const kind of kindsOf(options.launcher)) {
    if (kind === 'native' && !existsSync(launcher)) {
      results.native = untaken('this copy of Offlane has no native launcher');
      continue;
    }
    results[kind] = await withLauncherKind(KIND_FILE, kind, () =>
      measureKind(kind, { executable, launcher }, options),
    );
  }
  dropKind();

  const rows = tableRows(results.classic ?? null, results.native ?? null);
  const table = markdownTable(rows);
  console.log(`\n${table}`);
  const out =
    options.out ?? path.resolve(process.cwd(), `launchers-${version}.json`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(
    out,
    `${JSON.stringify(launchersFile(version, new Date(), results, rows), null, 2)}\n`,
  );
  writeFileSync(out.replace(/\.json$/, '') + '.md', `${table}\n`);
  console.log(`\nWritten to ${out}`);
  return 0;
}
