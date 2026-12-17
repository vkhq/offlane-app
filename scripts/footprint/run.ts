// SPDX-License-Identifier: GPL-3.0-or-later
// Measures how much memory each Offlane process holds in the states people
// leave it in: everything closed, just after the launcher, with the main
// window open, and closed again. It starts the installed app, reads which
// page process belongs to which window from the app's log, moves the app
// from state to state only as a person could (the menu bar, an offlane://
// link, Esc), checks each state shows what it should, and asks macOS's
// `footprint` for every Offlane process. See measure.ts for what is decided,
// and `npm run footprint -- --help` for its options.
//
// It needs a Mac with a screen, and Accessibility for the terminal it runs
// in. Nothing else is changed: no setting, and no file but --out's.
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { WINDOW_LOG_PREFIX } from '../../src/main/windowLog';
import {
  appPaths,
  appPids,
  CLOSE_WINDOWS,
  LIST_WINDOWS,
  type Moment,
  MOMENT_WORDS,
  mayPostEsc,
  nameProcesses,
  OPEN_LAUNCHER,
  type Options,
  parseArgs,
  parseFootprint,
  parsePs,
  parseScreenWindows,
  POST_ESC,
  report,
  resultFile,
  results,
  type Sample,
  sampleOf,
  sawIndex,
  screenState,
  stateShows,
  USAGE,
  WAITS,
  windowsFromLog,
  allWithin,
} from './measure';
import { compareLaunchers, stopNow } from './compare';

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Runs a program and gives what it printed; fails with what it said. */
function run(file: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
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

/** Runs one of measure.ts's scripts for macOS with Offlane's pid. */
const osascript = (script: string, pid: number, javaScript: boolean) =>
  run('osascript', [
    ...(javaScript ? ['-l', 'JavaScript'] : []),
    '-e',
    script,
    String(pid),
  ]);

/** The app the bench started, while it runs. */
let started: ChildProcess | null = null;

/** The app's window lines so far: only those are kept. */
const windowLines: string[] = [];

/** What shows of the app now. */
async function shows(pid: number) {
  return screenState(
    parseScreenWindows(await osascript(LIST_WINDOWS, pid, true)),
    pid,
  );
}

/** Waits until what shows passes `ready`, for at most WAITS.reach. */
async function reach(
  pid: number,
  ready: (now: { mainWindow: boolean; panel: boolean }) => boolean,
  what: string,
): Promise<void> {
  const end = Date.now() + WAITS.reach;
  while (Date.now() < end) {
    if (ready(await shows(pid))) return;
    await sleep(250);
  }
  throw new Error(`${what} didn’t happen within ${WAITS.reach / 1000} s.`);
}

/** Hides the launcher's panel with Esc, posted to Offlane alone, and only
 *  while the panel shows. */
async function pressEsc(pid: number): Promise<void> {
  const { panel } = await shows(pid);
  if (!mayPostEsc({ offlane: pid, panel })) {
    throw new Error('The launcher wasn’t showing, so Esc wasn’t pressed.');
  }
  await osascript(POST_ESC, pid, true);
}

/** Measures every Offlane process now, once the state is checked again. */
async function measure(
  moment: Moment,
  pid: number,
  executable: string,
  options: Options,
): Promise<Sample> {
  if (!stateShows(moment, await shows(pid))) {
    throw new Error(
      `${MOMENT_WORDS[moment]} isn’t what shows any more, so it wasn’t measured.`,
    );
  }
  const procs = parsePs(await run('ps', ['-axo', 'pid=,ppid=,command=']));
  const named = nameProcesses(procs, executable, windowsFromLog(windowLines));
  const args = named.flatMap(({ pid: each }) => ['-p', String(each)]);
  let text: string;
  try {
    text = options.sudo
      ? await run('sudo', ['-n', 'footprint', ...args])
      : await run('footprint', args);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\nIf macOS won’t show Offlane’s memory, run sudo -v and then the bench with --sudo.`,
    );
  }
  const sample = sampleOf(named, parseFootprint(text));
  if (Object.keys(sample.byName).length === 0) {
    throw new Error('footprint said nothing the bench could read.');
  }
  return sample;
}

/** Opens the main window on Home, through a link to it opened in this app. */
async function openMain(pid: number, bundle: string): Promise<void> {
  await run('open', ['-a', bundle, 'offlane://']);
  await reach(pid, (s) => s.mainWindow, 'Opening the main window');
}

/** Closes the main window, and waits for it to be gone. */
async function closeMain(pid: number): Promise<void> {
  await osascript(CLOSE_WINDOWS, pid, false);
  await reach(pid, (s) => !s.mainWindow, 'Closing the windows');
}

/** One round through the four states. */
async function round(
  pid: number,
  executable: string,
  bundle: string,
  options: Options,
  take: (moment: Moment, sample: Sample) => void,
): Promise<void> {
  const at = async (moment: Moment) => {
    const sample = await measure(moment, pid, executable, options);
    console.log(`  ${MOMENT_WORDS[moment]}: ${sample.total.toFixed(1)} MB`);
    take(moment, sample);
  };

  // With only the resting state asked for, the windows are closed already.
  if (options.resting) {
    await sleep(WAITS.settle);
    await at('S1');
    return;
  }

  // S1: whatever is open closes.
  const now = await shows(pid);
  if (now.panel) throw new Error('The launcher shows already; hide it first.');
  if (now.mainWindow) await closeMain(pid);
  await sleep(WAITS.settle);
  await at('S1');

  // S2: the launcher, for a moment.
  await osascript(OPEN_LAUNCHER, pid, false);
  await reach(pid, (s) => s.panel, 'Showing the launcher');
  await sleep(WAITS.show);
  await pressEsc(pid);
  await reach(pid, (s) => !s.panel, 'Hiding the launcher');
  await sleep(WAITS.show);
  await at('S2+5');
  await sleep(WAITS.settle - WAITS.show);
  await at('S2+60');

  // S3: the main window on Home.
  await openMain(pid, bundle);
  await sleep(WAITS.settle);
  await at('S3');

  // S4: closed again.
  await closeMain(pid);
  await sleep(WAITS.settle);
  await at('S4');
}

/** Quits the app it started, and waits for it to be gone. The core stays,
 *  as it does when a person quits. */
async function quitApp(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise<void>((done) => child.once('exit', () => done()));
  child.kill('SIGTERM');
  const quit = await Promise.race([
    ended.then(() => true),
    sleep(20_000).then(() => false),
  ]);
  if (!quit) {
    child.kill('SIGKILL');
    await ended;
  }
}

async function bench(options: Options): Promise<number> {
  if (process.platform !== 'darwin') {
    console.error('The footprint bench needs a Mac.');
    return 2;
  }
  const paths = appPaths(options.app);
  if (!existsSync(paths.executable)) {
    console.error(`No app at ${options.app}. Name it with --app.`);
    return 2;
  }
  const executable = realpathSync(paths.executable);
  const bundle = realpathSync(paths.bundle);
  const ps = parsePs(await run('ps', ['-axo', 'pid=,ppid=,command=']));
  if (appPids(ps, executable).length > 0) {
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

  const child = spawn(executable, [], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  started = child;
  child.on('error', () => {});
  let partial = '';
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (text: string) => {
    const lines = (partial + text).split('\n');
    partial = lines.pop() ?? '';
    // Kept short: a line that never ends can't grow without end.
    if (partial.length > 4096) partial = '';
    for (const line of lines) {
      if (line.includes(WINDOW_LOG_PREFIX)) windowLines.push(line);
    }
  });

  const samples: Partial<Record<Moment, Sample[]>> = {};
  try {
    const pid = child.pid;
    if (pid === undefined) throw new Error('Offlane didn’t start.');
    const end = Date.now() + WAITS.start;
    while (![...windowsFromLog(windowLines).values()].includes('launcher')) {
      if (child.exitCode !== null || Date.now() > end) {
        throw new Error(
          'The launcher didn’t load within a minute. Is it on in Settings?',
        );
      }
      await sleep(250);
    }
    if (options.resting) {
      // The first opening leaves memory in use for good, so it is part of
      // what Offlane rests at once someone has used it.
      await openMain(pid, bundle);
      await sleep(WAITS.show);
      await closeMain(pid);
    }
    for (let at = 1; at <= options.rounds; at += 1) {
      console.log(`Round ${at} of ${options.rounds}:`);
      await round(pid, executable, bundle, options, (moment, sample) => {
        (samples[moment] ??= []).push(sample);
      });
    }
  } finally {
    await quitApp(child);
    started = null;
  }

  const lines = results(samples, options.budget);
  console.log(`\n${report(lines, sawIndex(samples))}`);
  if (options.out) {
    mkdirSync(path.dirname(options.out), { recursive: true });
    writeFileSync(
      options.out,
      `${JSON.stringify(resultFile(version, options.rounds, new Date(), lines), null, 2)}\n`,
    );
    console.log(`\nWritten to ${options.out}`);
  }
  return allWithin(lines) ? 0 : 1;
}

// Stopped part-way (^C, or told to end), the app it started is quit too;
// the core stays.
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const) {
  process.once(signal, () => {
    started?.kill('SIGTERM');
    // The launchers' bench puts back the launcher chosen, and its trace.
    stopNow();
    process.exit(code);
  });
}

const options = parseArgs(process.argv.slice(2), process.cwd());
if ('error' in options) {
  const help = options.error === USAGE;
  (help ? console.log : console.error)(options.error);
  process.exitCode = help ? 0 : 2;
} else {
  (options.launcher === null ? bench(options) : compareLaunchers(options)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 2;
    },
  );
}
