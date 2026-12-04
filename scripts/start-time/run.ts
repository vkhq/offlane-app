// SPDX-License-Identifier: GPL-3.0-or-later
// Times the packaged app from its start to the main window's first paint:
// with the core in the app's own process, with the core already running in
// its own, and with the app starting the core. Each start is a new app
// process with its debugging port open; the page says when it first
// painted, and the app is quit before the next. See measure.ts for what is
// decided and allowed, and `npm run start-time -- --help` for its options.
//
// Only a Mac gives times that mean anything: run it there, on a packaged
// build (`npm run package`), with Offlane quit.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { createConnection } from 'node:net';

import { processAlive } from '../../src/main/core/lifecycle';
import {
  allWithin,
  appArgs,
  coreBefore,
  coresIn,
  envFor,
  executableOf,
  mainWindowOf,
  type Mode,
  type Options,
  PAINT_EXPRESSION,
  paintedAt,
  parseArgs,
  report,
  START_LIMIT_MS,
  startToPaint,
  summarise,
  treeMemoryMb,
  USAGE,
} from './measure';

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Waits until `ready` says so, looking every `everyMs`, for at most
 *  `withinMs`. */
async function until(
  ready: () => boolean | Promise<boolean>,
  withinMs: number,
  everyMs = 25,
): Promise<boolean> {
  const end = Date.now() + withinMs;
  while (Date.now() < end) {
    if (await ready()) return true;
    await sleep(everyMs);
  }
  return ready();
}

/** Whether something on this computer answers on `port`. */
const portAnswers = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });

/** What the debugging port lists, or null while it doesn't answer. */
async function listed(port: number): Promise<unknown> {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(1000),
    });
    return answer.ok ? await answer.json() : null;
  } catch {
    return null;
  }
}

/** Evaluates `expression` in the page behind `socketUrl`, waiting for the
 *  promise it gives. */
function evaluate(socketUrl: string, expression: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('The page never said when it painted.'));
    }, START_LIMIT_MS);
    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
    });
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(String(data)) as {
        id?: number;
        result?: { result?: { value?: unknown }; exceptionDetails?: unknown };
      };
      if (message.id !== 1) return;
      clearTimeout(timer);
      socket.close();
      if (message.result?.exceptionDetails) {
        reject(new Error('The page couldn’t say when it painted.'));
      } else {
        resolve(message.result?.result?.value);
      }
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('The page’s debugging connection failed.'));
    });
  });
}

/** The app's cores now running: none, or one (the core lets only one
 *  run). */
const runningCores = (executable: string): number[] =>
  coresIn(
    execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }),
    executable,
  );

/** Stops the app's core, if it runs, and waits for it to end. */
async function stopCore(executable: string): Promise<void> {
  const cores = runningCores(executable);
  for (const pid of cores) process.kill(pid, 'SIGTERM');
  const ended = await until(
    () => cores.every((pid) => !processAlive(pid)),
    15_000,
    50,
  );
  if (!ended) throw new Error('The core didn’t stop within 15 s.');
}

/** Quits the app as the system would, and waits for it and its debugging
 *  port to be gone. */
async function quitApp(
  child: ChildProcess,
  ended: Promise<void>,
  port: number,
): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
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
  await until(async () => !(await portAnswers(port)), 10_000, 100);
}

type Run = { took: number } | { failed: string };

/** The app started for the run under way, if any. */
let started: ChildProcess | null = null;

/** Starts the app once in `mode` and times it to its first paint. */
async function timeRun(
  mode: Mode,
  executable: string,
  port: number,
): Promise<Run> {
  const startedAt = Date.now();
  const child = spawn(executable, appArgs(port), {
    env: envFor(mode, process.env),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  started = child;
  // The app's last words, for saying why a start failed.
  let said = '';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (text: string) => {
    said = (said + text).slice(-2000);
  });
  const ended = new Promise<void>((done) => {
    child.once('exit', () => done());
    child.once('error', () => done());
  });
  try {
    let target: ReturnType<typeof mainWindowOf> = null;
    const found = await until(async () => {
      if (child.exitCode !== null || child.signalCode !== null) return true;
      target = mainWindowOf(await listed(port), port);
      return target !== null;
    }, START_LIMIT_MS);
    if (!target) {
      const last = said.trim().split('\n').slice(-3).join(' ');
      return {
        failed: found
          ? `the app ended before showing its window${last ? `: ${last}` : ''}`
          : 'no window within a minute',
      };
    }
    const painted = paintedAt(
      await evaluate((target as { socket: string }).socket, PAINT_EXPRESSION),
    );
    const took = painted === null ? null : startToPaint(startedAt, painted);
    return took === null
      ? { failed: 'the page’s paint time made no sense' }
      : { took };
  } catch (error) {
    return { failed: error instanceof Error ? error.message : String(error) };
  } finally {
    await quitApp(child, ended, port);
    started = null;
  }
}

async function measure(options: Options): Promise<number> {
  const app = executableOf(options.app);
  if (!existsSync(app)) {
    console.error(
      `No app at ${app}. Package it first (npm run package), or name it with --app.`,
    );
    return 2;
  }
  const executable = realpathSync(app);
  if (process.platform !== 'darwin') {
    console.error('Not a Mac: these times say nothing about Offlane’s.');
  }
  if (await portAnswers(options.port)) {
    console.error(
      `Something already answers on port ${options.port}. Quit it, or choose another with --port.`,
    );
    return 2;
  }
  const times: Partial<Record<Mode, number[]>> = {};
  const failed: Partial<Record<Mode, number>> = {};
  for (const mode of options.modes) times[mode] = [];
  const total = options.warmUp + options.rounds;
  for (let round = 0; round < total; round += 1) {
    const counted = round >= options.warmUp;
    for (const mode of options.modes) {
      if (coreBefore(mode) === 'stopped') {
        await stopCore(executable);
      } else if (runningCores(executable).length === 0) {
        // No core yet (cold wasn't asked for): one start, not counted,
        // leaves one running.
        await timeRun('cold', executable, options.port);
        if (runningCores(executable).length === 0) {
          console.error('The app didn’t leave its core running.');
          failed[mode] = (failed[mode] ?? 0) + 1;
          continue;
        }
      }
      const run = await timeRun(mode, executable, options.port);
      const label = `${counted ? `round ${round - options.warmUp + 1}` : 'warm-up'}, ${mode}`;
      if ('took' in run) {
        console.log(`${label}: ${Math.round(run.took)} ms`);
        if (counted) times[mode]!.push(run.took);
      } else {
        console.log(`${label}: failed (${run.failed})`);
        if (counted) failed[mode] = (failed[mode] ?? 0) + 1;
      }
    }
  }

  // The core's memory once the app has gone and it has settled, if one is
  // running: the last run leaves one unless it was in the app.
  let memory: number | null = null;
  const [core] = runningCores(executable);
  if (core !== undefined) {
    await sleep(10_000);
    memory = treeMemoryMb(
      execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }),
      core,
    );
  }

  const summaries = Object.fromEntries(
    options.modes.map((mode) => [mode, summarise(times[mode] ?? [])]),
  );
  console.log(`\n${report(summaries, failed, memory)}`);
  return allWithin(summaries) ? 0 : 1;
}

// Stopped part-way (^C), the app it started goes too, with its debugging
// port; the core is left as it is.
process.once('SIGINT', () => {
  started?.kill('SIGTERM');
  process.exit(130);
});

const options = parseArgs(process.argv.slice(2), {
  cwd: process.cwd(),
  arch: process.arch,
});
if ('error' in options) {
  const help = options.error === USAGE;
  (help ? console.log : console.error)(options.error);
  process.exitCode = help ? 0 : 2;
} else {
  measure(options).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 2;
    },
  );
}
