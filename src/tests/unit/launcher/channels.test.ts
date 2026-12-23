import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import type { Core } from 'offlane-core/dist/core.js';
import {
  LAUNCHER_FILE_ACCESS_METHODS,
  LAUNCHER_GRID_METHODS,
  LAUNCHER_KEYS_METHODS,
  LAUNCHER_FILE_SEARCH_METHODS,
  LAUNCHER_LAST_WINDOW_METHODS,
  LAUNCHER_PAGE_METHODS,
  LAUNCHER_PAGE_SCREEN,
  LAUNCHER_SAVES_TO_METHODS,
  LAUNCHER_SETTINGS_METHODS,
  LAUNCHER_SETTINGS_SCREEN,
  LAUNCHER_WALKTHROUGH_METHODS,
  LAUNCHER_SPEAK_HISTORY_METHODS,
  LAUNCHER_SPEAK_TO_TYPE_METHODS,
  LAUNCHER_WORK_SESSIONS_METHODS,
  acting,
  registerLauncherIpc,
  registerLauncherSettingsIpc,
} from '../../../main/launcher/ipc';
import type { PanelHandle } from '../../../main/launcher/screen/window';
import {
  launcherTopicNames,
  SUPERSEDED_ID,
} from 'offlane-core/shared/core/launcherApi';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import {
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
} from 'offlane-core/shared/launcher/types';
import { GRID_IPC } from '../../../shared/launcher/gridView';
import { KEYS_IPC } from '../../../shared/launcher/keysPage';
import { LAST_WINDOW_IPC } from '../../../shared/launcher/macSwitches';
import { EDGE_TRAY_IPC } from '../../../shared/launcher/edgeTray';
import { OVERLAY_IPC } from '../../../shared/launcher/overlay';
import { PANEL_IPC } from '../../../shared/launcher/size';
import { mainTrace, TRACE_IPC } from '../../../shared/launcher/trace';
import { showTrace } from '../../../main/launcher/showTrace';
import { mainFrameTrace } from '../../../shared/launcher/frameTrace';
import { WALKTHROUGH_IPC } from '../../../shared/launcher/walkthrough';
import { SPEAK_HISTORY_IPC } from '../../../shared/launcher/speakHistory';
import { SPEAK_TO_TYPE_IPC } from '../../../shared/launcher/speakSettings';
import { WORK_SESSIONS_IPC } from '../../../shared/launcher/workSessions';
import { FILE_ACCESS_IPC } from '../../../shared/launcher/filesView';
import { FILE_SEARCH_IPC } from '../../../shared/launcher/fileSearch';
import { SAVES_TO_IPC, savesToLine } from '../../../shared/savesTo';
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
    // Answered as the core answers a search that finds nothing: with
    // `outputs`, empty, beside `items`.
    search: answer('search', (request: { requestId: number }) => ({
      requestId: request.requestId,
      items: [],
      outputs: [],
    })),
    // The search the launcher's method makes, which gives way to a later
    // one of the same connection. Here it is answered at once, as the last
    // search is, unless the query is `given way`: then it gave way, and
    // the method answers for it.
    searchLatest: answer(
      'searchLatest',
      async (
        request: { requestId: number; query: string },
        reply: (found: unknown) => unknown,
      ) =>
        request.query === 'given way'
          ? null
          : reply({ requestId: request.requestId, items: [], outputs: [] }),
    ),
    cancelSearch: answer('cancelSearch'),
    searched: answer('searched'),
    viewSearch: answer('viewSearch', async () => []),
    // A form's file button answers with the link chosen; any other button
    // is refused, as the service refuses one the form doesn't have.
    formTool: answer('formTool', async (_viewId: string, tool: string) => {
      if (tool !== 'file') throw new Error('Not one of its buttons');
      return { kind: 'text', text: 'file:///Users/someone/Projects' };
    }),
    gridSearch: answer('gridSearch', async () => [
      { cells: [{ id: 'character:👍', title: 'thumbs up', glyph: '👍' }] },
    ]),
    holdFiles: answer('holdFiles', async () => null),
    icons: answer('icons', async () => ({ 'app:Finder': 'data:,finder' })),
    run: answer('run', async () => acted({ kind: 'done', hide: true })),
    dragOut: answer('dragOut', () => ({
      value: undefined,
      effects: [{ kind: 'dragOut', files: ['/Users/someone/a.mp4'] }],
    })),
    // Where a held row's run would save: each file named again, here by a
    // path as a careless answer might, which the page must never be given.
    heldSaveTargets: answer('heldSaveTargets', async (row: string) => {
      const file = (name: string) => ({
        held: 0,
        name,
        path: `/Users/a/${name}`,
      });
      const one = (to: string, why?: string) => ({
        input: file('clip.mov'),
        to,
        ...(why && { why }),
      });
      const recipe = /:recipe-(\w+)$/.exec(row)?.[1] ?? '';
      if (recipe.startsWith('a')) {
        return { items: [one('recipe-folder')], summary: 'recipe-folder' };
      }
      if (recipe.startsWith('b')) {
        return { items: [one('beside')], summary: 'beside' };
      }
      if (recipe.startsWith('c')) {
        return {
          items: [one('download-folder', 'setting')],
          summary: 'download-folder',
        };
      }
      if (row.endsWith(':convert-image')) {
        return {
          items: [
            one('beside'),
            one('beside'),
            {
              input: '/Users/a/Desktop/Screenshot.png',
              to: 'download-folder',
              why: 'capture',
            },
          ],
          summary: 'mixed',
        };
      }
      return { items: [one('beside')], summary: 'beside' };
    }),
    // Where a tool picked first would save for a file listed under it.
    listedSaveTargets: answer('listedSaveTargets', async () => ({
      items: [
        {
          input: { held: 0, name: 'clip.mov', path: '/Users/a/clip.mov' },
          to: 'download-folder',
          why: 'unwritable',
        },
      ],
      summary: 'download-folder',
    })),
    walkthroughNext: answer('walkthroughNext', (from: string) =>
      from === 'try' ? null : { step: 'accessibility', number: 2, count: 3 },
    ),
    walkthroughSkip: answer('walkthroughSkip'),
    microphones: answer('microphones', async () => [
      { uid: 'usb-1', name: 'Desk Mic' },
    ]),
  });
  const { settings, speakHistory } = service as {
    settings: object;
    speakHistory: object;
  };
  const stats = { today: {}, week: {}, all: {}, days: [], perMinute: null };
  Object.assign(speakHistory, {
    page: answer('speakHistory.page', async () => ({
      entries: [],
      more: false,
    })),
    remove: answer('speakHistory.remove', async (id: number) => id === 3),
    clear: answer('speakHistory.clear', async () => undefined),
    stats: answer('speakHistory.stats', async () => stats),
    clearStats: answer('speakHistory.clearStats', async () => stats),
  });
  Object.assign(settings, {
    state: answer('settings.state', state),
    removePin: answer('settings.removePin', state),
    addLastWindowApp: answer('settings.addLastWindowApp', async () => state),
    removeLastWindowApp: answer('settings.removeLastWindowApp', state),
    addIndexFolder: answer('settings.addIndexFolder', async () => state),
    removeIndexFolder: answer('settings.removeIndexFolder', state),
    lookAgainForFiles: answer('settings.lookAgainForFiles', async () => state),
    deleteFileIndex: answer('settings.deleteFileIndex', async () => state),
    // ⌘Space stands for a hotkey another app holds: the one before stays.
    set: answer('settings.set', async (patch: { hotkey?: string }) =>
      patch.hotkey === 'Command+Space'
        ? { ...state, hotkey: 'Alt+Space', rejected: patch.hotkey }
        : { ...state, hotkey: patch.hotkey },
    ),
    requestPermission: answer('settings.requestPermission', async () =>
      acted(undefined),
    ),
    keys: answer('settings.keys', async (from: number) => keysPage(from)),
    // ⌘Space stands for a hotkey that couldn't be had: said, beside the
    // page as it is.
    setKeys: answer('settings.setKeys', async (change: { hotkey?: string }) =>
      change.hotkey === 'Command+Space'
        ? { page: keysPage(0), errors: { hotkey: 'Every app uses that one' } }
        : { page: keysPage(0) },
    ),
  });
}

/** A part of Settings › Keys and Names, as the service answers one. */
const keysPage = (from: number) => ({
  rows: [],
  total: 0,
  systemKnown: true,
  ...(from === 0 && { suggestions: [] }),
});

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
  // The trace, on, with a clock that moves a millisecond a reading.
  const lines: string[] = [];
  let clock = 1000;
  const trace = mainTrace({
    on: true,
    now: () => clock++,
    log: (line) => void lines.push(line),
  });
  const shows = showTrace({
    on: true,
    now: () => clock++,
    log: (line) => void lines.push(line),
    newId: () => 'e1e2e3e4',
  });
  const frames = mainFrameTrace({
    on: true,
    now: () => clock++,
    log: (line) => void lines.push(line),
    newId: () => 'f1f2f3f4',
  });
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
    slim: (on: unknown) => void screen.push(`slim:${String(on)}`),
  } as unknown as PanelHandle;
  registerLauncherIpc({
    ipcMain: ipc.ipcMain as never,
    registry,
    panel,
    carryOut,
    launcherOrigin,
    recordHotkey: (on) => void screen.push(`record:${on}`),
    overlayPressed: (page, itemId) =>
      void screen.push(`overlay:${page.id}:${String(itemId)}`),
    overlayInput: (page, input) =>
      void screen.push(`overlayInput:${page.id}:${JSON.stringify(input)}`),
    edgeTrayDropped: (page, paths) =>
      void screen.push(`trayDrop:${page.id}:${JSON.stringify(paths)}`),
    edgeTrayAct: (page, act) =>
      void screen.push(`trayAct:${page.id}:${JSON.stringify(act)}`),
    trace,
    showTrace: shows,
    frameTrace: frames,
    // Told of a form's button pressed, and of its answer.
    formTool: {
      pressed: (viewId, tool) =>
        void calls.push({ name: 'pressed', args: [viewId, tool] }),
      answered: () => void calls.push({ name: 'answered', args: [] }),
    },
    // Main's own items: the launcher's list of captures.
    own: {
      owns: (itemId) =>
        typeof itemId === 'string' && itemId.startsWith('mine:'),
      run: async (request) => {
        calls.push({ name: 'own.run', args: [request] });
        return {
          value: { kind: 'done', hide: true },
          effects: [{ kind: 'hide' }],
        };
      },
      actions: async (request) => {
        calls.push({ name: 'own.actions', args: [request] });
        return [{ id: 'open', title: 'Open', group: 'main' }];
      },
      ownsPicture: (key) =>
        typeof key === 'string' && key.startsWith('mine-picture:'),
      pictures: async (keys) => {
        calls.push({ name: 'own.pictures', args: [keys] });
        return Object.fromEntries(
          keys.map((key) => [key, 'data:image/png;base64,AA==']),
        );
      },
    },
  });
  registerLauncherSettingsIpc({
    ipcMain: ipc.ipcMain as never,
    registry,
    appOrigin,
    carryOut,
    startRecording: () => void screen.push('startRecording'),
    stopRecording: () => void screen.push('stopRecording'),
    openLoginItems: async () => void screen.push('openLoginItems'),
    openFullDisk: async () => void screen.push('openFullDisk'),
  });
  return { ...ipc, calls, registry, screen, carried, lines, shows };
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
      ...Object.values(WALKTHROUGH_IPC),
      ...Object.values(KEYS_IPC),
      ...Object.values(LAST_WINDOW_IPC),
      // But for the core's word that the settings changed, main's to send.
      ...Object.values(FILE_SEARCH_IPC).filter(
        (channel) => channel !== FILE_SEARCH_IPC.changed,
      ),
      ...Object.values(WORK_SESSIONS_IPC),
      ...Object.values(SPEAK_HISTORY_IPC),
      ...Object.values(SPEAK_TO_TYPE_IPC),
      ...Object.values(GRID_IPC),
      // Its other message is main's to send.
      PANEL_IPC.slim,
      // As is what an overlay shows; its press and a grid's input are the
      // page's.
      OVERLAY_IPC.press,
      OVERLAY_IPC.input,
      // As is what the tray shows; what is dropped on it and done to its
      // rows are the page's.
      EDGE_TRAY_IPC.drop,
      EDGE_TRAY_IPC.act,
      // A query's times, which the page reports when the trace is on.
      TRACE_IPC.report,
      // And a show's.
      TRACE_IPC.show,
      // And a view's first frame, or a scroll's frames.
      TRACE_IPC.frames,
      // A button of the view that asks for access to files; the end of the
      // wait for access is main's to send.
      FILE_ACCESS_IPC.choose,
      // Where a held row's run would save.
      SAVES_TO_IPC.launcher,
    ].sort();
    assert.deepEqual(registered, expected);
  });

  test('each channel’s method is in the registry', () => {
    for (const method of [
      ...Object.values(LAUNCHER_PAGE_METHODS),
      ...Object.values(LAUNCHER_SETTINGS_METHODS),
      ...Object.values(LAUNCHER_WALKTHROUGH_METHODS),
      ...Object.values(LAUNCHER_KEYS_METHODS),
      ...Object.values(LAUNCHER_LAST_WINDOW_METHODS),
      ...Object.values(LAUNCHER_FILE_SEARCH_METHODS),
      ...Object.values(LAUNCHER_WORK_SESSIONS_METHODS),
      ...Object.values(LAUNCHER_SPEAK_HISTORY_METHODS),
      ...Object.values(LAUNCHER_SPEAK_TO_TYPE_METHODS),
      ...Object.values(LAUNCHER_GRID_METHODS),
      ...Object.values(LAUNCHER_FILE_ACCESS_METHODS),
      ...Object.values(LAUNCHER_SAVES_TO_METHODS),
    ]) {
      assert.ok(w.registry.has(method), method);
    }
  });

  test('Not Now in the view that asks for access goes back, asking nothing of the screen', async () => {
    const answer = await w.invoke(
      FILE_ACCESS_IPC.choose,
      launcherOrigin,
      'notNow',
    );
    assert.deepEqual(answer, { ok: true, value: { next: 'back' } });
    // Carried out (nothing to do) before the page was answered.
    assert.deepEqual(w.carried, [[]]);
  });

  test('anything but one of the access view’s buttons is refused, and reaches nothing', async () => {
    for (const bad of [
      '',
      'all',
      'FULLDISK',
      1,
      null,
      { choice: 'homeOnly' },
    ]) {
      const answer = (await w.invoke(
        FILE_ACCESS_IPC.choose,
        launcherOrigin,
        bad,
      )) as { ok: boolean };
      assert.equal(answer.ok, false, String(bad));
    }
    assert.deepEqual(w.carried, []);
  });

  test('only the launcher’s page may answer the access view', async () => {
    const answer = await w.invoke(
      FILE_ACCESS_IPC.choose,
      appOrigin,
      'homeOnly',
    );
    assert.deepEqual(answer, { ok: false, error: { message: 'Forbidden' } });
    assert.deepEqual(w.carried, []);
  });

  test('a search is answered as before', async () => {
    const answer = await w.invoke(LAUNCHER_IPC.search, launcherOrigin, {
      requestId: 3,
      query: 'comp',
    });
    assert.deepEqual(answer, {
      ok: true,
      value: { requestId: 3, items: [], outputs: [] },
    });
    // The search the core's method makes, with what the page asked.
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      ['searchLatest'],
    );
    assert.deepEqual(w.calls[0].args[0], { requestId: 3, query: 'comp' });
  });

  test('a search a later one took the place of reaches the page as the core answers it, for the page to drop', async () => {
    const answer = await w.invoke(LAUNCHER_IPC.search, launcherOrigin, {
      requestId: 6,
      query: 'given way',
      traceId: '0a1b2c3e',
    });
    // Below any id the page counts up from, so the page never takes it
    // for the answer it waits for.
    assert.deepEqual(answer, {
      ok: true,
      value: { requestId: SUPERSEDED_ID, items: [], superseded: true },
    });
    // Its trace has no answer from the core: the line, once the page
    // reports, has the time it was sent on and nothing more of main's.
    w.send(TRACE_IPC.report, launcherOrigin, {
      id: '0a1b2c3e',
      q: 'given way',
      at: 990,
      ms: { toMain: 2 },
    });
    assert.equal(w.lines.length, 1);
    const line = JSON.parse(w.lines[0].slice('launcher-trace '.length));
    assert.deepEqual(Object.keys(line.ms), ['toMain', 'toCore']);
  });

  test('a traced search is answered as before, and its line written once the page reports', async () => {
    const answer = await w.invoke(LAUNCHER_IPC.search, launcherOrigin, {
      requestId: 4,
      query: 'comp',
      traceId: '0a1b2c3d',
    });
    assert.deepEqual(answer, {
      ok: true,
      value: { requestId: 4, items: [], outputs: [] },
    });
    assert.equal(w.lines.length, 0);
    const report = {
      id: '0a1b2c3d',
      q: 'comp',
      at: 990,
      ms: { toMain: 2, inPage: 15, paint: 20 },
    };
    // Only the launcher's page may report.
    w.send(TRACE_IPC.report, appOrigin, report);
    assert.equal(w.lines.length, 0);
    w.send(TRACE_IPC.report, launcherOrigin, report);
    assert.equal(w.lines.length, 1);
    const line = JSON.parse(w.lines[0].slice('launcher-trace '.length));
    assert.equal(line.side, 'classic');
    assert.equal(line.id, '0a1b2c3d');
    assert.deepEqual(Object.keys(line.ms), [
      'toMain',
      'toCore',
      'fromCore',
      'inPage',
      'paint',
    ]);
    assert.ok(line.ms.toCore < line.ms.fromCore);
    // Reported again, it writes nothing more.
    w.send(TRACE_IPC.report, launcherOrigin, report);
    assert.equal(w.lines.length, 1);
  });

  test('a report for a query main never sent, or that isn’t one, writes nothing', () => {
    w.send(TRACE_IPC.report, launcherOrigin, {
      id: 'ffffffff',
      q: 'made up',
      at: 990,
      ms: {},
    });
    w.send(TRACE_IPC.report, launcherOrigin, 'launcher-trace {}');
    w.send(TRACE_IPC.report, launcherOrigin);
    assert.deepEqual(w.lines, []);
    assert.deepEqual(w.calls, []);
  });

  test('a show’s line is written once the launcher’s page reports, with the search main asked for it', async () => {
    w.shows.shown();
    await w.invoke(LAUNCHER_IPC.search, launcherOrigin, {
      requestId: 5,
      query: '',
    });
    const report = { answer: 1100, paint: 1110 };
    // Only the launcher's page may report.
    w.send(TRACE_IPC.show, appOrigin, report);
    w.send(TRACE_IPC.show, launcherOrigin, 'launcher-trace {}');
    assert.equal(w.lines.length, 0);
    w.send(TRACE_IPC.show, launcherOrigin, report);
    assert.equal(w.lines.length, 1);
    const line = JSON.parse(w.lines[0].slice('launcher-trace '.length));
    assert.equal(line.id, 'e1e2e3e4');
    assert.equal(line.show, 'other');
    assert.deepEqual(Object.keys(line.ms), [
      'asked',
      'shown',
      'answer',
      'paint',
    ]);
    assert.ok(line.ms.asked > line.ms.shown);
    // Reported again, it writes nothing more.
    w.send(TRACE_IPC.show, launcherOrigin, report);
    assert.equal(w.lines.length, 1);
  });

  test('a view’s frame line is written for the launcher’s page alone, from checked numbers', () => {
    const report = { kind: 'view', view: 'actions', at: 1000, paint: 1012.34 };
    w.send(TRACE_IPC.frames, appOrigin, report);
    w.send(TRACE_IPC.frames, launcherOrigin, 'launcher-trace {}');
    w.send(TRACE_IPC.frames, launcherOrigin, { ...report, view: 'x\ny' });
    assert.equal(w.lines.length, 0);
    w.send(TRACE_IPC.frames, launcherOrigin, report);
    assert.equal(w.lines.length, 1);
    assert.deepEqual(JSON.parse(w.lines[0].slice('launcher-trace '.length)), {
      side: 'classic',
      id: 'f1f2f3f4',
      view: 'actions',
      at: 1000,
      ms: { paint: 12.3 },
    });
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

  test('main’s own items are run by main, not the service, and carried out', async () => {
    const request = { itemId: 'mine:1', action: 'open', query: '' };
    const answer = await w.invoke(LAUNCHER_IPC.run, launcherOrigin, request);
    assert.deepEqual(answer, { ok: true, value: { kind: 'done', hide: true } });
    assert.deepEqual(w.calls, [
      { name: 'own.run', args: [request] },
      { name: 'carryOut', args: [[{ kind: 'hide' }]] },
    ]);
  });

  test('main’s own items have their actions from main', async () => {
    const request = { itemId: 'mine:1', submenus: true };
    const answer = await w.invoke(
      LAUNCHER_IPC.actions,
      launcherOrigin,
      request,
    );
    assert.deepEqual(answer, {
      ok: true,
      value: [{ id: 'open', title: 'Open', group: 'main' }],
    });
    assert.deepEqual(w.calls, [{ name: 'own.actions', args: [request] }]);
  });

  test('pictures of main’s own rows are made by main, the rest asked of the service', async () => {
    const answer = await w.invoke(LAUNCHER_IPC.icons, launcherOrigin, [
      'mine-picture:1',
      'app:Finder',
    ]);
    assert.deepEqual(answer, {
      ok: true,
      value: {
        'app:Finder': 'data:,finder',
        'mine-picture:1': 'data:image/png;base64,AA==',
      },
    });
    assert.deepEqual(w.calls, [
      { name: 'icons', args: [['app:Finder']] },
      { name: 'own.pictures', args: [['mine-picture:1']] },
    ]);
    w.calls.length = 0;
    // Only main's own keys: the service isn't asked at all.
    const mine = await w.invoke(LAUNCHER_IPC.icons, launcherOrigin, [
      'mine-picture:2',
    ]);
    assert.deepEqual(mine, {
      ok: true,
      value: { 'mine-picture:2': 'data:image/png;base64,AA==' },
    });
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      ['own.pictures'],
    );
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
    // The panel shows already: a drop never asks for it to be shown.
    assert.deepEqual(w.calls, [
      { name: 'droppedOn', args: [] },
      {
        name: 'holdFiles',
        args: [['/Users/someone/a.mp4'], true, 'drop', false],
      },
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

  test('a form’s button is told to main before the service, and its answer after', async () => {
    const answer = await w.invoke(
      LAUNCHER_IPC.formTool,
      launcherOrigin,
      'v1',
      'file',
    );
    assert.deepEqual(answer, {
      ok: true,
      value: { kind: 'text', text: 'file:///Users/someone/Projects' },
    });
    assert.deepEqual(w.calls, [
      { name: 'pressed', args: ['v1', 'file'] },
      { name: 'formTool', args: ['v1', 'file'] },
      { name: 'answered', args: [] },
    ]);
  });

  test('a form’s button refused is answered too, and another page’s reaches nothing', async () => {
    const refused = await w.invoke(
      LAUNCHER_IPC.formTool,
      launcherOrigin,
      'v1',
      'nope',
    );
    assert.equal((refused as { ok: boolean }).ok, false);
    assert.deepEqual(
      w.calls.map(({ name }) => name),
      ['pressed', 'formTool', 'answered'],
    );
    w.calls.length = 0;
    const forbidden = await w.invoke(
      LAUNCHER_IPC.formTool,
      appOrigin,
      'v1',
      'file',
    );
    assert.equal((forbidden as { ok: boolean }).ok, false);
    assert.deepEqual(w.calls, []);
  });

  test('a grid is searched with what the page sent, and its cells answered', async () => {
    const answer = await w.invoke(GRID_IPC.search, launcherOrigin, 'g1', 'thu');
    await w.invoke(GRID_IPC.search, launcherOrigin, 'g1', 'thu', '3');
    assert.deepEqual(answer, {
      ok: true,
      value: [
        { cells: [{ id: 'character:👍', title: 'thumbs up', glyph: '👍' }] },
      ],
    });
    assert.deepEqual(w.calls, [
      { name: 'gridSearch', args: ['g1', 'thu', undefined] },
      { name: 'gridSearch', args: ['g1', 'thu', '3'] },
    ]);
  });

  test('a cell runs by its id, as the page sent it', async () => {
    // A character made of several, joined, reaches main whole.
    const request = {
      itemId: 'character:👩🏽‍💻',
      action: 'paste-character',
      query: 'tech',
    };
    const answer = await w.invoke(LAUNCHER_IPC.run, launcherOrigin, request);
    assert.deepEqual(answer, { ok: true, value: { kind: 'done', hide: true } });
    assert.deepEqual(w.calls[0], { name: 'run', args: [request] });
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

  test('the page says when only its search field shows, and no other page may', () => {
    const before = w.screen.length;
    w.send(PANEL_IPC.slim, launcherOrigin, true);
    w.send(PANEL_IPC.slim, launcherOrigin, false);
    // The main window's page is not the panel's: it is ignored.
    w.send(PANEL_IPC.slim, appOrigin, true);
    assert.deepEqual(w.screen.slice(before), ['slim:true', 'slim:false']);
    assert.deepEqual(w.calls, []);
  });

  test('an overlay’s page says it was pressed, and no other page may', () => {
    const before = w.screen.length;
    w.send(OVERLAY_IPC.press, launcherOrigin, 'w2');
    w.send(OVERLAY_IPC.press, launcherOrigin, null);
    // The main window's page shows no overlay: it is ignored.
    w.send(OVERLAY_IPC.press, appOrigin, 'w2');
    assert.deepEqual(w.screen.slice(before), [
      'overlay:7:w2',
      'overlay:7:null',
    ]);
    assert.deepEqual(w.calls, []);
  });

  test('a grid’s page says what was done on it, and no other page may', () => {
    const before = w.screen.length;
    w.send(OVERLAY_IPC.input, launcherOrigin, { key: 'enter' });
    // Passed on as it came: the overlays check it, as the page is untrusted.
    w.send(OVERLAY_IPC.input, launcherOrigin, 'anything');
    w.send(OVERLAY_IPC.input, appOrigin, { key: 'enter' });
    assert.deepEqual(w.screen.slice(before), [
      'overlayInput:7:{"key":"enter"}',
      'overlayInput:7:"anything"',
    ]);
    assert.deepEqual(w.calls, []);
  });

  test('the tray’s page says what was dropped and done, and no other page may', () => {
    const before = w.screen.length;
    w.send(EDGE_TRAY_IPC.drop, launcherOrigin, ['/Users/a/one.pdf']);
    // Passed on as it came: the tray checks it, as the page is untrusted.
    w.send(EDGE_TRAY_IPC.act, launcherOrigin, { do: 'clear' });
    w.send(EDGE_TRAY_IPC.drop, appOrigin, ['/Users/a/one.pdf']);
    w.send(EDGE_TRAY_IPC.act, appOrigin, { do: 'clear' });
    assert.deepEqual(w.screen.slice(before), [
      'trayDrop:7:["/Users/a/one.pdf"]',
      'trayAct:7:{"do":"clear"}',
    ]);
    assert.deepEqual(w.calls, []);
  });

  describe('where a held row’s run will save', () => {
    const hold = 'h1';
    const askOf = async (...args: unknown[]) =>
      (await w.invoke(SAVES_TO_IPC.launcher, launcherOrigin, ...args)) as {
        ok: boolean;
        value: Parameters<typeof savesToLine>[0];
      };
    const ask = (row: unknown, elsewhere?: unknown) =>
      askOf(elsewhere === undefined ? { row } : { row, elsewhere });
    const recipe = (first: string) =>
      `held:${hold}:recipe-${first}${'0'.repeat(31)}`;

    test('a tool’s row is asked about by its id alone, and the files are never named', async () => {
      const answer = await ask(`held:${hold}:compress-video`, false);
      assert.deepEqual(answer, {
        ok: true,
        value: { items: [{ to: 'beside' }], summary: 'beside' },
      });
      assert.deepEqual(w.calls, [
        {
          name: 'heldSaveTargets',
          args: [`held:${hold}:compress-video`, false],
        },
      ]);
      assert.equal(savesToLine(answer.value), 'Saves beside the original');
    });

    test('⌘K’s Run and Save Elsewhere is asked about as such', async () => {
      await ask(`held:${hold}:compress-video`, true);
      assert.deepEqual(w.calls[0].args, [`held:${hold}:compress-video`, true]);
    });

    test('a recipe’s row says its own Results choice', async () => {
      const lines = [];
      for (const first of ['a', 'b', 'c']) {
        lines.push(savesToLine((await ask(recipe(first), false)).value));
      }
      assert.deepEqual(lines, [
        'Saves to the recipe’s folder',
        'Saves beside the original',
        'Saves to: Download Folder',
      ]);
    });

    test('a mixed answer says which go where, with no path in what the page gets', async () => {
      const answer = await ask(`held:${hold}:convert-image`);
      assert.equal(answer.ok, true);
      assert.doesNotMatch(
        JSON.stringify(answer),
        /\/Users|clip\.mov|Screenshot/,
      );
      assert.deepEqual(answer.value.items, [
        { to: 'beside' },
        { to: 'beside' },
        { to: 'download-folder', why: 'capture' },
      ]);
      assert.equal(
        savesToLine(answer.value),
        'Beside the originals; the capture to the Download Folder',
      );
    });

    test('anything but a held row that runs a tool or a recipe is refused, and reaches nothing', async () => {
      for (const [row, elsewhere] of [
        [undefined, false],
        [null, false],
        [42, false],
        [{ row: `held:${hold}:compress-video` }, false],
        [[`held:${hold}:compress-video`], false],
        ['', false],
        ['tool:compress-video', false],
        [`held:${hold}`, false],
        [`held:${hold}:file-open`, false],
        [`held:${hold}:inside-video`, false],
        [`held:${hold}:again`, false],
        [`held:${hold}:Compress`, false],
        [`held:${'x'.repeat(33)}:compress-video`, false],
        [`held:${hold}:${'a'.repeat(65)}`, false],
        [`held:${hold}:compress-video${' '.repeat(300)}`, false],
        [`held:${hold}:compress-video`, 'yes'],
        [`held:${hold}:compress-video`, 1],
      ] as [unknown, unknown][]) {
        const answer = await ask(row, elsewhere);
        assert.deepEqual(
          answer,
          { ok: false, error: { message: 'Forbidden' } },
          JSON.stringify([row, elsewhere]),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('a file listed for a tool picked first is asked about by the tool’s id and its row’s', async () => {
      const file = 'file:/Users/a/clip.mov';
      const answer = await askOf({ tool: 'compress-video', file });
      // Where it goes and why, and nothing of the file.
      assert.deepEqual(answer, {
        ok: true,
        value: {
          items: [{ to: 'download-folder', why: 'unwritable' }],
          summary: 'download-folder',
        },
      });
      assert.deepEqual(w.calls, [
        { name: 'listedSaveTargets', args: ['compress-video', file, false] },
      ]);
      w.calls.length = 0;
      await askOf({
        tool: 'compress-video',
        file: 'output:7',
        elsewhere: true,
      });
      assert.deepEqual(w.calls, [
        {
          name: 'listedSaveTargets',
          args: ['compress-video', 'output:7', true],
        },
      ]);
    });

    test('half a question, both forms at once, or the old two arguments are refused and reach nothing', async () => {
      const row = `held:${hold}:compress-video`;
      const file = 'file:/Users/a/clip.mov';
      for (const args of [
        [],
        [row, false],
        [{}],
        [{ tool: 'compress-video' }],
        [{ file }],
        [{ row, tool: 'compress-video', file }],
        [{ row, file }],
        [{ row, tool: 'compress-video' }],
        [{ tool: 'Compress Video', file }],
        [{ tool: '../compress-video', file }],
        [{ tool: 'compress-video', file: '/Users/a/clip.mov' }],
        [{ tool: 'compress-video', file: 'file:' }],
        [{ tool: 'compress-video', file: 'app:Finder' }],
        [{ tool: 'compress-video', file: row }],
        [{ tool: 'compress-video', file: `file:/${'a'.repeat(1100)}` }],
        [{ tool: 'compress-video', file: [file] }],
        [{ tool: 'compress-video', file, elsewhere: 'yes' }],
      ] as unknown[][]) {
        assert.deepEqual(
          await askOf(...args),
          { ok: false, error: { message: 'Forbidden' } },
          JSON.stringify(args),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('only the launcher’s page may ask', async () => {
      for (const ask of [
        { row: `held:${hold}:compress-video` },
        { tool: 'compress-video', file: 'file:/Users/a/clip.mov' },
      ]) {
        const answer = await w.invoke(SAVES_TO_IPC.launcher, appOrigin, ask);
        assert.deepEqual(answer, {
          ok: false,
          error: { message: 'Forbidden' },
        });
      }
      assert.deepEqual(w.calls, []);
    });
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

  describe('the first-run walkthrough', () => {
    test('a step’s button reaches the service, which answers the next', async () => {
      const next = await w.invoke(
        WALKTHROUGH_IPC.next,
        launcherOrigin,
        'hotkey',
      );
      assert.deepEqual(next, {
        ok: true,
        value: { step: 'accessibility', number: 2, count: 3 },
      });
      const last = await w.invoke(WALKTHROUGH_IPC.next, launcherOrigin, 'try');
      assert.deepEqual(last, { ok: true, value: null });
      assert.deepEqual(w.calls, [
        { name: 'walkthroughNext', args: ['hotkey'] },
        { name: 'walkthroughNext', args: ['try'] },
      ]);
    });

    test('a step that isn’t one is refused, and nothing is kept', async () => {
      for (const from of ['done', '', 3, null, { step: 'try' }]) {
        const answer = await w.invoke(
          WALKTHROUGH_IPC.next,
          launcherOrigin,
          from,
        );
        assert.equal((answer as { ok: boolean }).ok, false, String(from));
      }
      assert.deepEqual(w.calls, []);
    });

    test('skipping reaches the service, whatever the page sent with it', async () => {
      const answer = await w.invoke(
        WALKTHROUGH_IPC.skip,
        launcherOrigin,
        'hotkey',
      );
      assert.deepEqual(answer, { ok: true, value: undefined });
      assert.deepEqual(w.calls, [{ name: 'walkthroughSkip', args: [] }]);
    });

    test('a hotkey is set, and the page is told only that it was', async () => {
      const answer = await w.invoke(
        WALKTHROUGH_IPC.hotkey,
        launcherOrigin,
        'Control+Alt+L',
      );
      assert.deepEqual(answer, { ok: true, value: { set: true } });
      // Nothing but the hotkey is in what the settings are asked to change.
      assert.deepEqual(w.calls, [
        { name: 'settings.set', args: [{ hotkey: 'Control+Alt+L' }] },
      ]);
    });

    test('a hotkey that couldn’t be had says so, and which still works', async () => {
      const answer = await w.invoke(
        WALKTHROUGH_IPC.hotkey,
        launcherOrigin,
        'Command+Space',
      );
      assert.deepEqual(answer, {
        ok: true,
        value: {
          set: false,
          note: '⌘Space is in use by another app, or macOS refused it. ⌥Space still works.',
        },
      });
    });

    test('anything but a hotkey is refused, and no setting changes', async () => {
      for (const sent of [
        { enabled: false },
        { hotkey: 'Control+Alt+L', enabled: false },
        'Space',
        'Shift+A',
        'rm -rf',
        '',
        null,
        undefined,
        42,
        ['Control+Alt+L'],
        `Control+Alt+${'L'.repeat(80)}`,
      ]) {
        const answer = await w.invoke(
          WALKTHROUGH_IPC.hotkey,
          launcherOrigin,
          sent,
        );
        assert.deepEqual(
          answer,
          { ok: false, error: { message: 'Not a hotkey' } },
          JSON.stringify(sent),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('Accessibility is asked for, and no other permission can be', async () => {
      const answer = await w.invoke(
        WALKTHROUGH_IPC.allow,
        launcherOrigin,
        'finder',
      );
      assert.deepEqual(answer, { ok: true, value: undefined });
      assert.deepEqual(w.calls, [
        { name: 'settings.requestPermission', args: ['accessibility'] },
        { name: 'carryOut', args: [[{ kind: 'toast', text: 'Done' }]] },
      ]);
    });

    test('the main window, or a page gone elsewhere, reaches none of it', async () => {
      const forbidden = { ok: false, error: { message: 'Forbidden' } };
      for (const channel of Object.values(WALKTHROUGH_IPC)) {
        for (const url of [appOrigin, 'https://example.com/']) {
          assert.deepEqual(
            await w.invoke(channel, url, 'Control+Alt+L'),
            forbidden,
            channel,
          );
        }
      }
      assert.deepEqual(w.calls, []);
    });
  });

  describe('Settings › Keys and Names', () => {
    test('a part of the page is asked for, from its start or further on', async () => {
      const first = await w.invoke(KEYS_IPC.get, appOrigin);
      assert.deepEqual(first, { ok: true, value: keysPage(0) });
      const later = await w.invoke(KEYS_IPC.get, appOrigin, 200);
      assert.deepEqual(later, { ok: true, value: keysPage(200) });
      assert.deepEqual(w.calls, [
        { name: 'settings.keys', args: [0] },
        { name: 'settings.keys', args: [200] },
      ]);
    });

    test('a start that isn’t a row’s number is refused', async () => {
      for (const from of [-1, 1.5, '3', {}, Number.NaN]) {
        const answer = await w.invoke(KEYS_IPC.get, appOrigin, from);
        assert.equal((answer as { ok: boolean }).ok, false, String(from));
      }
      assert.deepEqual(w.calls, []);
    });

    test('a change reaches the service with only the parts named', async () => {
      await w.invoke(KEYS_IPC.set, appOrigin, 'tool:compress-video', {
        hotkey: 'Control+Alt+C',
      });
      await w.invoke(KEYS_IPC.set, appOrigin, 'app:/Applications/Notes.app', {
        alias: 'nt',
        hotkey: null,
        enabled: false,
      });
      // The service is then asked how the settings stand, to tell its other
      // screens: only what it was asked to change is looked at here.
      const asked = w.calls.filter(({ name }) => name === 'settings.setKeys');
      assert.deepEqual(asked, [
        {
          name: 'settings.setKeys',
          args: [
            {
              itemId: 'tool:compress-video',
              alias: undefined,
              hotkey: 'Control+Alt+C',
            },
          ],
        },
        {
          name: 'settings.setKeys',
          args: [
            {
              itemId: 'app:/Applications/Notes.app',
              alias: 'nt',
              hotkey: null,
            },
          ],
        },
      ]);
    });

    test('what couldn’t be had is answered beside the page', async () => {
      const answer = await w.invoke(KEYS_IPC.set, appOrigin, 'tool:x', {
        hotkey: 'Command+Space',
      });
      assert.deepEqual(answer, {
        ok: true,
        value: {
          page: keysPage(0),
          errors: { hotkey: 'Every app uses that one' },
        },
      });
    });

    test('a change that names nothing, or isn’t one, is refused', async () => {
      const bad: [unknown, unknown][] = [
        ['tool:x', {}],
        ['tool:x', { enabled: false }],
        ['tool:x', null],
        ['tool:x', undefined],
        ['tool:x', 'Control+Alt+C'],
        ['tool:x', ['Control+Alt+C']],
        ['tool:x', { alias: 7 }],
        ['tool:x', { hotkey: { key: 'C' } }],
        ['tool:x', { alias: 'a'.repeat(101) }],
        [7, { alias: 'x' }],
        [undefined, { alias: 'x' }],
        ['x'.repeat(5000), { alias: 'x' }],
      ];
      for (const [itemId, change] of bad) {
        const answer = await w.invoke(KEYS_IPC.set, appOrigin, itemId, change);
        assert.equal(
          (answer as { ok: boolean }).ok,
          false,
          JSON.stringify([itemId, change]),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('the launcher page, or a page gone elsewhere, reaches none of it', async () => {
      const forbidden = { ok: false, error: { message: 'Forbidden' } };
      for (const channel of Object.values(KEYS_IPC)) {
        for (const url of [launcherOrigin, 'https://example.com/']) {
          assert.deepEqual(
            await w.invoke(channel, url, 'tool:x', { alias: 'x' }),
            forbidden,
            channel,
          );
        }
      }
      assert.deepEqual(w.calls, []);
    });
  });

  describe('Settings › Launcher’s apps that stay open', () => {
    test('one is added through the service’s own picker', async () => {
      const answer = await w.invoke(LAST_WINDOW_IPC.add, appOrigin);
      assert.deepEqual(answer, { ok: true, value: { enabled: true } });
      assert.deepEqual(w.calls, [
        { name: 'settings.addLastWindowApp', args: [] },
      ]);
    });

    test('one is taken off by its bundle id', async () => {
      const answer = await w.invoke(
        LAST_WINDOW_IPC.remove,
        appOrigin,
        'com.apple.TextEdit',
      );
      assert.deepEqual(answer, { ok: true, value: { enabled: true } });
      assert.deepEqual(w.calls, [
        { name: 'settings.removeLastWindowApp', args: ['com.apple.TextEdit'] },
      ]);
    });

    test('a bundle id that isn’t text, or is too long, is refused', async () => {
      for (const bundleId of [undefined, 7, {}, ['a'], 'x'.repeat(256)]) {
        const answer = await w.invoke(
          LAST_WINDOW_IPC.remove,
          appOrigin,
          bundleId,
        );
        assert.equal(
          (answer as { ok: boolean }).ok,
          false,
          JSON.stringify(bundleId),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('the launcher page, or a page gone elsewhere, reaches none of it', async () => {
      const forbidden = { ok: false, error: { message: 'Forbidden' } };
      for (const channel of Object.values(LAST_WINDOW_IPC)) {
        for (const url of [launcherOrigin, 'https://example.com/']) {
          assert.deepEqual(
            await w.invoke(channel, url, 'com.apple.TextEdit'),
            forbidden,
            channel,
          );
        }
      }
      assert.deepEqual(w.calls, []);
    });
  });

  describe('Settings › Launcher › File Search', () => {
    test('a folder is added through the service’s own dialog', async () => {
      const answer = await w.invoke(FILE_SEARCH_IPC.addFolder, appOrigin);
      assert.deepEqual(answer, { ok: true, value: { enabled: true } });
      assert.deepEqual(w.calls, [
        { name: 'settings.addIndexFolder', args: [] },
      ]);
    });

    test('one is taken off by the folder as the settings list it', async () => {
      const answer = await w.invoke(
        FILE_SEARCH_IPC.removeFolder,
        appOrigin,
        '/Volumes/Work',
      );
      assert.deepEqual(answer, { ok: true, value: { enabled: true } });
      assert.deepEqual(w.calls, [
        { name: 'settings.removeIndexFolder', args: ['/Volumes/Work'] },
      ]);
    });

    test('a folder that isn’t text, is empty or is too long is refused', async () => {
      for (const folder of [undefined, 7, {}, ['/a'], '', 'x'.repeat(1025)]) {
        const answer = await w.invoke(
          FILE_SEARCH_IPC.removeFolder,
          appOrigin,
          folder,
        );
        assert.equal(
          (answer as { ok: boolean }).ok,
          false,
          JSON.stringify(folder),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('Look Again and Delete Index each call their one method', async () => {
      assert.deepEqual(await w.invoke(FILE_SEARCH_IPC.lookAgain, appOrigin), {
        ok: true,
        value: { enabled: true },
      });
      assert.deepEqual(await w.invoke(FILE_SEARCH_IPC.deleteIndex, appOrigin), {
        ok: true,
        value: { enabled: true },
      });
      assert.deepEqual(w.calls, [
        { name: 'settings.lookAgainForFiles', args: [] },
        { name: 'settings.deleteFileIndex', args: [] },
      ]);
    });

    test('the Full Disk Access pane is main’s to open, asking the service nothing', async () => {
      const answer = await w.invoke(FILE_SEARCH_IPC.openFullDisk, appOrigin);
      assert.equal((answer as { ok: boolean }).ok, true);
      assert.deepEqual(w.screen, ['openFullDisk']);
      assert.deepEqual(w.calls, []);
    });

    test('the launcher page, or a page gone elsewhere, reaches none of it', async () => {
      const forbidden = { ok: false, error: { message: 'Forbidden' } };
      for (const channel of Object.values(FILE_SEARCH_IPC).filter(
        (channel) => channel !== FILE_SEARCH_IPC.changed,
      )) {
        for (const url of [launcherOrigin, 'https://example.com/']) {
          assert.deepEqual(
            await w.invoke(channel, url, '/Volumes/Work'),
            forbidden,
            channel,
          );
        }
      }
      assert.deepEqual(w.calls, []);
      assert.deepEqual(w.screen, []);
    });
  });

  describe('Settings › Launcher › Speak to Type', () => {
    test('a page of what was said is asked for, from the start or further on, searched', async () => {
      const empty = { ok: true, value: { entries: [], more: false } };
      assert.deepEqual(
        await w.invoke(SPEAK_HISTORY_IPC.history, appOrigin),
        empty,
      );
      assert.deepEqual(
        await w.invoke(SPEAK_HISTORY_IPC.history, appOrigin, 40, '  invoice '),
        empty,
      );
      // A search of only spaces searches for nothing.
      assert.deepEqual(
        await w.invoke(SPEAK_HISTORY_IPC.history, appOrigin, null, '   '),
        empty,
      );
      assert.deepEqual(w.calls, [
        { name: 'speakHistory.page', args: [{}] },
        { name: 'speakHistory.page', args: [{ before: 40, query: 'invoice' }] },
        { name: 'speakHistory.page', args: [{}] },
      ]);
    });

    test('a start that isn’t an entry’s id, or a search that isn’t one, is refused', async () => {
      for (const [before, query] of [
        [0, undefined],
        [-4, undefined],
        [1.5, undefined],
        ['12', undefined],
        [{}, undefined],
        [Number.MAX_SAFE_INTEGER + 2, undefined],
        [undefined, 7],
        [undefined, ['a']],
        [undefined, 'x'.repeat(201)],
      ]) {
        const answer = await w.invoke(
          SPEAK_HISTORY_IPC.history,
          appOrigin,
          before,
          query,
        );
        assert.equal(
          (answer as { ok: boolean }).ok,
          false,
          JSON.stringify([before, query]),
        );
      }
      assert.deepEqual(w.calls, []);
    });

    test('one thing said is deleted by its id, and the page told whether it was there', async () => {
      assert.deepEqual(await w.invoke(SPEAK_HISTORY_IPC.remove, appOrigin, 3), {
        ok: true,
        value: { removed: true },
      });
      assert.deepEqual(await w.invoke(SPEAK_HISTORY_IPC.remove, appOrigin, 9), {
        ok: true,
        value: { removed: false },
      });
      assert.deepEqual(w.calls, [
        { name: 'speakHistory.remove', args: [3] },
        { name: 'speakHistory.remove', args: [9] },
      ]);
    });

    test('anything but an id is refused, and nothing is deleted', async () => {
      for (const id of [undefined, null, 0, -1, 2.5, '3', { id: 3 }, [3]]) {
        const answer = await w.invoke(SPEAK_HISTORY_IPC.remove, appOrigin, id);
        assert.equal((answer as { ok: boolean }).ok, false, JSON.stringify(id));
      }
      assert.deepEqual(w.calls, []);
    });

    test('the history and how much was spoken are each cleared on their own', async () => {
      await w.invoke(SPEAK_HISTORY_IPC.clearHistory, appOrigin);
      await w.invoke(SPEAK_HISTORY_IPC.stats, appOrigin);
      await w.invoke(SPEAK_HISTORY_IPC.clearStats, appOrigin);
      assert.deepEqual(
        w.calls.map(({ name }) => name),
        ['speakHistory.clear', 'speakHistory.stats', 'speakHistory.clearStats'],
      );
    });

    test('the microphones it can hear are listed, whatever the page sends', async () => {
      const listed = { ok: true, value: [{ uid: 'usb-1', name: 'Desk Mic' }] };
      assert.deepEqual(
        await w.invoke(SPEAK_TO_TYPE_IPC.microphones, appOrigin),
        listed,
      );
      assert.deepEqual(
        await w.invoke(SPEAK_TO_TYPE_IPC.microphones, appOrigin, 'usb-2', {}),
        listed,
      );
      assert.deepEqual(w.calls, [
        { name: 'microphones', args: [] },
        { name: 'microphones', args: [] },
      ]);
    });

    test('the launcher page, or a page gone elsewhere, reaches none of it', async () => {
      const forbidden = { ok: false, error: { message: 'Forbidden' } };
      for (const channel of [
        ...Object.values(SPEAK_HISTORY_IPC),
        ...Object.values(SPEAK_TO_TYPE_IPC),
      ]) {
        for (const url of [launcherOrigin, 'https://example.com/']) {
          assert.deepEqual(await w.invoke(channel, url, 3), forbidden, channel);
        }
      }
      assert.deepEqual(w.calls, []);
    });
  });

  describe('no channel answers the other page', () => {
    const forbidden = { ok: false, error: { message: 'Forbidden' } };

    test('the main window can’t reach the launcher page’s', async () => {
      for (const channel of [
        ...Object.keys(LAUNCHER_PAGE_METHODS),
        ...Object.keys(LAUNCHER_GRID_METHODS),
      ]) {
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
