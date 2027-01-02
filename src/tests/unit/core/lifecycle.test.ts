// SPDX-License-Identifier: GPL-3.0-or-later
// The app's side of the core coming and going: versions and when an older
// core is asked to restart, when a core is started while it is away, the
// app's connection made anew when its client gives up, and what the pages
// are told. Driven by fake clients and a fake clock, with real lock files,
// and then against the released core itself, over a real socket.
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import type { ClientState, CoreClient, CoreEvent } from 'offlane-core/client';
import type { Topic } from 'offlane-core/shared/core/topics';
import { IPC } from 'offlane-core/shared/ipc';
import type { CoreMain } from '../../../main/core';
import { coreSocketPath, reachCore } from '../../../main/core/connect';
import {
  AWAY_BEFORE_START_MS,
  carriedVersion,
  compareVersions,
  CoreLife,
  coreStarter,
  coreStarting,
  LastingClient,
  type LifeTimers,
  type LinkClient,
  LOCK_FRESH_MS,
  lockHolder,
  lockSaysStarting,
  parseVersion,
  reachAgainWait,
  shouldAskRestart,
  START_AGAIN_MAX_MS,
  STARTING_MS,
  startWait,
} from '../../../main/core/lifecycle';
import { CoreMirror } from '../../../main/core/mirror';
import { CORE_API_FILE } from '../../../main/ipc/adapter';
import { RECONNECTING } from '../../../shared/coreState';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

// The core's own client is what the app's connection is made of.
const _fits: (client: CoreClient) => LinkClient = (client) => client;
void _fits;

/** Lets every promise under way settle. */
const settle = () => new Promise<void>((done) => setImmediate(done));

/** Longer than any wait between tries. */
const REACH_AGAIN_MAX_SAFE = 120_000;

/** A clock that moves only when told to. */
class FakeTimers implements LifeTimers {
  time = 0;
  private next = 1;
  readonly due = new Map<number, { at: number; run: () => void }>();
  set(run: () => void, ms: number): unknown {
    const id = this.next++;
    this.due.set(id, { at: this.time + ms, run });
    return id;
  }
  clear(timer: unknown): void {
    this.due.delete(timer as number);
  }
  now(): number {
    return this.time;
  }
  /** Moves on by `ms`, running what falls due, in order. */
  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    for (;;) {
      const [id, first] =
        [...this.due.entries()].sort(([, a], [, b]) => a.at - b.at)[0] ?? [];
      if (id === undefined || !first || first.at > end) break;
      this.due.delete(id);
      this.time = first.at;
      first.run();
      await settle();
    }
    this.time = end;
    await settle();
  }
}

type Listeners = {
  event: Set<(event: CoreEvent) => void>;
  state: Set<(state: ClientState) => void>;
};

/** A client of the core, as the app's connection sees one. */
class FakeLink {
  state: ClientState = 'connected';
  welcome: { core: string } | null = { core: '1.4.0' };
  closed = false;
  readonly followed: Topic[] = [];
  readonly said: { method: string; params: unknown }[] = [];
  answers: Record<string, unknown> = {};
  /** Makes `subscribe` fail. */
  refuseTopics = false;
  readonly listeners: Listeners = { event: new Set(), state: new Set() };

  constructor(core = '1.4.0') {
    this.welcome = { core };
  }

  on(name: 'event' | 'state', listener: (value: never) => void): () => void {
    const set = this.listeners[name] as Set<typeof listener>;
    set.add(listener);
    return () => set.delete(listener);
  }

  async call(method: string, params?: unknown): Promise<unknown> {
    if (this.state !== 'connected') throw new Error('Not connected.');
    this.said.push({ method, params });
    return this.answers[method] ?? null;
  }

  async subscribe(topics: readonly Topic[]): Promise<Topic[]> {
    if (this.refuseTopics) throw new Error('No.');
    for (const topic of topics) {
      if (!this.followed.includes(topic)) this.followed.push(topic);
    }
    return [...this.followed];
  }

  close(): void {
    this.closed = true;
    this.go('gone');
  }

  go(state: ClientState): void {
    if (this.state === state) return;
    this.state = state;
    for (const listener of this.listeners.state) listener(state);
  }

  tell(topic: string, data: unknown): void {
    for (const listener of this.listeners.event) listener({ topic, data });
  }
}

const asLink = (fake: FakeLink) => fake as unknown as LinkClient;

describe('versions', () => {
  test('reads semver, and nothing else', () => {
    assert.deepEqual(parseVersion('1.4.0'), { numbers: [1, 4, 0], pre: [] });
    assert.deepEqual(parseVersion('2.0.0-rc.1+abc'), {
      numbers: [2, 0, 0],
      pre: ['rc', '1'],
    });
    for (const bad of [
      '',
      '1.4',
      'v1.4.0',
      '01.4.0',
      '1.4.0-',
      '1.4.0 ',
      '1.4.0\n',
      '9999999999.0.0',
      `1.0.0-${'a'.repeat(80)}`,
      null,
      14,
      { core: '1.4.0' },
    ]) {
      assert.equal(parseVersion(bad), null, String(bad));
    }
  });

  test('orders versions as semver does', () => {
    const order = [
      '0.9.9',
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
      '1.0.1',
      '1.2.0',
      '1.10.0',
      '2.0.0',
    ].map((text) => parseVersion(text)!);
    for (let i = 0; i < order.length; i += 1) {
      for (let j = 0; j < order.length; j += 1) {
        assert.equal(
          compareVersions(order[i], order[j]),
          Math.sign(i - j),
          `${i} ${j}`,
        );
      }
    }
    assert.equal(
      compareVersions(parseVersion('1.4.0+a')!, parseVersion('1.4.0+b')!),
      0,
    );
  });

  test('the version the app carries is its build’s description’s', () => {
    assert.equal(carriedVersion({ version: '1.4.0' }), '1.4.0');
    assert.equal(carriedVersion({ version: 'soon' }), null);
    assert.equal(carriedVersion({ version: 14 }), null);
    assert.equal(carriedVersion(null), null);
    assert.equal(carriedVersion(['1.4.0']), null);
    const schema: unknown = JSON.parse(
      readFileSync(path.join(builtCoreDir, CORE_API_FILE), 'utf8'),
    );
    assert.notEqual(carriedVersion(schema), null);
  });

  test('only an older core is asked to restart, and once for each version', () => {
    const none = new Set<string>();
    assert.equal(
      shouldAskRestart({ core: '1.3.0', carried: '1.4.0', asked: none }),
      true,
    );
    assert.equal(
      shouldAskRestart({ core: '1.4.0-rc.1', carried: '1.4.0', asked: none }),
      true,
    );
    assert.equal(
      shouldAskRestart({ core: '1.4.0', carried: '1.4.0', asked: none }),
      false,
    );
    assert.equal(
      shouldAskRestart({ core: '1.5.0', carried: '1.4.0', asked: none }),
      false,
    );
    assert.equal(
      shouldAskRestart({
        core: '1.3.0',
        carried: '1.4.0',
        asked: new Set(['1.3.0']),
      }),
      false,
    );
  });

  test('a version that can’t be read never asks for a restart', () => {
    const none = new Set<string>();
    for (const [core, carried] of [
      [undefined, '1.4.0'],
      ['old', '1.4.0'],
      [{ toString: () => '1.0.0' }, '1.4.0'],
      ['1.3.0', null],
      ['1.3.0', 'new'],
    ] as const) {
      assert.equal(
        shouldAskRestart({ core, carried, asked: none }),
        false,
        String(core),
      );
    }
  });
});

describe('starting a core', () => {
  let root: string;
  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-life-')));
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  test('waits longer between starts while the core stays away', () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(startWait), [
      5000,
      10_000,
      20_000,
      40_000,
      START_AGAIN_MAX_MS,
      60_000,
      60_000,
    ]);
    assert.deepEqual(
      [0, 1, 2, 5, 6, 50].map(reachAgainWait),
      [1000, 2000, 4000, 30_000, 30_000, 30_000],
    );
  });

  test('reads the lock’s process id, and nothing else', () => {
    assert.equal(lockHolder('4242'), 4242);
    assert.equal(lockHolder('4242\n'), 4242);
    for (const bad of [
      '',
      '0',
      '-1',
      '42 43',
      'pid',
      '4242\n\n',
      '12345678901',
    ]) {
      assert.equal(lockHolder(bad), null, bad);
    }
  });

  test('a lock says a core is starting only with a live, recent holder', () => {
    assert.equal(lockSaysStarting({ holder: 1, alive: true, ageMs: 0 }), true);
    assert.equal(
      lockSaysStarting({ holder: 1, alive: false, ageMs: 0 }),
      false,
    );
    assert.equal(
      lockSaysStarting({ holder: null, alive: true, ageMs: 0 }),
      false,
    );
    assert.equal(
      lockSaysStarting({ holder: 1, alive: true, ageMs: LOCK_FRESH_MS }),
      false,
    );
  });

  test('reads a real lock file', async () => {
    const lock = path.join(root, 'core.lock');
    assert.equal(await coreStarting(lock), false, 'no lock');

    writeFileSync(lock, `${process.pid}\n`);
    assert.equal(await coreStarting(lock), true, 'a live holder');

    // A process that has ended: this one's id can't be anyone's but ours
    // while it lives, so ask with a holder said to be dead.
    assert.equal(
      await coreStarting(lock, { alive: () => false }),
      false,
      'a dead holder',
    );

    const old = (Date.now() - LOCK_FRESH_MS - 1000) / 1000;
    utimesSync(lock, old, old);
    assert.equal(await coreStarting(lock), false, 'not touched for long');

    writeFileSync(lock, 'not a pid');
    assert.equal(await coreStarting(lock), false, 'no holder');
  });

  test('a lock that is a link or a folder isn’t one', async () => {
    const real = path.join(root, 'elsewhere.lock');
    writeFileSync(real, `${process.pid}\n`);
    const link = path.join(root, 'linked.lock');
    symlinkSync(real, link);
    assert.equal(await coreStarting(link), false);
    assert.equal(await coreStarting(root), false);
  });

  test('starts a core only when none is starting, and not twice at once', async () => {
    let time = 0;
    let starting = false;
    let starts = 0;
    const log: string[] = [];
    const start = coreStarter({
      start: () => {
        starts += 1;
      },
      starting: async () => starting,
      now: () => time,
      log: (line) => log.push(line),
    });

    starting = true;
    assert.equal(await start(), false);
    assert.equal(starts, 0);
    assert.match(log.join('\n'), /starting already/);

    starting = false;
    const both = await Promise.all([start(), start()]);
    assert.deepEqual(both.sort(), [false, true]);
    assert.equal(starts, 1);

    // The one it started is still coming up.
    time += STARTING_MS - 1;
    assert.equal(await start(), false);
    assert.equal(starts, 1);

    time += 1;
    assert.equal(await start(), true);
    assert.equal(starts, 2);
  });

  test('none is started while a quit is asked about, even one already looked for', async () => {
    let held = false;
    let starts = 0;
    let look: () => void = () => {};
    const start = coreStarter({
      start: () => void (starts += 1),
      starting: () => new Promise((resolve) => (look = () => resolve(false))),
      held: () => held,
      now: () => 0,
    });
    const looking = start();
    held = true;
    look();
    assert.equal(await looking, false);
    assert.equal(await start(), false);
    assert.equal(starts, 0);
    // Cancel: as before.
    held = false;
    const again = start();
    look();
    assert.equal(await again, true);
  });

  test('a core that ended as it started doesn’t hold up the next', async () => {
    let starts = 0;
    let alive = true;
    const start = coreStarter({
      start: () => {
        starts += 1;
        return () => alive;
      },
      starting: async () => false,
      now: () => 0,
    });
    assert.equal(await start(), true);
    // Still coming up: none more.
    assert.equal(await start(), false);
    alive = false;
    assert.equal(await start(), true);
    assert.equal(starts, 2);
  });
});

describe('the app’s connection, made to last', () => {
  test('passes on events and states, and follows topics on its client', async () => {
    const first = new FakeLink();
    const lasting = new LastingClient(asLink(first), {
      reach: async () => assert.fail('reached again'),
    });
    const events: string[] = [];
    const states: ClientState[] = [];
    lasting.on('event', ({ topic }) => events.push(topic));
    lasting.on('state', (state) => states.push(state));

    assert.deepEqual(await lasting.subscribe([IPC.jobUpdated]), [
      IPC.jobUpdated,
    ]);
    assert.deepEqual(first.followed, [IPC.jobUpdated]);
    first.tell(IPC.jobUpdated, {});
    first.go('reconnecting');
    first.go('connected');
    assert.deepEqual(events, [IPC.jobUpdated]);
    assert.deepEqual(states, ['reconnecting', 'connected']);
    assert.equal(lasting.welcome?.core, '1.4.0');
    first.answers['settings.get'] = { ok: 1 };
    assert.deepEqual(await lasting.call('settings.get'), { ok: 1 });
  });

  test('a client that gives up is replaced, following what it followed', async () => {
    const first = new FakeLink();
    const second = new FakeLink('1.5.0');
    const timers = new FakeTimers();
    let release: () => void = () => {};
    const reached = new Promise<void>((done) => {
      release = done;
    });
    let reaches = 0;
    const lasting = new LastingClient(asLink(first), {
      reach: async () => {
        reaches += 1;
        await reached;
        return asLink(second);
      },
      timers,
    });
    const states: ClientState[] = [];
    const events: string[] = [];
    lasting.on('state', (state) => states.push(state));
    lasting.on('event', ({ topic }) => events.push(topic));
    await lasting.subscribe([IPC.jobUpdated]);

    first.go('gone');
    assert.equal(lasting.state, 'reconnecting');
    assert.equal(reaches, 1);
    // Asked for while the new one is being made: followed on it too.
    await lasting.subscribe([IPC.toolJobUpdated]);
    // Nothing more from the client that gave up.
    first.tell(IPC.jobRemoved, 'x');
    release();
    await settle();

    assert.equal(lasting.state, 'connected');
    assert.deepEqual(states, ['reconnecting', 'connected']);
    assert.deepEqual(second.followed, [IPC.jobUpdated, IPC.toolJobUpdated]);
    assert.equal(lasting.welcome?.core, '1.5.0');
    second.tell(IPC.toolJobUpdated, {});
    assert.deepEqual(events, [IPC.toolJobUpdated]);
    assert.equal(reaches, 1);
  });

  test('tries again after a wait while no new connection can be made', async () => {
    const first = new FakeLink();
    const second = new FakeLink();
    const timers = new FakeTimers();
    let fails = 2;
    let reaches = 0;
    const log: string[] = [];
    const lasting = new LastingClient(asLink(first), {
      reach: async () => {
        reaches += 1;
        if (fails > 0) {
          fails -= 1;
          throw new Error('nothing there');
        }
        return asLink(second);
      },
      timers,
      log: (line) => log.push(line),
    });
    first.go('gone');
    await settle();
    assert.equal(reaches, 1);
    await timers.advance(999);
    assert.equal(reaches, 1);
    await timers.advance(1);
    assert.equal(reaches, 2);
    await timers.advance(1999);
    assert.equal(reaches, 2);
    await timers.advance(1);
    assert.equal(reaches, 3);
    assert.equal(lasting.state, 'connected');
    assert.match(log.join('\n'), /nothing there/);
  });

  test('a new connection that won’t follow the topics is still used', async () => {
    const first = new FakeLink();
    const second = new FakeLink();
    second.refuseTopics = true;
    const log: string[] = [];
    const lasting = new LastingClient(asLink(first), {
      reach: async () => asLink(second),
      log: (line) => log.push(line),
    });
    await lasting.subscribe([IPC.jobUpdated]);
    first.go('gone');
    await settle();
    assert.equal(lasting.state, 'connected');
    assert.match(log.join('\n'), /couldn't be followed again/);
  });

  test('closing it closes its client, and none is made again', async () => {
    const first = new FakeLink();
    let reaches = 0;
    const lasting = new LastingClient(asLink(first), {
      reach: async () => {
        reaches += 1;
        return asLink(new FakeLink());
      },
    });
    const states: ClientState[] = [];
    lasting.on('state', (state) => states.push(state));
    lasting.close();
    assert.equal(first.closed, true);
    assert.equal(lasting.state, 'gone');
    await settle();
    assert.equal(reaches, 0);
    assert.deepEqual(states, ['gone']);
    lasting.close();
    assert.deepEqual(states, ['gone']);
  });

  test('closed while a new one is being made, the new one is closed too', async () => {
    const first = new FakeLink();
    const second = new FakeLink();
    let release: () => void = () => {};
    const reached = new Promise<void>((done) => {
      release = done;
    });
    const lasting = new LastingClient(asLink(first), {
      reach: async () => {
        await reached;
        return asLink(second);
      },
    });
    first.go('gone');
    lasting.close();
    release();
    await settle();
    assert.equal(second.closed, true);
    assert.equal(lasting.state, 'gone');
  });

  test('closed while waiting to try again, it never tries', async () => {
    const first = new FakeLink();
    const timers = new FakeTimers();
    let reaches = 0;
    const lasting = new LastingClient(asLink(first), {
      reach: async () => {
        reaches += 1;
        throw new Error('nothing there');
      },
      timers,
    });
    first.go('gone');
    await settle();
    lasting.close();
    await timers.advance(REACH_AGAIN_MAX_SAFE);
    assert.equal(reaches, 1);
    assert.equal(timers.due.size, 0);
  });
});

/** A CoreLife over a fake connection, noting what it shows and starts. */
function lifeOf(options: { core?: string; carried?: string | null } = {}) {
  const link = new FakeLink(options.core ?? '1.4.0');
  const timers = new FakeTimers();
  const shown: (string | null)[] = [];
  let starts = 0;
  const life = new CoreLife({
    client: link as never,
    start: async () => {
      starts += 1;
      return true;
    },
    carried: options.carried === undefined ? '1.4.0' : options.carried,
    show: (away) => shown.push(away),
    timers,
  });
  return {
    link,
    timers,
    shown,
    life,
    starts: () => starts,
    restarts: () => link.said.filter(({ method }) => method === 'core.restart'),
  };
}

describe('while the core is away', () => {
  test('the pages are told, once, and told again when it is back', async () => {
    const t = lifeOf();
    t.life.start();
    assert.deepEqual(t.shown, []);
    t.link.go('reconnecting');
    assert.deepEqual(t.shown, [RECONNECTING]);
    assert.equal(t.life.away, RECONNECTING);
    t.link.go('connected');
    assert.deepEqual(t.shown, [RECONNECTING, null]);
    assert.equal(t.life.away, null);
  });

  test('a core is started once it has been away for 5 seconds', async () => {
    const t = lifeOf();
    t.life.start();
    t.link.go('reconnecting');
    await t.timers.advance(AWAY_BEFORE_START_MS - 1);
    assert.equal(t.starts(), 0);
    await t.timers.advance(1);
    assert.equal(t.starts(), 1);
    // Still away: again, after longer waits.
    await t.timers.advance(10_000 - 1);
    assert.equal(t.starts(), 1);
    await t.timers.advance(1);
    assert.equal(t.starts(), 2);
    await t.timers.advance(20_000);
    assert.equal(t.starts(), 3);
  });

  test('none is started when it comes back in time', async () => {
    const t = lifeOf();
    t.life.start();
    t.link.go('reconnecting');
    await t.timers.advance(AWAY_BEFORE_START_MS - 1);
    t.link.go('connected');
    await t.timers.advance(START_AGAIN_MAX_MS * 4);
    assert.equal(t.starts(), 0);
    // Away again later: the 5 seconds start afresh.
    t.link.go('reconnecting');
    await t.timers.advance(AWAY_BEFORE_START_MS);
    assert.equal(t.starts(), 1);
  });

  test('none is started once the app has stopped following it', async () => {
    const t = lifeOf();
    t.life.start();
    t.link.go('reconnecting');
    t.life.stop();
    await t.timers.advance(START_AGAIN_MAX_MS * 4);
    assert.equal(t.starts(), 0);
    assert.equal(t.timers.due.size, 0);
  });

  test('a connection closed by the app starts nothing', async () => {
    const t = lifeOf();
    t.life.start();
    t.link.go('gone');
    await t.timers.advance(START_AGAIN_MAX_MS * 4);
    assert.equal(t.starts(), 0);
  });

  test('pages that can’t be told don’t stop it', async () => {
    const link = new FakeLink();
    const timers = new FakeTimers();
    let starts = 0;
    const log: string[] = [];
    const life = new CoreLife({
      client: link as never,
      start: async () => {
        starts += 1;
        return true;
      },
      carried: '1.4.0',
      show: () => {
        throw new Error('no page');
      },
      timers,
      log: (line) => log.push(line),
    });
    life.start();
    link.go('reconnecting');
    await timers.advance(AWAY_BEFORE_START_MS);
    assert.equal(starts, 1);
    assert.match(log.join('\n'), /no page/);
  });

  test('a start that fails is noted and tried again later', async () => {
    const link = new FakeLink();
    const timers = new FakeTimers();
    let starts = 0;
    const log: string[] = [];
    const life = new CoreLife({
      client: link as never,
      start: async () => {
        starts += 1;
        throw new Error('no binary');
      },
      carried: '1.4.0',
      show: () => {},
      timers,
      log: (line) => log.push(line),
    });
    life.start();
    link.go('reconnecting');
    await timers.advance(AWAY_BEFORE_START_MS + 10_000);
    assert.equal(starts, 2);
    assert.match(log.join('\n'), /no binary/);
  });
});

describe('an older core', () => {
  test('is asked to restart once it is idle', async () => {
    const t = lifeOf({ core: '1.3.0' });
    t.life.start();
    await settle();
    assert.deepEqual(t.restarts(), [
      { method: 'core.restart', params: { whenIdle: true } },
    ]);
  });

  test('is asked once, however often it is reached', async () => {
    const t = lifeOf({ core: '1.3.0' });
    t.life.start();
    t.link.go('reconnecting');
    t.link.go('connected');
    await settle();
    assert.equal(t.restarts().length, 1);
    // A new version of an old core is asked anew.
    t.link.go('reconnecting');
    t.link.welcome = { core: '1.3.1' };
    t.link.go('connected');
    await settle();
    assert.equal(t.restarts().length, 2);
  });

  test('the same or a newer core is never asked', async () => {
    for (const core of ['1.4.0', '1.5.0', 'unknown']) {
      const t = lifeOf({ core });
      t.life.start();
      await settle();
      assert.deepEqual(t.restarts(), [], core);
    }
    const t = lifeOf({ core: '1.3.0', carried: null });
    t.life.start();
    await settle();
    assert.deepEqual(t.restarts(), []);
  });

  test('a refused restart is noted, not tried again', async () => {
    const t = lifeOf({ core: '1.3.0' });
    const log: string[] = [];
    const life = new CoreLife({
      client: t.link as never,
      start: async () => false,
      carried: '1.4.0',
      show: () => {},
      timers: t.timers,
      log: (line) => log.push(line),
    });
    t.link.answers['core.restart'] = {
      stopping: false,
      message: '2 jobs will be stopped',
      jobs: [],
    };
    life.start();
    await settle();
    t.link.go('reconnecting');
    t.link.go('connected');
    await settle();
    assert.equal(t.restarts().length, 1);
    assert.match(log.join('\n'), /won't restart yet/);
  });
});

describe('against the released core', () => {
  let root: string;
  let willQuit: ((hold: () => void) => void) | undefined;
  const exits: number[] = [];
  const clients: { close(): void }[] = [];
  let main: CoreMain;

  before(() => {
    // Reached through no link, as on a Mac, where the temporary folder is.
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-life-')));
    builtCore();
    main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
  });

  after(async () => {
    for (const client of clients) client.close();
    if (willQuit) {
      willQuit(() => {});
      for (let i = 0; i < 100 && exits.length === 0; i += 1) {
        await new Promise((done) => setTimeout(done, 50));
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  const runIt = () => {
    const { composeCore } = builtCore();
    void main.runCore({
      host: {
        packaged: false,
        getPath: (name) => path.join(root, name === 'logs' ? 'logs' : 'data'),
        moveProfile: () => {},
        stayOutOfDock: () => {},
        // macOS never asks these to open anything.
        onOpen: () => {},
        onActive: () => {},
        whenReady: async () => {},
        onWillQuit: (listener) => {
          willQuit = listener;
        },
        exit: (code) => exits.push(code),
      },
      compose: (options) =>
        composeCore({
          ...options,
          tempDir: path.join(root, 'temp'),
          feed: null,
          env: {},
        }),
      electron: () => fakeElectron(path.join(root, 'home')),
      tools: oneTool,
      openLog: () => ({ write: () => {}, close: () => {} }),
      route: () => {},
      life: null,
      bundle: null,
    });
  };

  test('the copy of its state follows it through the lasting connection, and the core carries on after', async () => {
    const uid = process.getuid?.() ?? 0;
    const file = coreSocketPath(path.join(root, 'data'), tmpdir(), uid)!;
    const reach = () =>
      reachCore({
        file,
        uid,
        packaged: false,
        version: '2.0.0',
        start: runIt,
        verifyServer: () => true,
        appSecret: async () => assert.fail('opened the Keychain'),
      });
    const lasting = new LastingClient(await reach(), { reach });
    clients.push(lasting);
    const log: string[] = [];
    const mirror = new CoreMirror(lasting, { log: (line) => log.push(line) });
    await mirror.start();
    assert.deepEqual(log, []);
    assert.equal(mirror.mayRun(), true);

    // The core's version is the one the app carries: nothing is asked.
    const schema: unknown = JSON.parse(
      readFileSync(path.join(builtCoreDir, CORE_API_FILE), 'utf8'),
    );
    assert.equal(lasting.welcome?.core, carriedVersion(schema));
    const shown: (string | null)[] = [];
    const life = new CoreLife({
      client: lasting,
      start: async () => assert.fail('started a core'),
      carried: carriedVersion(schema),
      show: (away) => shown.push(away),
    });
    life.start();
    await settle();
    assert.deepEqual(shown, []);

    // The app goes: its connection closes, the core still answers.
    life.stop();
    mirror.stop();
    lasting.close();
    const again = await reach();
    clients.push(again);
    assert.equal(again.state, 'connected');
    assert.equal(
      typeof ((await again.call('settings.get')) as { downloadDir: unknown })
        .downloadDir,
      'string',
    );
  });
});
