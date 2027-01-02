// SPDX-License-Identifier: GPL-3.0-or-later
// The app and the core at the worst moments: the app quitting while a run
// is being asked for or while the core sends it a picture's bytes, Stop
// pressed just as a job finishes, two apps starting at once, and the core
// killed while a job runs. Each uses the app's own code (its connections,
// its page connections, Settings › Background's Stop) against the released
// core, run in a process of its own (coreProcess.ts) over a real socket,
// so a kill is a real kill and a quit closes real connections.
//
// Each must leave no half-written file, and no job lost that the app's
// quitting would lose: quitting the app never loses one.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import type { CoreClient } from 'offlane-core/client';
import type { ToolJob } from 'offlane-core/shared/tools';
import { registerBackgroundIpc } from '../../../main/background';
import { QuitFlow } from '../../../main/quitting';
import { BACKGROUND_IPC } from '../../../shared/background';
import {
  coreSocketPath,
  reachCore,
  type ReachDeps,
} from '../../../main/core/connect';
import {
  CoreLife,
  coreStarter,
  coreStarting,
  LastingClient,
  LOCK_FILE,
  processAlive,
} from '../../../main/core/lifecycle';
import { CoreQuitter, type CoreQuitterDeps } from '../../../main/core/quitCore';
import { CoreMirror } from '../../../main/core/mirror';
import {
  apiOf,
  appContext,
  CORE_API_FILE,
  socketMethods,
} from '../../../main/ipc/adapter';
import { builtCoreDir } from '../builtCore';
import { FINISH_FILE, RESULT_BYTES, SLOW_TOOL } from './coreProcess';

const uid = process.getuid?.() ?? 0;

/** Starting a core under tsx takes a moment; on a busy machine, longer. */
const START_MS = 30_000;

const api = apiOf(
  JSON.parse(readFileSync(path.join(builtCoreDir, CORE_API_FILE), 'utf8')),
);

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Waits for `check` to hold, trying every 25 ms, failing after `ms`. */
async function until<T>(
  what: string,
  check: () => T | Promise<T>,
  ms = START_MS,
): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) return found as NonNullable<T>;
    if (Date.now() > end) assert.fail(`Waited ${ms} ms for ${what}.`);
    await pause(25);
  }
}

/** Every core started by these tests, so none outlives them. */
const started: ChildProcess[] = [];
/** What the cores wrote, shown when a test fails. */
const said: string[] = [];

after(() => {
  for (const child of started) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
  }
});

const running = (child: ChildProcess) =>
  child.exitCode === null && child.signalCode === null;

const ended = (child: ChildProcess) =>
  new Promise<void>((done) => {
    if (!running(child)) done();
    else child.once('exit', () => done());
  });

/** One Mac's worth of Offlane: its data, its home, and its cores. */
class Place {
  readonly root = realpathSync(
    mkdtempSync(path.join(tmpdir(), 'offlane-worst-')),
  );
  readonly data = path.join(this.root, 'data');
  /** Where the tools write: the person's Downloads. */
  readonly saved = path.join(this.root, 'home', 'Downloads');
  readonly cores: ChildProcess[] = [];
  /** Every connection made here, closed with the place, so none keeps
   *  trying to reach a core that was ended. */
  readonly clients: { close(): void }[] = [];
  readonly file: string;
  /** Once it is closed: a reach still under way then must leave no core or
   *  connection behind, which would keep this process from ending. */
  private closed = false;

  constructor() {
    mkdirSync(this.saved, { recursive: true });
    mkdirSync(path.join(this.root, 'in'));
    this.file = coreSocketPath(this.data, tmpdir(), uid)!;
  }

  /** Starts a core as the app does: a process of its own, not waited on. */
  startCore = (): ChildProcess => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', path.join(__dirname, 'coreProcess.ts'), this.root],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    child.stderr?.on('data', (chunk: Buffer) => said.push(String(chunk)));
    started.push(child);
    this.cores.push(child);
    if (this.closed) child.kill('SIGKILL');
    return child;
  };

  /** The cores still running. */
  live = () => this.cores.filter(running);

  /** Reaches the core as the app does, starting one when none answers. */
  reach = async (over: Partial<ReachDeps> = {}): Promise<CoreClient> =>
    this.keep(
      await reachCore({
        file: this.file,
        uid,
        packaged: false,
        version: '2.0.0',
        start: () => void this.startCore(),
        verifyServer: () => true,
        appSecret: async () => assert.fail('opened the Keychain'),
        withinMs: START_MS,
        ...over,
      }),
    );

  /** Keeps `client`, to be closed with the place. */
  keep = <T extends { close(): void }>(client: T): T => {
    this.clients.push(client);
    if (this.closed) client.close();
    return client;
  };

  /** A file the person added, as the core knows it. */
  async addInput(client: CoreClient, name = 'clip.mov'): Promise<string> {
    const input = path.join(this.root, 'in', name);
    writeFileSync(input, 'x');
    const added = (await client.call('sessions.addFile', {
      path: input,
      file: { name, size: 1, type: 'video/quicktime' },
    })) as { token: string };
    return added.token;
  }

  runParams = (token: string) => ({
    toolId: SLOW_TOOL,
    files: [{ token }],
    links: [],
    values: {},
  });

  /** Lets every slow run finish. */
  finish = () => writeFileSync(path.join(this.root, FINISH_FILE), '');

  /** The files the tools left in Downloads. */
  results = () => readdirSync(this.saved);

  /** Stops every core still running and removes the place. */
  async close(): Promise<void> {
    this.closed = true;
    for (const client of this.clients) client.close();
    for (const child of this.live()) child.kill('SIGKILL');
    await Promise.all(this.cores.map(ended));
    rmSync(this.root, { recursive: true, force: true });
  }
}

const jobsOf = async (client: CoreClient) =>
  (await client.call('jobs.list')) as ToolJob[];

/** A job's result in Downloads is whole: all its bytes, and only its own. */
function assertWhole(place: Place, job: ToolJob): void {
  assert.equal(job.outputs.length, 1, JSON.stringify(job));
  const file = path.join(place.saved, job.outputs[0]);
  assert.equal(statSync(file).size, RESULT_BYTES);
}

/** Runs `body`, showing what the cores said if it fails. */
async function telling(body: () => Promise<void>): Promise<void> {
  const from = said.length;
  try {
    await body();
  } catch (error) {
    process.stderr.write(said.slice(from).join(''));
    throw error;
  }
}

describe('the app quitting at the worst moment', () => {
  test('a run asked for as the app quits is kept, and finishes, with the run before it', () =>
    telling(async () => {
      const place = new Place();
      try {
        const app = await place.reach();
        const token = await place.addInput(app);
        // One run queued, then a second asked for as the app goes: its
        // request leaves, and the connection closes before any answer.
        const [first] = (await app.call(
          'tools.run',
          place.runParams(token),
        )) as ToolJob[];
        const second = app.call('tools.run', place.runParams(token));
        app.close();
        await assert.rejects(second);

        // The app opens again: both are there, and run to the end.
        const again = await place.reach({
          start: () => assert.fail('started a second core'),
        });
        const listed = await until('both runs', async () => {
          const jobs = await jobsOf(again);
          return jobs.length === 2 ? jobs : null;
        });
        assert.ok(listed.some(({ id }) => id === first.id));
        assert.ok(
          listed.every(({ status }) => ['queued', 'running'].includes(status)),
          JSON.stringify(listed),
        );
        place.finish();
        const done = await until('both done', async () => {
          const jobs = await jobsOf(again);
          return jobs.every(({ status }) => status === 'done') ? jobs : null;
        });
        for (const job of done) assertWhole(place, job);
        assert.equal(place.results().length, 2);
        again.close();
      } finally {
        await place.close();
      }
    }));

  test('a run asked for on a page as the app quits is either queued and kept, or the page is told it wasn’t', () =>
    telling(async () => {
      const place = new Place();
      try {
        const app = await place.reach();
        const token = await place.addInput(app);
        // The page's connection is opened at its first call; the app goes
        // as it is being opened, and as the run is being sent, as
        // `leave()` closes every page's connection.
        const outcomes = [];
        for (const wait of [0, 1, 5, 20]) {
          const pages = socketMethods({ api, open: () => place.reach() });
          const asked = pages.call(
            'tools.run',
            appContext({ id: 1 }),
            place.runParams(token),
          );
          if (wait > 0) await pause(wait);
          pages.closeAll();
          outcomes.push(await asked);
          assert.equal(pages.size, 0);
        }
        await pause(200);
        const jobs = await jobsOf(app);
        // Every run the page was told was queued is there; none was
        // stopped by the app going.
        const told = outcomes.flatMap((outcome) =>
          'result' in outcome ? (outcome.result as ToolJob[]) : [],
        );
        for (const job of told) {
          assert.ok(
            jobs.some(({ id }) => id === job.id),
            `run ${job.id} was lost`,
          );
        }
        assert.ok(
          jobs.every(({ status }) => ['queued', 'running'].includes(status)),
          JSON.stringify(jobs),
        );
        place.finish();
        const done = await until('the runs done', async () => {
          const now = await jobsOf(app);
          return now.every(({ status }) => status === 'done') ? now : null;
        });
        for (const job of done) assertWhole(place, job);
        app.close();
      } finally {
        await place.close();
      }
    }));

  test('the app going while the core sends it a picture’s bytes harms neither the core nor the file', () =>
    telling(async () => {
      const place = new Place();
      try {
        const app = await place.reach();
        const token = await place.addInput(app);
        const [job] = (await app.call(
          'tools.run',
          place.runParams(token),
        )) as ToolJob[];
        place.finish();
        await until('the run done', async () =>
          (await jobsOf(app)).find(
            ({ id, status }) => id === job.id && status === 'done',
          ),
        );
        // A big GIF's bytes, asked for by the page, then the app goes at
        // moments from before the answer to the middle of its bytes.
        for (const wait of [0, 1, 2, 5, 10, 20, 40]) {
          const pages = socketMethods({ api, open: () => place.reach() });
          let bytes: Uint8Array | undefined;
          const asked = pages.call(
            'jobs.gifBytes',
            appContext({ id: 1 }, (sent) => {
              bytes = sent;
            }),
            { id: job.id },
          );
          await pause(wait);
          pages.closeAll();
          const outcome = await asked;
          // Answered in full, or not at all: never a piece of a picture.
          if ('result' in outcome) assert.equal(bytes?.length, RESULT_BYTES);
          else assert.equal(bytes, undefined);
        }
        // The core is still there, still the only one, and the picture is
        // still whole.
        assert.equal(place.live().length, 1);
        const pages = socketMethods({ api, open: () => place.reach() });
        let bytes: Uint8Array | undefined;
        const outcome = await pages.call(
          'jobs.gifBytes',
          appContext({ id: 2 }, (sent) => {
            bytes = sent;
          }),
          { id: job.id },
        );
        assert.ok('result' in outcome, JSON.stringify(outcome));
        assert.equal(bytes?.length, RESULT_BYTES);
        pages.closeAll();
        assertWhole(place, (await jobsOf(app))[0]);
        app.close();
      } finally {
        await place.close();
      }
    }));
});

describe('Stop pressed as a job finishes', () => {
  /** What stopped runs left in Downloads, by test. */
  const leftovers: string[] = [];

  // The job finishes a moment before, as, or after Stop is pressed.
  for (const lead of [-30, 0, 30]) {
    test(`the job is done and whole, or stopped and not shown as done (Stop ${lead} ms from its end)`, () =>
      telling(async () => {
        const place = new Place();
        try {
          const app = await place.reach();
          const lasting = place.keep(
            new LastingClient(app, { reach: place.reach }),
          );
          let starts = 0;
          const life = new CoreLife({
            client: lasting,
            start: async () => {
              starts += 1;
              return false;
            },
            carried: null,
            show: () => {},
          });
          life.start();
          // Settings › Background as the app registers it: Stop is Quit
          // Offlane, which asks the core, asks the person (who chooses Quit)
          // when the core names work under way, and closes the app's
          // connection as the app does when it goes.
          const handlers = new Map<
            string,
            (event: unknown, ...args: unknown[]) => Promise<unknown>
          >();
          let left = 0;
          let quitApp = 0;
          const flow = new QuitFlow({
            ask: (force) => lasting.call('core.quit', { force }),
            confirm: async () => true,
            leave: async () => {
              left += 1;
              life.stop();
              lasting.close();
            },
            quitLauncher: async () => {},
            quitApp: () => void (quitApp += 1),
            holdStarts: () => {},
            coreGone: async () => true,
            reopenLauncher: async () => {},
            readyForUpdate: async () => true,
            log: () => {},
          });
          registerBackgroundIpc({
            ipcMain: {
              handle: (
                channel: string,
                fn: (event: unknown, ...args: unknown[]) => Promise<unknown>,
              ) => void handlers.set(channel, fn),
            } as never,
            appOrigin: 'app://bundle/main_window',
            core: () => ({
              call: (method, params) => lasting.call(method, params),
              installs: () => [],
            }),
            quit: () => flow.quit(),
            login: {
              now: () => null,
              set: () => {},
              openSettings: async () => {},
            },
          });
          const page = {
            senderFrame: { url: 'app://bundle/main_window/' },
            sender: { id: 1 },
          };
          const stop = () =>
            handlers.get(BACKGROUND_IPC.stop)!(page) as Promise<{
              ok: boolean;
              value?: boolean;
            }>;

          const token = await place.addInput(app);
          const [job] = (await app.call(
            'tools.run',
            place.runParams(token),
          )) as ToolJob[];
          await until('the run writing its result', async () =>
            (await jobsOf(app)).find(
              ({ status, progress }) =>
                status === 'running' && (progress ?? 0) >= 99,
            ),
          );
          const [core] = place.live();

          // Stop, as the page asks it: the core is asked without force; if
          // it names work under way, the person confirms and it is asked
          // with force.
          if (lead < 0) {
            place.finish();
            await pause(-lead);
          }
          const asked = stop();
          if (lead >= 0) {
            await pause(lead);
            place.finish();
          }
          assert.deepEqual(await asked, { ok: true, value: true });
          // The app goes once the core says it quits: its connection
          // closes, and it starts no core of its own.
          assert.equal(left, 1);
          assert.equal(quitApp, 1);
          assert.equal(lasting.state, 'gone');
          await ended(core);
          await pause(300);
          assert.equal(starts, 0);
          assert.equal(place.live().length, 0);

          // Opened again: the job is done with its whole result, or it was
          // stopped. A run stopped under way isn't listed again, as when
          // quitting stopped it.
          const again = await place.reach();
          const after = (await jobsOf(again)).find(({ id }) => id === job.id);
          if (after?.status === 'done') {
            assertWhole(place, after);
            assert.equal(place.results().length, 1);
          } else {
            assert.ok(
              after === undefined ||
                ['cancelled', 'failed'].includes(after.status),
              JSON.stringify(after),
            );
            leftovers.push(...place.results());
          }
        } finally {
          await place.close();
        }
      }));
  }

  test(
    'a run stopped by Stop leaves no unfinished result',
    {
      todo: 'The core stops its runs without waiting for them to end, so it exits before a stopped run deletes what it wrote: the core must wait for its runs (a few seconds at most) in its shutdown.',
    },
    () => {
      assert.deepEqual(leftovers, []);
    },
  );
});

describe('Quit Offlane just after opening', () => {
  /** The way to quit, over this place's core, as main makes it. */
  const quitterOf = (place: Place, over: Partial<CoreQuitterDeps> = {}) =>
    new CoreQuitter({
      joined: () => null,
      reach: (withinMs) => place.reach({ start: null, withinMs }),
      running: () =>
        coreStarting(path.join(path.dirname(place.file), LOCK_FILE)),
      alive: processAlive,
      askWithinMs: START_MS,
      ...over,
    });

  for (const wait of ['as it starts', 'once it serves'] as const) {
    test(`a core not joined yet is waited for and quits with 0, and none is started (${wait})`, () =>
      telling(async () => {
        const place = new Place();
        try {
          const core = place.startCore();
          const lock = path.join(path.dirname(place.file), LOCK_FILE);
          if (wait === 'once it serves') {
            await until('the core serving', () => coreStarting(lock));
          }
          const quitter = quitterOf(place);
          assert.deepEqual(await quitter.ask(false), { stopped: true });
          assert.equal(await quitter.gone(), true);
          await ended(core);
          // The code launchd leaves it stopped for.
          assert.equal(core.exitCode, 0);
          assert.deepEqual(place.cores, [core]);
        } finally {
          await place.close();
        }
      }));
  }

  test('with a job under way it is refused, and the job goes on', () =>
    telling(async () => {
      const place = new Place();
      try {
        const app = await place.reach();
        const token = await place.addInput(app);
        await app.call('tools.run', place.runParams(token));
        const answer = await quitterOf(place).ask(false);
        assert.deepEqual(answer, { stopped: false, jobs: 1, downloads: 0 });
        assert.equal(app.state, 'connected');
        place.finish();
        await until('the job done', async () =>
          (await jobsOf(app)).some(({ status }) => status === 'done'),
        );
      } finally {
        await place.close();
      }
    }));
});

describe('two apps starting together', () => {
  test('start one core between them, and both join it', () =>
    telling(async () => {
      const place = new Place();
      try {
        // Each finds nothing at the socket and starts a core of its own;
        // the socket and the core's lock decide which one stays.
        const [one, two] = await Promise.all([place.reach(), place.reach()]);
        assert.ok(place.cores.length >= 1 && place.cores.length <= 2);
        await until('one core left', () => place.live().length === 1);
        await pause(500);
        assert.equal(place.live().length, 1);
        const [stayed] = place.live();
        for (const client of [one, two]) {
          assert.equal(client.state, 'connected');
          const status = (await client.call('core.status')) as { pid: number };
          assert.equal(status.pid, stayed.pid);
        }
        // The lock names the core that stayed, and says it is running.
        const lock = path.join(path.dirname(place.file), LOCK_FILE);
        assert.equal(readFileSync(lock, 'utf8').trim(), String(stayed.pid));
        assert.equal(await coreStarting(lock), true);
        one.close();
        two.close();
      } finally {
        await place.close();
      }
    }));

  test('and a third that starts as they do waits for it, starting none of its own', () =>
    telling(async () => {
      const place = new Place();
      try {
        const lock = path.join(path.dirname(place.file), LOCK_FILE);
        let thirdStarted = false;
        // The app's own starter: it starts none while a core is starting.
        const starter = coreStarter({
          start: () => {
            thirdStarted = true;
            place.startCore();
          },
          starting: () => coreStarting(lock),
        });
        const first = place.reach();
        await until('a core starting', () => coreStarting(lock));
        assert.equal(await starter(), false);
        const third = await place.reach({
          start: () => void starter(),
        });
        const client = await first;
        assert.equal(thirdStarted, false);
        assert.equal(place.cores.length, 1);
        const [a, b] = (await Promise.all(
          [client, third].map((one) => one.call('core.status')),
        )) as { pid: number }[];
        assert.equal(a.pid, b.pid);
        client.close();
        third.close();
      } finally {
        await place.close();
      }
    }));
});

describe('the core killed while the app is open', () => {
  test('the window says so, a new core is started and reached, and the job no longer shows as under way', () =>
    telling(async () => {
      const place = new Place();
      try {
        const reach = () => place.reach();
        const lasting = place.keep(new LastingClient(await reach(), { reach }));
        const mirror = new CoreMirror(lasting, {});
        await mirror.start();
        const shown: unknown[] = [];
        // The app's own starter, as it starts a core that stays away.
        const lock = path.join(path.dirname(place.file), LOCK_FILE);
        const life = new CoreLife({
          client: lasting,
          start: coreStarter({
            start: () => void place.startCore(),
            starting: () => coreStarting(lock),
          }),
          carried: null,
          show: (away) => shown.push(away),
        });
        life.start();
        const token = await place.addInput(lasting as unknown as CoreClient);
        const [job] = (await lasting.call(
          'tools.run',
          place.runParams(token),
        )) as ToolJob[];
        await until('the run writing', () =>
          mirror.tools
            .list()
            .find(({ id, status }) => id === job.id && status === 'running'),
        );
        const [core] = place.live();
        core.kill('SIGKILL');
        await ended(core);

        // The window says the core is away; once it has been away a while
        // the app starts a new one and reaches it, and the copy of its
        // state shows the job as a crash leaves it: not stuck under way,
        // and runs can be asked for again.
        await until('Reconnecting', () => shown.length > 0);
        await until('connected again', () => lasting.state === 'connected');
        assert.equal(place.live().length, 1);
        await until('the job no longer under way', () =>
          mirror.tools
            .list()
            .every(
              ({ id, status }) =>
                id !== job.id || !['queued', 'running'].includes(status),
            ),
        );
        assert.deepEqual(shown.at(-1), null);
        await until('runs allowed again', () => mirror.mayRun());
        life.stop();
        mirror.stop();
      } finally {
        await place.close();
      }
    }));
});
