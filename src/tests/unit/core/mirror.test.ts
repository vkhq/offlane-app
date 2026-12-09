// SPDX-License-Identifier: GPL-3.0-or-later
// The app's copy of the core's state: filled from the core's lists, kept
// current by its events, asked for afresh after the core is lost or says the
// app fell behind, and never trusted while it may be stale. Driven by a fake
// client that tells of events and settles answers as the real one does, and
// then against the released core itself, over a real socket.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import type { CoreClient, CoreEvent } from 'offlane-core/client';
import { ENGINE_DOWNLOADS_IPC } from 'offlane-core/shared/engineDownloads';
import { ENGINE_IPC } from 'offlane-core/shared/engines';
import { MAC_IPC } from 'offlane-core/shared/helper/reasons';
import { IPC } from 'offlane-core/shared/ipc';
import type { Topic } from 'offlane-core/shared/core/topics';
import type { CoreMain } from '../../../main/core';
import { coreSocketPath, reachCore } from '../../../main/core/connect';
import {
  CoreMirror,
  MAC_REFRESH_GAP_MS,
  type MirrorClient,
  type MirrorClientState,
  type MirrorListeners,
  type MirrorPart,
  type MirrorTimers,
  MIRROR_TOPICS,
  RETRY_MAX_MS,
  RETRY_MIN_MS,
} from '../../../main/core/mirror';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

// The core's own client is what the app gives the mirror.
const _fits: (client: CoreClient) => MirrorClient = (client) => client;
void _fits;

/** Lets every answer and queued event be taken. */
const settle = () => new Promise<void>((done) => setImmediate(done));

const toolJob = (id: string, createdAt: number, progress: number | null = 0) =>
  ({
    id,
    toolId: 'test-tool',
    input: `${id}.mov`,
    status: 'running',
    progress,
    outputs: [],
    createdAt,
  }) as const;

const download = (id: string, createdAt: number) => ({
  id,
  url: `https://example.com/${id}`,
  status: 'downloading',
  createdAt,
  updatedAt: createdAt,
  attempts: 0,
});

/** The core's answers to each list, as a fresh copy for each call. */
const answersOf = (over: Record<string, unknown> = {}) => ({
  'jobs.list': [toolJob('t2', 20), toolJob('t1', 10)],
  'dl.list': [download('d1', 5)],
  'toolkits.list': [{ id: 'media', installed: null }],
  'engines.view': { transcribe: [] },
  'engines.downloads': { parts: [] },
  'mac.view': { status: 'known' },
  'settings.get': { downloadDir: '/Downloads', maxConcurrent: 2 },
  'settings.update': { downloadDir: '/Downloads', maxConcurrent: 3 },
  'mac.refresh': null,
  ...over,
});

type Held = { resolve: (value: unknown) => void; reject: (e: Error) => void };

/**
 * A client as the mirror sees the core's: events are told the moment they
 * are read, and an answer settles its promise, which the caller hears a
 * moment later.
 */
class FakeClient implements MirrorClient {
  state: MirrorClientState = 'connected';
  answers: Record<string, unknown> = answersOf();
  readonly said: { method: string; params: unknown }[] = [];
  /** Methods whose answers wait until let go. */
  readonly hold = new Set<string>();
  readonly held = new Map<string, Held[]>();
  /** Methods that fail. */
  readonly failing = new Set<string>();
  private readonly listeners = {
    event: new Set<MirrorListeners['event']>(),
    state: new Set<MirrorListeners['state']>(),
  };

  call(method: string, params?: unknown): Promise<unknown> {
    this.said.push({ method, params });
    if (this.state !== 'connected') {
      return Promise.reject(new Error('unavailable'));
    }
    if (this.failing.has(method)) {
      return Promise.reject(new Error(`${method} failed`));
    }
    if (this.hold.has(method)) {
      return new Promise((resolve, reject) => {
        const list = this.held.get(method) ?? [];
        list.push({ resolve, reject });
        this.held.set(method, list);
      });
    }
    return Promise.resolve(structuredClone(this.answers[method]));
  }

  /** Lets the oldest held answer to `method` go, with what it would say. */
  letGo(method: string, answer: unknown = this.answers[method]): void {
    const next = this.held.get(method)?.shift();
    assert.ok(next, `no answer to ${method} is held`);
    next.resolve(structuredClone(answer));
  }

  async subscribe(topics: readonly Topic[]): Promise<Topic[]> {
    this.said.push({ method: 'subscribe', params: topics });
    if (this.state !== 'connected') throw new Error('unavailable');
    return [...topics];
  }

  on<K extends keyof MirrorListeners>(
    name: K,
    listener: MirrorListeners[K],
  ): () => void {
    const set = this.listeners[name] as Set<MirrorListeners[K]>;
    set.add(listener);
    return () => set.delete(listener);
  }

  emit(topic: string, data: unknown): void {
    const event: CoreEvent = { topic, data };
    for (const listener of this.listeners.event) listener(event);
  }

  setState(state: MirrorClientState): void {
    this.state = state;
    for (const listener of this.listeners.state) listener(state);
  }

  /** The methods asked, in order, without subscribe. */
  methods(): string[] {
    return this.said
      .map(({ method }) => method)
      .filter((m) => m !== 'subscribe');
  }

  get listening(): number {
    return this.listeners.event.size + this.listeners.state.size;
  }
}

/** Timers run by hand, with a clock of their own. */
class FakeTimers implements MirrorTimers {
  at = 1_000_000;
  readonly waiting: { run: () => void; due: number; ms: number }[] = [];
  set(run: () => void, ms: number) {
    const timer = { run, due: this.at + ms, ms };
    this.waiting.push(timer);
    return timer;
  }
  clear(timer: unknown) {
    const index = this.waiting.indexOf(timer as (typeof this.waiting)[0]);
    if (index >= 0) this.waiting.splice(index, 1);
  }
  now() {
    return this.at;
  }
  /** Runs the next timer, moving the clock to it. */
  next(): number {
    const timer = this.waiting.shift();
    assert.ok(timer, 'no timer is waiting');
    this.at = timer.due;
    timer.run();
    return timer.ms;
  }
}

const made = (over: { log?: string[] } = {}) => {
  const client = new FakeClient();
  const timers = new FakeTimers();
  const told: MirrorPart[] = [];
  const mirror = new CoreMirror(client, {
    timers,
    log: (line) => over.log?.push(line),
  });
  mirror.onChange((part) => told.push(part));
  return { client, timers, mirror, told };
};

describe('filling the copy', () => {
  test('follows the topics first, then reads every part, and is then fresh', async () => {
    const { client, mirror, told } = made();
    assert.equal(mirror.fresh, false);
    assert.equal(mirror.mayRun(), false);
    await mirror.start();
    assert.equal(client.said[0].method, 'subscribe');
    assert.deepEqual(client.said[0].params, MIRROR_TOPICS);
    assert.deepEqual(client.methods().sort(), [
      'dl.list',
      'engines.downloads',
      'engines.view',
      'jobs.list',
      'mac.view',
      'settings.get',
      'toolkits.list',
    ]);
    assert.equal(mirror.fresh, true);
    assert.equal(mirror.mayRun(), true);
    assert.equal(told.at(-1), 'fresh');
    // Oldest first, as the core's own lists are.
    assert.deepEqual(
      mirror.tools.list().map(({ id }) => id),
      ['t1', 't2'],
    );
    assert.equal(mirror.tools.get('t2')?.input, 't2.mov');
    assert.deepEqual(
      mirror.downloads.list().map(({ id }) => id),
      ['d1'],
    );
    assert.deepEqual(mirror.toolkits(), [{ id: 'media', installed: null }]);
    assert.deepEqual(mirror.engines(), { transcribe: [] });
    assert.deepEqual(mirror.engineDownloads(), { parts: [] });
    assert.deepEqual(mirror.mac(), { status: 'known' });
    assert.equal(mirror.settings()?.maxConcurrent, 2);
  });

  test('before the first answer, lists are empty and the rest is unknown', () => {
    const { mirror } = made();
    assert.deepEqual(mirror.tools.list(), []);
    assert.deepEqual(mirror.downloads.list(), []);
    assert.deepEqual(mirror.toolkits(), []);
    assert.equal(mirror.engines(), null);
    assert.equal(mirror.mac(), null);
    assert.equal(mirror.settings(), null);
  });

  test('answers that aren’t what they should be are not kept', async () => {
    const { client, mirror } = made();
    client.answers = answersOf({
      'jobs.list': [{ id: '' }, { id: 7 }, null, 'x', toolJob('ok', 1)],
      'toolkits.list': { not: 'a list' },
      'mac.view': ['a list'],
      'settings.get': 'words',
    });
    await mirror.start();
    assert.deepEqual(
      mirror.tools.list().map(({ id }) => id),
      ['ok'],
    );
    assert.deepEqual(mirror.toolkits(), []);
    assert.equal(mirror.mac(), null);
    assert.equal(mirror.settings(), null);
  });

  test('starting twice follows the core once', async () => {
    const { client, mirror } = made();
    await mirror.start();
    await mirror.start();
    assert.equal(client.listening, 2);
  });
});

describe('events keep it current', () => {
  test('each topic changes its part, and says so', async () => {
    const { client, mirror, told } = made();
    await mirror.start();
    told.length = 0;
    client.emit(IPC.toolJobUpdated, toolJob('t3', 30, 50));
    client.emit(IPC.toolJobUpdated, toolJob('t1', 10, 90));
    client.emit(IPC.toolJobRemoved, 't2');
    client.emit(IPC.jobUpdated, download('d2', 6));
    client.emit(IPC.jobRemoved, 'd1');
    client.emit(IPC.toolkitsChanged, [{ id: 'media', installed: {} }]);
    client.emit(ENGINE_IPC.changed, { translate: [] });
    client.emit(ENGINE_DOWNLOADS_IPC.changed, { parts: [1] });
    client.emit(MAC_IPC.changed, { status: 'checking' });
    await settle();
    assert.deepEqual(
      mirror.tools.list().map(({ id, progress }) => [id, progress]),
      [
        ['t1', 90],
        ['t3', 50],
      ],
    );
    assert.deepEqual(
      mirror.downloads.list().map(({ id }) => id),
      ['d2'],
    );
    assert.deepEqual(mirror.toolkits(), [{ id: 'media', installed: {} }]);
    assert.deepEqual(mirror.engines(), { translate: [] });
    assert.deepEqual(mirror.engineDownloads(), { parts: [1] });
    assert.deepEqual(mirror.mac(), { status: 'checking' });
    assert.deepEqual(told, [
      'tools',
      'tools',
      'tools',
      'downloads',
      'downloads',
      'toolkits',
      'engines',
      'engineDownloads',
      'mac',
    ]);
    assert.equal(mirror.fresh, true);
  });

  test('events that aren’t what their topic carries change nothing', async () => {
    const { client, mirror, told } = made();
    await mirror.start();
    const before = {
      tools: mirror.tools.list(),
      downloads: mirror.downloads.list(),
      toolkits: mirror.toolkits(),
      mac: mirror.mac(),
    };
    told.length = 0;
    client.emit(IPC.toolJobUpdated, { progress: 3 });
    client.emit(IPC.toolJobUpdated, { id: 'x'.repeat(65) });
    client.emit(IPC.toolJobUpdated, null);
    client.emit(IPC.toolJobRemoved, 7);
    client.emit(IPC.toolJobRemoved, 'not-here');
    client.emit(IPC.jobUpdated, 'd9');
    client.emit(IPC.jobRemoved, { id: 'd1' });
    client.emit(IPC.toolkitsChanged, { id: 'media' });
    client.emit(ENGINE_IPC.changed, null);
    client.emit(ENGINE_DOWNLOADS_IPC.changed, []);
    client.emit(MAC_IPC.changed, 'known');
    client.emit('sessions:changed', null);
    client.emit('launcher:results', { rows: [] });
    await settle();
    assert.deepEqual(told, []);
    assert.deepEqual(mirror.tools.list(), before.tools);
    assert.deepEqual(mirror.downloads.list(), before.downloads);
    assert.deepEqual(mirror.toolkits(), before.toolkits);
    assert.deepEqual(mirror.mac(), before.mac);
  });

  test('an event sent after a list’s answer is kept, though both come together', async () => {
    const { client, mirror } = made();
    client.hold.add('jobs.list');
    const started = mirror.start();
    await settle();
    // The answer, then an event the core sent after it, read in one go.
    client.letGo('jobs.list', [toolJob('t1', 10, 20)]);
    client.emit(IPC.toolJobUpdated, toolJob('t1', 10, 60));
    await started;
    await settle();
    assert.equal(mirror.tools.get('t1')?.progress, 60);
  });

  test('an event sent before a list’s answer is replaced by it', async () => {
    const { client, mirror } = made();
    client.hold.add('jobs.list');
    const started = mirror.start();
    await settle();
    client.emit(IPC.toolJobUpdated, toolJob('t1', 10, 20));
    client.emit(IPC.toolJobUpdated, toolJob('gone', 5, 20));
    await settle();
    client.letGo('jobs.list', [toolJob('t1', 10, 70)]);
    await started;
    assert.deepEqual(
      mirror.tools.list().map(({ id, progress }) => [id, progress]),
      [['t1', 70]],
    );
  });

  test('a listener that fails keeps the others told', async () => {
    const log: string[] = [];
    const { client, mirror, told } = made({ log });
    mirror.onChange(() => {
      throw new Error('boom');
    });
    let second = 0;
    mirror.onChange(() => (second += 1));
    await mirror.start();
    told.length = 0;
    second = 0;
    client.emit(IPC.toolJobRemoved, 't1');
    await settle();
    assert.deepEqual(told, ['tools']);
    assert.equal(second, 1);
    assert.ok(log.some((line) => line.includes('boom')));
  });

  test('a listener taken away is told no more', async () => {
    const { client, mirror } = made();
    let heard = 0;
    const stop = mirror.onChange(() => (heard += 1));
    await mirror.start();
    stop();
    heard = 0;
    client.emit(IPC.toolJobRemoved, 't1');
    await settle();
    assert.equal(heard, 0);
  });
});

describe('when the core is lost and reached again', () => {
  test('the last copy is still read, but not trusted, until it is read afresh', async () => {
    const { client, mirror, told } = made();
    await mirror.start();
    told.length = 0;
    client.setState('reconnecting');
    assert.equal(mirror.fresh, false);
    assert.equal(mirror.mayRun(), false);
    assert.deepEqual(told, ['fresh']);
    assert.deepEqual(
      mirror.tools.list().map(({ id }) => id),
      ['t1', 't2'],
    );
    assert.equal(mirror.settings()?.maxConcurrent, 2);

    // The core is back, with other work.
    client.answers = answersOf({
      'jobs.list': [toolJob('t9', 90)],
      'dl.list': [],
      'settings.get': { downloadDir: '/Elsewhere', maxConcurrent: 1 },
    });
    client.said.length = 0;
    client.hold.add('settings.get');
    client.setState('connected');
    await settle();
    // Asked afresh, and not trusted until every part has come.
    assert.equal(client.said[0].method, 'subscribe');
    assert.equal(client.methods().length, 7);
    assert.deepEqual(
      mirror.tools.list().map(({ id }) => id),
      ['t9'],
    );
    assert.equal(mirror.mayRun(), false);
    client.letGo('settings.get');
    await settle();
    assert.equal(mirror.mayRun(), true);
    assert.deepEqual(mirror.downloads.list(), []);
    assert.equal(mirror.settings()?.downloadDir, '/Elsewhere');
  });

  test('a refresh overtaken by the core going changes nothing, and leaves it stale', async () => {
    const { client, mirror } = made();
    client.hold.add('jobs.list');
    const started = mirror.start();
    await settle();
    client.setState('reconnecting');
    client.letGo('jobs.list', [toolJob('old', 1)]);
    await started;
    await settle();
    assert.deepEqual(mirror.tools.list(), []);
    assert.equal(mirror.fresh, false);
  });

  test('an older refresh answering after a newer one changes nothing', async () => {
    const { client, mirror } = made();
    client.hold.add('jobs.list');
    const first = mirror.start();
    await settle();
    client.setState('reconnecting');
    client.setState('connected');
    await settle();
    // The newer refresh answers first, then the older one, late.
    client.held.get('jobs.list')?.reverse();
    client.letGo('jobs.list', [toolJob('new', 2)]);
    await settle();
    client.letGo('jobs.list', [toolJob('old', 1)]);
    await first;
    await settle();
    assert.deepEqual(
      mirror.tools.list().map(({ id }) => id),
      ['new'],
    );
    assert.equal(mirror.fresh, true);
  });

  test('told it fell behind, it reads everything afresh, and is stale until then', async () => {
    const { client, mirror } = made();
    await mirror.start();
    client.said.length = 0;
    client.hold.add('dl.list');
    client.answers = answersOf({ 'jobs.list': [toolJob('t5', 50)] });
    client.emit('lagged', { dropped: 12 });
    await settle();
    assert.equal(mirror.mayRun(), false);
    assert.equal(client.methods().length, 7);
    client.letGo('dl.list');
    await settle();
    assert.equal(mirror.mayRun(), true);
    assert.deepEqual(
      mirror.tools.list().map(({ id }) => id),
      ['t5'],
    );
  });

  test('gone for good, it stays stale and asks nothing more', async () => {
    const { client, mirror, timers } = made();
    await mirror.start();
    client.said.length = 0;
    client.setState('gone');
    await settle();
    assert.equal(mirror.mayRun(), false);
    assert.deepEqual(client.said, []);
    assert.equal(timers.waiting.length, 0);
  });
});

describe('when the core can’t be read', () => {
  test('it stays stale and asks again later, waiting longer each time', async () => {
    const log: string[] = [];
    const { client, mirror, timers } = made({ log });
    client.failing.add('engines.view');
    await mirror.start();
    assert.equal(mirror.mayRun(), false);
    // What did come is kept, for reading.
    assert.equal(mirror.tools.list().length, 2);
    assert.ok(log.some((line) => line.includes('engines.view failed')));
    const waits: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      waits.push(timers.next());
      await settle();
    }
    assert.deepEqual(waits, [
      RETRY_MIN_MS,
      2000,
      4000,
      8000,
      16_000,
      RETRY_MAX_MS,
      RETRY_MAX_MS,
    ]);
    client.failing.clear();
    timers.next();
    await settle();
    assert.equal(mirror.mayRun(), true);
    assert.equal(timers.waiting.length, 0);
  });

  test('the core going cancels the wait; reaching it again asks at once', async () => {
    const { client, mirror, timers } = made();
    client.failing.add('mac.view');
    await mirror.start();
    assert.equal(timers.waiting.length, 1);
    client.setState('reconnecting');
    assert.equal(timers.waiting.length, 0);
    client.failing.clear();
    client.setState('connected');
    await settle();
    assert.equal(mirror.mayRun(), true);
  });

  test('a failed subscription leaves it stale, and is asked again', async () => {
    const { client, mirror, timers } = made();
    client.subscribe = async () => {
      throw new Error('refused');
    };
    await mirror.start();
    assert.equal(mirror.fresh, false);
    assert.deepEqual(client.methods(), []);
    assert.equal(timers.waiting.length, 1);
  });
});

describe('what the app asks of the core through it', () => {
  test('settings show the core’s answer to a change', async () => {
    const { client, mirror, told } = made();
    await mirror.start();
    told.length = 0;
    const answer = await mirror.updateSettings({ maxConcurrent: 3 });
    assert.equal(answer.maxConcurrent, 3);
    assert.equal(mirror.settings()?.maxConcurrent, 3);
    assert.deepEqual(told, ['settings']);
    assert.deepEqual(client.said.at(-1), {
      method: 'settings.update',
      params: { maxConcurrent: 3 },
    });
  });

  test('a change the core refuses leaves the settings as they were', async () => {
    const { client, mirror } = made();
    await mirror.start();
    client.failing.add('settings.update');
    await assert.rejects(mirror.updateSettings({ maxConcurrent: 99 }));
    assert.equal(mirror.settings()?.maxConcurrent, 2);
  });

  test('focus asks the core to look at this Mac again, at most once a minute', async () => {
    const { client, mirror, timers } = made();
    await mirror.start();
    const asked = () =>
      client.said.filter(({ method }) => method === 'mac.refresh').length;
    mirror.windowFocused();
    mirror.windowFocused();
    assert.equal(asked(), 1);
    timers.at += MAC_REFRESH_GAP_MS - 1;
    mirror.windowFocused();
    assert.equal(asked(), 1);
    timers.at += 1;
    mirror.windowFocused();
    assert.equal(asked(), 2);
  });

  test('focus while the core is away asks nothing', async () => {
    const { client, mirror } = made();
    await mirror.start();
    client.setState('reconnecting');
    mirror.windowFocused();
    assert.ok(!client.said.some(({ method }) => method === 'mac.refresh'));
  });

  test('a refused look at this Mac is written down, never left unhandled', async () => {
    const log: string[] = [];
    const { client, mirror } = made({ log });
    await mirror.start();
    client.failing.add('mac.refresh');
    mirror.windowFocused();
    await settle();
    assert.ok(log.some((line) => line.includes('mac.refresh failed')));
  });
});

describe('stopping', () => {
  test('stops following the core, keeps the copy, and trusts it no more', async () => {
    const { client, mirror, timers } = made();
    await mirror.start();
    mirror.stop();
    assert.equal(client.listening, 0);
    assert.equal(mirror.mayRun(), false);
    assert.equal(mirror.tools.list().length, 2);
    mirror.windowFocused();
    assert.ok(!client.said.some(({ method }) => method === 'mac.refresh'));
    await mirror.start();
    assert.equal(client.listening, 0);
    assert.equal(timers.waiting.length, 0);
  });

  test('an event already read when it stops is not kept', async () => {
    const { client, mirror } = made();
    await mirror.start();
    client.emit(IPC.toolJobRemoved, 't1');
    mirror.stop();
    await settle();
    assert.equal(mirror.tools.list().length, 2);
  });

  test('a pending retry is cancelled', async () => {
    const { client, mirror, timers } = made();
    client.failing.add('toolkits.list');
    await mirror.start();
    assert.equal(timers.waiting.length, 1);
    mirror.stop();
    assert.equal(timers.waiting.length, 0);
  });
});

describe('against the released core', () => {
  let root: string;
  let willQuit: ((hold: () => void) => void) | undefined;
  const exits: number[] = [];
  let client: CoreClient | undefined;
  let main: CoreMain;

  before(() => {
    // Reached through no link, as on a Mac, where the temporary folder is.
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-mirror-')));
    // Loaded after builtCore(), which gives the core's own requires of
    // Electron an empty module.
    builtCore();
    main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
  });

  after(async () => {
    client?.close();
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

  test('fills every part from the core’s own methods and follows its topics', async () => {
    const uid = process.getuid?.() ?? 0;
    const data = path.join(root, 'data');
    client = await reachCore({
      file: coreSocketPath(data, tmpdir(), uid)!,
      uid,
      packaged: false,
      version: '2.0.0',
      start: runIt,
      verifyServer: () => true,
      appSecret: async () => assert.fail('opened the Keychain'),
    });
    const log: string[] = [];
    const mirror = new CoreMirror(client, { log: (line) => log.push(line) });
    await mirror.start();
    assert.deepEqual(log, []);
    assert.equal(mirror.mayRun(), true);
    assert.deepEqual(mirror.tools.list(), []);
    assert.deepEqual(mirror.downloads.list(), []);
    assert.ok(Array.isArray(mirror.toolkits()));
    assert.notEqual(mirror.engines(), null);
    assert.notEqual(mirror.engineDownloads(), null);
    assert.notEqual(mirror.mac(), null);
    assert.equal(typeof mirror.settings()?.downloadDir, 'string');
    for (const topic of MIRROR_TOPICS) {
      assert.ok(client.topics.includes(topic), topic);
    }

    const onboarded = mirror.settings()?.toolkitsOnboarded;
    await mirror.updateSettings({ toolkitsOnboarded: !onboarded });
    assert.equal(mirror.settings()?.toolkitsOnboarded, !onboarded);
    assert.equal(
      ((await client.call('settings.get')) as { toolkitsOnboarded: boolean })
        .toolkitsOnboarded,
      !onboarded,
    );

    mirror.windowFocused();
    await settle();
    assert.deepEqual(log, []);
    mirror.stop();
  });
});
