import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import type { Core } from 'offlane-core/dist/core.js';
import {
  LAUNCHER_PAGE_METHODS,
  LAUNCHER_PAGE_SCREEN,
  LAUNCHER_SETTINGS_METHODS,
  LAUNCHER_SETTINGS_SCREEN,
  acting,
  registerLauncherIpc,
  registerLauncherSettingsIpc,
} from '../../../main/launcher/ipc';
import type { PanelHandle } from '../../../main/launcher/screen/window';
import { launcherTopicNames } from 'offlane-core/shared/core/launcherApi';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import {
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
} from 'offlane-core/shared/launcher/types';
import { builtCore, fakeElectron, oneTool } from '../builtCore';

const launcherOrigin = 'app://launcher/';
const appOrigin = 'app://offlane/';

type Listener = (event: unknown, ...args: unknown[]) => unknown;

/** An ipcMain that keeps each handler, and a page at `url` that can
 *  invoke them or send to them. */
function fakeIpc() {
  const handlers = new Map<string, Listener>();
  const listeners = new Map<string, Listener>();
  const ipcMain = {
    handle: (channel: string, fn: Listener) => {
      if (handlers.has(channel) || listeners.has(channel)) {
        throw new Error(`Twice: ${channel}`);
      }
      handlers.set(channel, fn);
    },
    on: (channel: string, fn: Listener) => {
      if (handlers.has(channel) || listeners.has(channel)) {
        throw new Error(`Twice: ${channel}`);
      }
      listeners.set(channel, fn);
      return ipcMain;
    },
  };
  const event = (url: string) => ({
    senderFrame: { url },
    sender: { id: 7 },
  });
  const invoke = (channel: string, url: string, ...args: unknown[]) => {
    const fn = handlers.get(channel);
    if (!fn) throw new Error(`No handler: ${channel}`);
    return fn(event(url), ...args) as Promise<unknown>;
  };
  const send = (channel: string, url: string, ...args: unknown[]) => {
    const fn = listeners.get(channel);
    if (!fn) throw new Error(`No listener: ${channel}`);
    fn(event(url), ...args);
  };
  return { ipcMain, handlers, listeners, invoke, send };
}

/** Lets what a one-way message started finish. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

type Calls = { name: string; args: unknown[] }[];

/**
 * Stands in for the launcher's service inside the core the app ships: its
 * methods, with their checks of what the page sent, are the core's own, but
 * what they call answers with something plain and is kept, in order.
 */
function standIn(service: object, calls: Calls): void {
  const answer =
    (name: string, value: unknown = undefined) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      return typeof value === 'function' ? value(...args) : value;
    };
  const acted = (value: unknown) => ({
    value,
    effects: [{ kind: 'toast', text: 'Done' }],
  });
  const state = { enabled: true };
  Object.assign(service, {
    state: answer('state', { ready: ['compress-video'] }),
    search: answer('search', (request: { requestId: number }) => ({
      requestId: request.requestId,
      items: [],
    })),
    cancelSearch: answer('cancelSearch'),
    searched: answer('searched'),
    viewSearch: answer('viewSearch', async () => []),
    holdFiles: answer('holdFiles', async () => null),
    run: answer('run', async () => acted({ kind: 'done', hide: true })),
    dragOut: answer('dragOut', () => ({
      value: undefined,
      effects: [{ kind: 'dragOut', files: ['/Users/someone/a.mp4'] }],
    })),
  });
  const { settings } = service as { settings: object };
  Object.assign(settings, {
    state: answer('settings.state', state),
    removePin: answer('settings.removePin', state),
    requestPermission: answer('settings.requestPermission', async () =>
      acted(undefined),
    ),
  });
}

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
const calls: Calls = [];
let core: Core;

before(() => {
  // The release the app is built with, composed as main composes it.
  core = builtCore().composeCore({
    dataRoot: path.join(root, 'data'),
    isPackaged: false,
    target: 'mac-arm64',
    electron: fakeElectron(path.join(root, 'home')),
    tools: oneTool(),
    launcher: true,
    pageOpen: () => true,
    tempDir: path.join(root, 'temp'),
    feed: null,
    env: {},
  });
  assert.ok(core.launcher);
  standIn(core.launcher.service, calls);
});

after(async () => {
  await core.shutdown();
  rmSync(root, { recursive: true, force: true });
});

function wired() {
  const ipc = fakeIpc();
  calls.length = 0;
  const { registry } = core;
  const screen: string[] = [];
  const carried: Effect[][] = [];
  const carryOut = async (effects: Effect[]) => {
    carried.push(effects);
    // What the screen did happens before the page is answered.
    calls.push({ name: 'carryOut', args: [effects] });
    return true;
  };
  const panel = {
    hide: async () => void screen.push('hide'),
    droppedOn: () => {
      screen.push('droppedOn');
      calls.push({ name: 'droppedOn', args: [] });
    },
    keepOpen: (on: boolean) => void screen.push(`keepOpen:${on}`),
    sizeMenu: () => void screen.push('sizeMenu'),
    showMenu: () => void screen.push('showMenu'),
    ready: () => void screen.push('ready'),
    painted: () => void screen.push('painted'),
  } as unknown as PanelHandle;
  registerLauncherIpc({
    ipcMain: ipc.ipcMain as never,
    registry,
    panel,
    carryOut,
    launcherOrigin,
    recordHotkey: (on) => void screen.push(`record:${on}`),
  });
  registerLauncherSettingsIpc({
    ipcMain: ipc.ipcMain as never,
    registry,
    appOrigin,
    carryOut,
    startRecording: () => void screen.push('startRecording'),
    stopRecording: () => void screen.push('stopRecording'),
    openLoginItems: async () => void screen.push('openLoginItems'),
  });
  return { ...ipc, calls, registry, screen, carried };
}

/** What main sends the launcher page, rather than hears from it: the
 *  service's topics, and the panel's own notices. */
const toPage = new Set<string>([
  ...launcherTopicNames,
  LAUNCHER_IPC.shown,
  LAUNCHER_IPC.willHide,
  LAUNCHER_IPC.keptOpen,
  LAUNCHER_IPC.pill,
]);

describe('carrying out what a call decided', () => {
  test('is done before the call is answered, and a failure answers nothing', async () => {
    const order: string[] = [];
    const act = acting(async (effects) => {
      order.push(`carried:${effects.length}`);
      return true;
    });
    const value = await act(
      Promise.resolve({ value: 'answer', effects: [{ kind: 'hide' }] }),
    ).then((answer) => {
      order.push('answered');
      return answer;
    });
    assert.equal(value, 'answer');
    assert.deepEqual(order, ['carried:1', 'answered']);
    const failing = acting(async () => {
      throw new Error('The screen is gone');
    });
    await assert.rejects(
      failing({ value: 'never', effects: [] }),
      /The screen is gone/,
    );
  });
});

describe('the launcher’s channels', () => {
  let w: ReturnType<typeof wired>;
  beforeEach(() => {
    w = wired();
  });

  test('each channel the page sends is a method or the screen’s, not both', () => {
    const fromPage = Object.values(LAUNCHER_IPC).filter(
      (channel) => !toPage.has(channel),
    );
    const methods = Object.keys(LAUNCHER_PAGE_METHODS);
    for (const channel of fromPage) {
      const isMethod = methods.includes(channel);
      const isScreen = LAUNCHER_PAGE_SCREEN.includes(channel);
      assert.ok(isMethod !== isScreen, channel);
    }
    assert.deepEqual(
      [...methods, ...LAUNCHER_PAGE_SCREEN].sort(),
      [...fromPage].sort(),
    );
  });

  test('each of Settings › Launcher’s is a method or the app’s, not both', () => {
    assert.deepEqual(
      [
        ...Object.keys(LAUNCHER_SETTINGS_METHODS),
        ...LAUNCHER_SETTINGS_SCREEN,
      ].sort(),
      Object.values(LAUNCHER_SETTINGS_IPC).sort(),
    );
  });

  test('every channel is registered once, and only those', () => {
    const registered = [...w.handlers.keys(), ...w.listeners.keys()].sort();
    const expected = [
      ...Object.values(LAUNCHER_IPC).filter((channel) => !toPage.has(channel)),
      ...Object.values(LAUNCHER_SETTINGS_IPC),
    ].sort();
    assert.deepEqual(registered, expected);
  });

  test('each channel’s method is in the registry', () => {
    for (const method of [
      ...Object.values(LAUNCHER_PAGE_METHODS),
      ...Object.values(LAUNCHER_SETTINGS_METHODS),
    ]) {
      assert.ok(w.registry.has(method), method);
    }
  });

  test('a search is answered as before', async () => {
    const answer = await w.invoke(LAUNCHER_IPC.search, launcherOrigin, {
      requestId: 3,
      query: 'comp',
    });
    assert.deepEqual(answer, { ok: true, value: { requestId: 3, items: [] } });
  });

  test('a run’s effects are carried out before the page has its answer', async () => {
    const request = {
      itemId: 'tool:compress-video',
      action: 'open',
      query: '',
    };
    const answer = await w.invoke(LAUNCHER_IPC.run, launcherOrigin, request);
    // The page gets what was done, never the effects, which hold paths.
    assert.deepEqual(answer, { ok: true, value: { kind: 'done', hide: true } });
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      ['run', 'carryOut'],
    );
    assert.deepEqual(w.carried, [[{ kind: 'toast', text: 'Done' }]]);
  });

  test('a bad request is answered with its reason, and nothing runs', async () => {
    const answer = await w.invoke(LAUNCHER_IPC.run, launcherOrigin, 'rm -rf');
    assert.deepEqual(answer, {
      ok: false,
      error: { message: 'Invalid request' },
    });
    const search = await w.invoke(LAUNCHER_IPC.search, launcherOrigin, {});
    assert.deepEqual(search, { ok: false, error: { message: 'Not a search' } });
    assert.deepEqual(w.calls, []);
  });

  test('a dropped file is noted by the panel first, then held', async () => {
    const answer = await w.invoke(
      LAUNCHER_IPC.holdFiles,
      launcherOrigin,
      ['/Users/someone/a.mp4'],
      true,
    );
    assert.deepEqual(answer, { ok: true, value: null });
    assert.deepEqual(w.calls, [
      { name: 'droppedOn', args: [] },
      { name: 'holdFiles', args: [['/Users/someone/a.mp4'], true, 'drop'] },
    ]);
  });

  test('a drop of something that isn’t a file is refused', async () => {
    const answer = await w.invoke(
      LAUNCHER_IPC.holdFiles,
      launcherOrigin,
      ['../a.mp4'],
      false,
    );
    assert.equal((answer as { ok: boolean }).ok, false);
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      ['droppedOn'],
    );
  });

  test('a view is searched with what the page sent, filter or none', async () => {
    await w.invoke(LAUNCHER_IPC.viewSearch, launcherOrigin, 'v1', 'abc');
    await w.invoke(LAUNCHER_IPC.viewSearch, launcherOrigin, 'v1', 'abc', 'f');
    assert.deepEqual(w.calls, [
      { name: 'viewSearch', args: ['v1', 'abc', undefined] },
      { name: 'viewSearch', args: ['v1', 'abc', 'f'] },
    ]);
  });

  test('one-way messages reach the service, and a drag is carried out', async () => {
    w.send(LAUNCHER_IPC.cancel, launcherOrigin);
    w.send(LAUNCHER_IPC.searched, launcherOrigin, 'comp');
    w.send(LAUNCHER_IPC.dragOut, launcherOrigin, 'run:1');
    await settle();
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      ['cancelSearch', 'searched', 'dragOut', 'carryOut'],
    );
    assert.deepEqual(w.carried, [
      [{ kind: 'dragOut', files: ['/Users/someone/a.mp4'] }],
    ]);
  });

  test('a bad one-way message is dropped without throwing', async () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      w.send(LAUNCHER_IPC.dragOut, launcherOrigin, { id: 'run:1' });
      w.send(LAUNCHER_IPC.searched, launcherOrigin, 42);
      await settle();
    } finally {
      console.error = original;
    }
    assert.deepEqual(w.calls, []);
    assert.equal(errors.length, 2);
  });

  test('the panel’s own messages stay with the screen', async () => {
    await w.invoke(LAUNCHER_IPC.hide, launcherOrigin);
    w.send(LAUNCHER_IPC.keepOpen, launcherOrigin, true);
    w.send(LAUNCHER_IPC.recordHotkey, launcherOrigin, true);
    w.send(LAUNCHER_IPC.ready, launcherOrigin);
    assert.deepEqual(w.screen, [
      'hide',
      'keepOpen:true',
      'record:true',
      'ready',
    ]);
    assert.deepEqual(w.calls, []);
  });

  test('Settings › Launcher reaches the service through methods', async () => {
    const got = await w.invoke(LAUNCHER_SETTINGS_IPC.get, appOrigin);
    assert.deepEqual(got, { ok: true, value: { enabled: true } });
    await w.invoke(LAUNCHER_SETTINGS_IPC.removePin, appOrigin, 'tool:x');
    const asked = await w.invoke(
      LAUNCHER_SETTINGS_IPC.requestPermission,
      appOrigin,
      'accessibility',
    );
    assert.deepEqual(asked, { ok: true, value: undefined });
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      [
        'settings.state',
        'settings.removePin',
        'settings.requestPermission',
        'carryOut',
      ],
    );
  });

  describe('no channel answers the other page', () => {
    const forbidden = { ok: false, error: { message: 'Forbidden' } };

    test('the main window can’t reach the launcher page’s', async () => {
      for (const channel of Object.keys(LAUNCHER_PAGE_METHODS)) {
        if (w.handlers.has(channel)) {
          assert.deepEqual(
            await w.invoke(channel, appOrigin, {}),
            forbidden,
            channel,
          );
        } else {
          w.send(channel, appOrigin, 'run:1');
        }
      }
      await w.invoke(LAUNCHER_IPC.hide, appOrigin);
      await settle();
      assert.deepEqual(w.calls, []);
      assert.deepEqual(w.screen, []);
    });

    test('the launcher page can’t reach Settings › Launcher’s', async () => {
      for (const channel of Object.values(LAUNCHER_SETTINGS_IPC)) {
        assert.deepEqual(
          await w.invoke(channel, launcherOrigin, {}),
          forbidden,
          channel,
        );
      }
      assert.deepEqual(w.calls, []);
      assert.deepEqual(w.screen, []);
    });

    test('a page that went elsewhere reaches neither', async () => {
      const elsewhere = 'https://example.com/';
      assert.deepEqual(
        await w.invoke(LAUNCHER_IPC.state, elsewhere),
        forbidden,
      );
      assert.deepEqual(
        await w.invoke(LAUNCHER_SETTINGS_IPC.get, elsewhere),
        forbidden,
      );
      assert.deepEqual(w.calls, []);
    });
  });
});
