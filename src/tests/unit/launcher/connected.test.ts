// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's screen joined to the core over its socket: what it tells
// the core, what it does when asked and how it answers, what it refuses to
// do, and how it joins again after losing the core. First with a fake
// client, then with the released core on a real Unix socket.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import type { CoreClient, CoreEvent } from 'offlane-core/client';
import type { CarryOut, LauncherFace } from 'offlane-core/dist/core.js';
import { launcherTopicNames } from 'offlane-core/shared/core/launcherApi';
import type { Topic } from 'offlane-core/shared/core/topics';
import {
  type EdgeTrayState,
  trayState,
} from 'offlane-core/shared/launcher/edgeTray';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';
import type { CoreMain } from '../../../main/core';
import { coreSocketPath, reachCore } from '../../../main/core/connect';
import {
  apiOf,
  CORE_API_FILE,
  forwardEvents,
  pageTopics,
} from '../../../main/ipc/adapter';
import {
  type EdgeTrayScreen,
  localLink,
  type OverlayScreen,
} from '../../../main/launcher/screen/link';
import {
  connectedScreen,
  lookOf,
  MAX_SELECTION,
  menuBackgroundOf,
  menuOf,
  SCREEN_TOPICS,
  type ScreenClient,
} from '../../../main/launcher/screen/connected';
import {
  EDGE_TRAY_EMPTY,
  EDGE_TRAY_METHODS,
  EDGE_TRAY_TOPIC,
} from '../../../shared/launcher/edgeTray';
import { OVERLAY_REQUESTS } from '../../../shared/launcher/overlay';
import { FILE_SEARCH_IPC } from '../../../shared/launcher/fileSearch';
import { PREPARING_IPC } from '../../../shared/launcher/preparing';
import { UNDO_NEXT_IPC } from '../../../shared/launcher/undoNext';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

/** The description of the API of the core the app ships. */
const shipped = apiOf(
  JSON.parse(readFileSync(path.join(builtCoreDir, CORE_API_FILE), 'utf8')),
);
const topics = launcherTopicNames.filter((topic) =>
  shipped.topics.has(topic),
) as Topic[];
const panelTopics = pageTopics(shipped, 'launcher');

/** Lets what was started finish. */
const settle = async (times = 3) => {
  for (let i = 0; i < times; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

/** The look until the core says otherwise, and from a core that says
 *  nothing of how the panel is drawn. */
const PLAIN_LOOK = {
  showInMenuBar: false,
  showOn: 'cursor',
  returnAfter: 0,
  interfaceSize: 'default',
  slimStart: false,
};

type Listener = (...args: never[]) => void;

/** The app's connection to the core, answering from `answers`, keeping
 *  every call, and told events and states by the test. */
class FakeClient implements ScreenClient {
  state: CoreClient['state'] = 'connected';
  readonly calls: { method: string; params: unknown }[] = [];
  readonly subscribed: Topic[][] = [];
  private readonly listeners = new Map<string, Set<Listener>>();
  constructor(
    private readonly answers: Record<string, (params: unknown) => unknown> = {},
  ) {}
  call = (async (method: string, params?: unknown) => {
    this.calls.push({ method, params });
    if (this.state !== 'connected') throw new Error('Not connected');
    return this.answers[method]?.(params);
  }) as ScreenClient['call'];
  subscribe = async (given: readonly Topic[]) => {
    this.subscribed.push([...given]);
    return [...given];
  };
  on = ((name: string, listener: Listener) => {
    const set = this.listeners.get(name) ?? new Set();
    set.add(listener);
    this.listeners.set(name, set);
    return () => set.delete(listener);
  }) as ScreenClient['on'];
  event(topic: string, data: unknown) {
    for (const listener of this.listeners.get('event') ?? []) {
      (listener as (event: CoreEvent) => void)({ topic, data });
    }
  }
  become(state: CoreClient['state']) {
    this.state = state;
    for (const listener of this.listeners.get('state') ?? []) {
      (listener as (state: CoreClient['state']) => void)(state);
    }
  }
  /** The calls of one method, by their params. */
  of(method: string): unknown[] {
    return this.calls
      .filter((call) => call.method === method)
      .map(({ params }) => params);
  }
}

/** The screen's face, keeping what it is asked to do. */
function fakeFace(overrides: Partial<LauncherFace> = {}) {
  const done: { what: string; args: unknown[] }[] = [];
  const keep =
    (what: string, answer?: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      done.push({ what, args });
      return answer?.(...args);
    };
  let menuBar = false;
  const presses = new Map<string, () => void>();
  const face: LauncherFace = {
    publish: keep('publish'),
    visible: () => false,
    turnOn: keep('turnOn'),
    turnOff: keep('turnOff'),
    holdHotkey: keep('holdHotkey', () => true) as LauncherFace['holdHotkey'],
    hotkey: () => null,
    registerHotkey: keep('registerHotkey', (accelerator, onPress) => {
      presses.set(accelerator as string, onPress as () => void);
      return { ok: accelerator !== 'Cmd+Taken' };
    }) as LauncherFace['registerHotkey'],
    unregisterHotkey: keep('unregisterHotkey'),
    syncMenuBar: keep('syncMenuBar', () => {
      menuBar = true;
    }) as LauncherFace['syncMenuBar'],
    menuBarShown: () => menuBar,
    choose: keep('choose', async () => [
      '/Users/a/one.mov',
    ]) as LauncherFace['choose'],
    canPaste: () => true,
    pasteReady: () => false,
    selectedText: keep(
      'selectedText',
      async () => 'picked',
    ) as LauncherFace['selectedText'],
    trusted: keep('trusted', () => true) as LauncherFace['trusted'],
    openAtLogin: () => 'off',
    setOpenAtLogin: keep('setOpenAtLogin'),
    afterFirstPaint: (fn) => fn(),
    followRun: keep('followRun'),
    runsChanged: keep('runsChanged'),
    ...overrides,
  };
  const did = (what: string) =>
    done.filter((entry) => entry.what === what).map(({ args }) => args);
  return { face, did, presses };
}

/** Effects carried out, kept. */
function fakeCarryOut(ok = true) {
  const carried: Effect[][] = [];
  const carryOut: CarryOut = async (effects) => {
    carried.push(effects);
    return ok;
  };
  return { carryOut, carried };
}

/** A screen joined on a fake client. */
async function joined(
  answers?: Record<string, (params: unknown) => unknown>,
  overrides?: Partial<LauncherFace>,
) {
  const client = new FakeClient(answers);
  const link = connectedScreen({ client, topics, pageTopics: panelTopics });
  const face = fakeFace(overrides);
  const carry = fakeCarryOut();
  link.join(face.face, carry.carryOut);
  await settle();
  return { client, link, ...face, ...carry };
}

/** Overlays that keep what they are asked to show and hide. */
function fakeOverlayScreen() {
  const drawn: unknown[][] = [];
  const screen: OverlayScreen = {
    show: (view) => void drawn.push(['show', view]),
    hide: (id) => void drawn.push(['hide', id]),
    hideAll: () => void drawn.push(['hideAll']),
  };
  return { screen, drawn };
}

const NOTE = {
  type: 'overlay',
  id: 'sound',
  place: { at: 'bottom' },
  content: { kind: 'hud', title: 'Microphones Muted' },
  clickThrough: true,
  ms: 1500,
};

describe('the overlays the core asks its screen for', () => {
  const withOverlays = async () => {
    const lines: string[] = [];
    const client = new FakeClient();
    const link = connectedScreen({
      client,
      topics,
      pageTopics: panelTopics,
      log: (line) => void lines.push(line),
    });
    const overlays = fakeOverlayScreen();
    link.overlays(overlays.screen);
    const face = fakeFace();
    link.join(face.face, fakeCarryOut().carryOut);
    await settle();
    const ask = async (asked: unknown) => {
      client.event(SCREEN_TOPICS.screen, asked);
      await settle();
    };
    return { client, link, lines, ask, ...overlays, ...face };
  };

  test('one asked for is shown, and told to go by its id', async () => {
    const { ask, drawn, lines } = await withOverlays();
    await ask({ request: OVERLAY_REQUESTS.show, view: NOTE });
    await ask({ request: OVERLAY_REQUESTS.hide, id: 'sound' });
    assert.deepEqual(drawn, [
      ['show', NOTE],
      ['hide', 'sound'],
    ]);
    assert.deepEqual(lines, []);
  });

  test('only what an overlay holds reaches the screen', async () => {
    const { ask, drawn } = await withOverlays();
    await ask({
      request: OVERLAY_REQUESTS.show,
      view: { ...NOTE, path: '/Users/a/notes.txt', ms: 1e12 },
    });
    assert.deepEqual(drawn, [['show', { ...NOTE, ms: 60_000 }]]);
  });

  test('what isn’t an overlay is refused, and said', async () => {
    const { ask, drawn, lines } = await withOverlays();
    await ask({ request: OVERLAY_REQUESTS.show, view: { ...NOTE, id: '' } });
    await ask({ request: OVERLAY_REQUESTS.show });
    await ask({
      request: OVERLAY_REQUESTS.show,
      view: { ...NOTE, content: { kind: 'web', url: 'https://example.com' } },
    });
    await ask({ request: OVERLAY_REQUESTS.hide, id: 7 });
    await ask({ request: OVERLAY_REQUESTS.hide });
    assert.deepEqual(drawn, []);
    assert.equal(lines.length, 5);
    for (const line of lines) assert.match(line, /not understood/);
  });

  test('a press is told to the core, with the overlay and the row', async () => {
    const { client, link } = await withOverlays();
    link.overlayPressed('windows', 'w2');
    link.overlayPressed('sound', null);
    await settle();
    assert.deepEqual(client.of(OVERLAY_REQUESTS.pressed), [
      { id: 'windows', itemId: 'w2' },
      { id: 'sound', itemId: null },
    ]);
  });

  test('a key or a drag on a grid is told to the core, with the grid', async () => {
    const { client, link } = await withOverlays();
    link.overlayInput('window-grid', { key: 'left', shift: true });
    link.overlayInput('window-grid', { drag: 'end', x: 1500, y: 300 });
    await settle();
    assert.deepEqual(client.of(OVERLAY_REQUESTS.input), [
      { id: 'window-grid', input: { key: 'left', shift: true } },
      { id: 'window-grid', input: { drag: 'end', x: 1500, y: 300 } },
    ]);
  });

  test('a grid the core asks for reaches the screen', async () => {
    const { ask, drawn } = await withOverlays();
    const view = {
      type: 'overlay',
      id: 'window-grid',
      place: { frame: { x: 0, y: 25, width: 1440, height: 875 } },
      content: {
        kind: 'grid',
        columns: 6,
        rows: 4,
        selected: { column: 0, row: 0, columns: 3, rows: 4 },
        title: 'Drag across the cells.',
      },
      clickThrough: false,
    };
    await ask({ request: OVERLAY_REQUESTS.show, view });
    assert.deepEqual(drawn, [['show', view]]);
  });

  test('a press while the core is away is told to nobody', async () => {
    const { client, link } = await withOverlays();
    client.become('reconnecting');
    link.overlayPressed('windows', 'w2');
    await settle();
    assert.deepEqual(client.of(OVERLAY_REQUESTS.pressed), []);
  });

  test('all go when the core’s connection does', async () => {
    const { client, ask, drawn } = await withOverlays();
    await ask({ request: OVERLAY_REQUESTS.show, view: NOTE });
    client.become('reconnecting');
    assert.deepEqual(drawn.at(-1), ['hideAll']);
  });

  test('all go when the launcher is turned off', async () => {
    const { ask, drawn } = await withOverlays();
    await ask({ request: 'turnOff' });
    assert.deepEqual(drawn, [['hideAll']]);
  });

  test('all go when another screen takes the launcher, and no more show', async () => {
    const { client, ask, drawn } = await withOverlays();
    client.event(SCREEN_TOPICS.detached, {});
    assert.deepEqual(drawn, [['hideAll']]);
    await ask({ request: OVERLAY_REQUESTS.show, view: NOTE });
    assert.deepEqual(drawn, [['hideAll']]);
  });

  test('all go when the screen stands down, and none show until it is back', async () => {
    const { link, ask, drawn } = await withOverlays();
    link.leave();
    assert.deepEqual(drawn, [['hideAll']]);
    await ask({ request: OVERLAY_REQUESTS.show, view: NOTE });
    assert.deepEqual(drawn, [['hideAll']]);
    await link.rejoin();
    await ask({ request: OVERLAY_REQUESTS.show, view: NOTE });
    assert.deepEqual(drawn.at(-1), ['show', NOTE]);
  });

  test('asked for before the screen has anywhere to show one, it is let go', async () => {
    const { client, lines } = await (async () => {
      const kept: string[] = [];
      const fake = new FakeClient();
      const link = connectedScreen({
        client: fake,
        topics,
        pageTopics: panelTopics,
        log: (line) => void kept.push(line),
      });
      link.join(fakeFace().face, fakeCarryOut().carryOut);
      await settle();
      return { client: fake, lines: kept };
    })();
    client.event(SCREEN_TOPICS.screen, {
      request: OVERLAY_REQUESTS.show,
      view: NOTE,
    });
    await settle();
    assert.deepEqual(lines, []);
  });

  test('the overlays are given a screen only once', async () => {
    const { link } = await withOverlays();
    assert.throws(() => link.overlays(fakeOverlayScreen().screen));
  });

  test('the service in the app’s own process asks for none', () => {
    const link = localLink({ service: {} } as never);
    link.overlays(fakeOverlayScreen().screen);
    link.overlayPressed('sound', null);
    link.overlayInput('window-grid', { key: 'escape' });
  });
});

describe('the launcher’s screen joins the core', () => {
  test('it follows the launcher’s topics, then says it is the screen', async () => {
    const { client } = await joined();
    assert.deepEqual(client.subscribed, [topics]);
    const order = client.calls.map(({ method }) => method);
    assert.equal(order[0], 'launcher.attach');
    assert.deepEqual(client.of('launcher.context')[0], {
      canPaste: true,
      pasteReady: false,
      trusted: true,
      openAtLogin: 'off',
      visible: false,
      menuBar: false,
    });
    // The main window has drawn (the fake draws at once).
    assert.deepEqual(client.of('launcher.context')[1], { firstPaint: true });
  });

  test('every launcher topic the core describes is followed', () => {
    assert.deepEqual([...topics].sort(), [...launcherTopicNames].sort());
  });

  test('only one screen joins', async () => {
    const { link, face, carryOut } = await joined();
    assert.throws(() => link.join(face, carryOut));
  });
});

describe('what the core tells the screen', () => {
  test('the panel’s topics go to its page as they are', async () => {
    const { client, did } = await joined();
    for (const topic of panelTopics) client.event(topic, { from: topic });
    assert.deepEqual(
      did('publish'),
      panelTopics.map((topic) => [topic, { from: topic }]),
    );
    assert.ok(panelTopics.includes(LAUNCHER_IPC.results as Topic));
  });

  test('what ⌘Z would undo now goes to its page as it comes', async () => {
    assert.ok(panelTopics.includes(UNDO_NEXT_IPC.changed as Topic));
    const { client, did } = await joined();
    const next = { what: 'run', runId: 'r1', until: 1_800_000_000_000 };
    client.event(UNDO_NEXT_IPC.changed, next);
    assert.deepEqual(did('publish'), [[UNDO_NEXT_IPC.changed, next]]);
  });

  test('what is meant for main never reaches the page', async () => {
    const { client, did } = await joined();
    assert.deepEqual(
      panelTopics.filter((topic) =>
        (Object.values(SCREEN_TOPICS) as string[]).includes(topic),
      ),
      [],
    );
    client.event(SCREEN_TOPICS.screen, { request: 'runsChanged' });
    client.event(SCREEN_TOPICS.settings, {
      showInMenuBar: true,
      showOn: 'cursor',
    });
    client.event(SCREEN_TOPICS.menu, menu());
    client.event('dl:job-updated', { id: 'x' });
    client.event('launcher:made-up', {});
    // Of the settings, the page is told only that they changed.
    assert.deepEqual(did('publish'), [[PREPARING_IPC.changed, null]]);
  });

  test('settings changed: the page is told so, and given none of them', async () => {
    const { client, did } = await joined();
    const settings = {
      showInMenuBar: true,
      showOn: 'cursor',
      fileIndexFolders: ['/Users/someone/Work'],
    };
    client.event(SCREEN_TOPICS.settings, settings);
    // Even settings it can't draw by: the file index's count may have.
    client.event(SCREEN_TOPICS.settings, null);
    assert.deepEqual(did('publish'), [
      [PREPARING_IPC.changed, null],
      [PREPARING_IPC.changed, null],
    ]);
    assert.ok(!JSON.stringify(did('publish')).includes('/Users/'));
  });

  test('settings: the screen draws by them, and says whether the icon shows', async () => {
    const { client, link, did } = await joined();
    assert.deepEqual(link.look(), PLAIN_LOOK);
    client.event(SCREEN_TOPICS.settings, {
      showInMenuBar: true,
      showOn: 'key-window',
      extra: 1,
    });
    await settle();
    assert.deepEqual(link.look(), {
      ...PLAIN_LOOK,
      showInMenuBar: true,
      showOn: 'key-window',
    });
    assert.equal(did('syncMenuBar').length, 1);
    assert.deepEqual(client.of('launcher.context').at(-1), { menuBar: true });
    // Told again, unchanged: the icon is redrawn, the core told nothing.
    const told = client.of('launcher.context').length;
    client.event(SCREEN_TOPICS.settings, {
      showInMenuBar: true,
      showOn: 'key-window',
    });
    await settle();
    assert.equal(client.of('launcher.context').length, told);
    // How the panel is drawn and kept, as a core that has them says.
    client.event(SCREEN_TOPICS.settings, {
      showInMenuBar: true,
      showOn: 'key-window',
      returnAfter: 90,
      interfaceSize: 'large',
      slimStart: true,
    });
    await settle();
    assert.deepEqual(link.look(), {
      showInMenuBar: true,
      showOn: 'key-window',
      returnAfter: 90,
      interfaceSize: 'large',
      slimStart: true,
    });
  });

  test('settings or a menu that aren’t whole are left alone', async () => {
    const { client, link, did } = await joined();
    for (const bad of [
      null,
      'x',
      { showInMenuBar: 'yes', showOn: 'cursor' },
      { showInMenuBar: true, showOn: 'elsewhere' },
    ]) {
      client.event(SCREEN_TOPICS.settings, bad);
    }
    client.event(SCREEN_TOPICS.menu, { ...menu(), timers: 1 });
    assert.deepEqual(link.look(), PLAIN_LOOK);
    assert.equal(link.nextTimer(), null);
    assert.equal(did('syncMenuBar').length, 0);
  });

  test('the menu: its timer from what was told, its lines asked afresh', async () => {
    const asked = {
      ...menu(),
      timers: [{ id: 't1', name: 'Tea', ends: '15:42' }],
    };
    const { client, link } = await joined({
      'launcher.menu': () => asked,
    });
    client.event(SCREEN_TOPICS.menu, { ...menu(), nextTimer: 5000 });
    assert.equal(link.nextTimer(), 5000);
    const drawn = await link.menu('Alt+Space');
    assert.deepEqual(client.of('launcher.menu'), [{ hotkey: 'Alt+Space' }]);
    assert.deepEqual(drawn.timers, asked.timers);
    // The core gone: the last it said.
    client.become('reconnecting');
    assert.deepEqual((await link.menu(null)).timers, asked.timers);
  });

  test('the microphones muted, as each menu the core tells says', async () => {
    const { client, link, did } = await joined();
    assert.equal(link.micsMuted(), false);
    client.event(SCREEN_TOPICS.menu, { ...menu(), micsMuted: true });
    assert.equal(link.micsMuted(), true);
    // The icon is redrawn, for its sign.
    assert.equal(did('syncMenuBar').length, 1);
    client.event(SCREEN_TOPICS.menu, menu());
    assert.equal(link.micsMuted(), false);
    // Anything but true isn't a menu, and changes nothing.
    client.event(SCREEN_TOPICS.menu, { ...menu(), micsMuted: 'yes' });
    assert.equal(link.micsMuted(), false);
    assert.equal(did('syncMenuBar').length, 2);
  });

  const SESSION = {
    goal: 'Write the report',
    list: '',
    onBreak: false,
    until: 3_000_000,
    endsAt: 3_000_000,
    left: 1_500_000,
  };

  test('the work session under way, as each menu the core tells says', async () => {
    const { client, link, did } = await joined();
    assert.equal(link.workSession(), null);
    client.event(SCREEN_TOPICS.menu, { ...menu(), workSession: SESSION });
    assert.deepEqual(link.workSession(), SESSION);
    // The icon is redrawn, for its countdown.
    assert.equal(did('syncMenuBar').length, 1);
    client.event(SCREEN_TOPICS.menu, menu());
    assert.equal(link.workSession(), null);
    // One that can't be drawn is left out; the rest of the menu isn't.
    client.event(SCREEN_TOPICS.menu, {
      ...menu(),
      timers: [{ id: 't', name: 'Tea', ends: '15:42' }],
      workSession: { ...SESSION, until: 'soon' },
    });
    assert.equal(link.workSession(), null);
    assert.equal((await link.menu(null)).timers.length, 1);
  });

  test('the session’s commands, from the menu bar, run by their links', async () => {
    const { client, link } = await joined();
    link.runWorkSession('view');
    link.runWorkSession('break');
    link.runWorkSession('resume');
    await settle();
    assert.deepEqual(client.of('launcher.deepLink'), [
      { url: 'offlane://run/command:work-session' },
      { url: 'offlane://run/command:work-session-break' },
      { url: 'offlane://run/command:work-session-resume' },
    ]);
  });

  const READING = {
    title: 'The quarterly report is in',
    paused: false,
    speed: 1.25,
    speedText: '1.25×',
  };

  test('what is read aloud, as each menu the core tells says', async () => {
    const { client, link, did } = await joined();
    assert.equal(link.reading(), null);
    client.event(SCREEN_TOPICS.menu, { ...menu(), reading: READING });
    assert.deepEqual(link.reading(), READING);
    // The icon is redrawn, as it shows while something is read.
    assert.equal(did('syncMenuBar').length, 1);
    client.event(SCREEN_TOPICS.menu, menu());
    assert.equal(link.reading(), null);
    // One that can't be drawn is left out; the rest of the menu isn't.
    client.event(SCREEN_TOPICS.menu, {
      ...menu(),
      timers: [{ id: 't', name: 'Tea', ends: '15:42' }],
      reading: { ...READING, speed: 40 },
    });
    assert.equal(link.reading(), null);
    assert.equal((await link.menu(null)).timers.length, 1);
    // The speed is written here, whatever the core said of it.
    client.event(SCREEN_TOPICS.menu, {
      ...menu(),
      reading: { ...READING, speedText: 'Fast!' },
    });
    assert.equal(link.reading()?.speedText, '1.25×');
  });

  test('Read Aloud’s commands, from the menu bar, run by their links', async () => {
    const { client, link } = await joined();
    link.runReading('pause');
    link.runReading('faster');
    link.runReading('slower');
    link.runReading('stop');
    await settle();
    assert.deepEqual(client.of('launcher.deepLink'), [
      { url: 'offlane://run/command:pause-reading' },
      { url: 'offlane://run/command:read-faster' },
      { url: 'offlane://run/command:read-slower' },
      { url: 'offlane://run/command:stop-reading' },
    ]);
  });

  test('ending a session with work left, once the person is sure', async () => {
    let running = true;
    const { client, link } = await joined({
      'launcher.deepLink': () => {
        // The core asks again the first time; the second ends it.
        if (client.of('launcher.deepLink').length > 1) running = false;
      },
      'launcher.menu': () => ({
        ...menu(),
        ...(running && { workSession: SESSION }),
      }),
    });
    const END = { url: 'offlane://run/command:end-work-session' };
    await link.endWorkSession(true);
    assert.deepEqual(client.of('launcher.deepLink'), [END, END]);
    assert.equal(running, false);
  });

  test('a session that ended meanwhile isn’t ended twice', async () => {
    const { client, link } = await joined({
      'launcher.menu': () => menu(),
    });
    await link.endWorkSession(true);
    assert.equal(client.of('launcher.deepLink').length, 1);
  });

  test('without the person being sure, the core is asked once', async () => {
    const { client, link } = await joined({
      'launcher.menu': () => ({ ...menu(), workSession: SESSION }),
    });
    await link.endWorkSession(false);
    assert.equal(client.of('launcher.deepLink').length, 1);
    assert.equal(client.of('launcher.menu').length, 0);
  });

  test('ending a session never rejects, and asks nothing of a core away', async () => {
    const { client, link } = await joined({
      'launcher.deepLink': () => {
        throw new Error('That link doesn’t run anything');
      },
    });
    await link.endWorkSession(true);
    assert.equal(client.of('launcher.menu').length, 0);
    client.become('reconnecting');
    const before = client.calls.length;
    await link.endWorkSession(true);
    assert.equal(client.calls.length, before);
  });
});

describe('what the core asks of the screen', () => {
  const ask = (client: FakeClient, request: Record<string, unknown>) =>
    client.event(SCREEN_TOPICS.screen, request);

  test('the panel is made, or let go of', async () => {
    const { client, did } = await joined();
    ask(client, { request: 'turnOn' });
    ask(client, { request: 'turnOff' });
    assert.equal(did('turnOn').length, 1);
    assert.equal(did('turnOff').length, 1);
  });

  test('the hotkey: taken, and answered by its request’s id', async () => {
    const { client } = await joined(undefined, {
      holdHotkey: async () => false,
    });
    ask(client, { request: 'holdHotkey', id: 'h1', accelerator: 'Alt+Space' });
    await settle();
    assert.deepEqual(client.of('launcher.hotkeyResult'), [
      { id: 'h1', ok: false },
    ]);
  });

  test('an item’s hotkey: taken, pressed, let go of', async () => {
    const { client, did, presses } = await joined();
    ask(client, { request: 'registerHotkey', id: 'r1', accelerator: 'Cmd+1' });
    ask(client, {
      request: 'registerHotkey',
      id: 'r2',
      accelerator: 'Cmd+Taken',
    });
    await settle();
    assert.deepEqual(client.of('launcher.hotkeyResult'), [
      { id: 'r1', ok: true },
      { id: 'r2', ok: false },
    ]);
    presses.get('Cmd+1')!();
    assert.deepEqual(client.of('launcher.hotkeyPressed'), [
      { accelerator: 'Cmd+1' },
    ]);
    ask(client, { request: 'unregisterHotkey', accelerator: 'Cmd+1' });
    assert.deepEqual(did('unregisterHotkey'), [['Cmd+1']]);
  });

  test('a hotkey it wasn’t given, or never asked for, isn’t let go of', async () => {
    const { client, did } = await joined();
    ask(client, {
      request: 'registerHotkey',
      id: 'r2',
      accelerator: 'Cmd+Taken',
    });
    await settle();
    // Another app's, which this screen never held.
    ask(client, { request: 'unregisterHotkey', accelerator: 'Cmd+Taken' });
    ask(client, { request: 'unregisterHotkey', accelerator: 'Alt+Space' });
    assert.deepEqual(did('unregisterHotkey'), []);
  });

  test('a dialog: what was chosen, nothing, or an app', async () => {
    let chosen: string[] = ['/Users/a/one.mov', '/Users/a/two.mov'];
    const { client } = await joined(undefined, {
      choose: async () => chosen,
    });
    ask(client, { request: 'choose', id: 'c1', choice: 'files' });
    await settle();
    chosen = [];
    ask(client, { request: 'choose', id: 'c2', choice: 'files' });
    await settle();
    chosen = ['/Applications/Notes.app'];
    ask(client, { request: 'choose', id: 'c3', choice: 'app' });
    await settle();
    assert.deepEqual(client.of('launcher.chosen'), [
      { id: 'c1', paths: ['/Users/a/one.mov', '/Users/a/two.mov'] },
      { id: 'c2', cancelled: true },
      { id: 'c3', app: '/Applications/Notes.app' },
    ]);
  });

  test('a dialog that isn’t one of the app’s is never shown', async () => {
    const { client, did } = await joined();
    for (const choice of ['anything', 'constructor', '__proto__', 7]) {
      ask(client, { request: 'choose', id: 'c1', choice });
    }
    await settle();
    assert.deepEqual(did('choose'), []);
    assert.deepEqual(client.of('launcher.chosen'), []);
  });

  test('the selection, cut to what the core takes', async () => {
    const long = 'x'.repeat(MAX_SELECTION + 10);
    let text: string | null = long;
    const { client } = await joined(undefined, {
      selectedText: async () => text,
    });
    ask(client, { request: 'selection', id: 's1' });
    await settle();
    text = null;
    ask(client, { request: 'selection', id: 's2' });
    await settle();
    const told = client
      .of('launcher.context')
      .filter((context) => 'selection' in (context as object));
    assert.deepEqual(told, [
      { selection: { id: 's1', text: 'x'.repeat(MAX_SELECTION) } },
      { selection: { id: 's2', text: null } },
    ]);
  });

  test('effects the core started: carried out, and said whether they were', async () => {
    const effects: Effect[] = [{ type: 'hide' } as unknown as Effect];
    const { client, carried } = await joined();
    ask(client, { request: 'effects', id: 'e1', effects });
    await settle();
    assert.deepEqual(carried, [effects]);
    assert.deepEqual(client.of('launcher.carriedOut'), [
      { id: 'e1', ok: true },
    ]);
  });

  test('Accessibility and Open at Login, then how they stand', async () => {
    let atLogin: 'on' | 'off' = 'off';
    const asked: boolean[] = [];
    const { client } = await joined(undefined, {
      // macOS says yes once it has asked the person.
      trusted: (ask) => {
        asked.push(ask);
        return ask;
      },
      openAtLogin: () => atLogin,
      setOpenAtLogin: (on) => {
        atLogin = on ? 'on' : 'off';
      },
    });
    ask(client, { request: 'askAccessibility' });
    ask(client, { request: 'openAtLogin', on: true });
    await settle();
    assert.deepEqual(asked, [false, true]);
    // After what was said on joining (not trusted, off) and the first frame.
    assert.deepEqual(client.of('launcher.context').slice(2), [
      { trusted: true },
      { openAtLogin: 'on' },
    ]);
  });

  test('a run followed, and moving on', async () => {
    const { client, did } = await joined();
    ask(client, { request: 'followRun', runId: 'run-1' });
    ask(client, { request: 'runsChanged' });
    assert.deepEqual(did('followRun'), [['run-1']]);
    assert.equal(did('runsChanged').length, 1);
  });

  test('a request that isn’t whole does nothing and is answered by nothing', async () => {
    const { client, did, carried } = await joined();
    const before = client.calls.length;
    for (const bad of [
      { request: 'holdHotkey', accelerator: 'Alt+Space' },
      { request: 'holdHotkey', id: '', accelerator: 'Alt+Space' },
      { request: 'holdHotkey', id: 'x'.repeat(65), accelerator: 'Alt+Space' },
      { request: 'registerHotkey', id: 'r', accelerator: 'K'.repeat(101) },
      { request: 'registerHotkey', id: 'r', accelerator: 3 },
      { request: 'choose', choice: 'files' },
      { request: 'selection' },
      { request: 'effects', id: 'e', effects: 'hide' },
      { request: 'openAtLogin', on: 'yes' },
      { request: 'followRun', runId: 4 },
      { request: 'eraseEverything' },
    ]) {
      ask(client, bad);
    }
    client.event(SCREEN_TOPICS.screen, ['turnOn']);
    client.event(SCREEN_TOPICS.screen, null);
    await settle();
    assert.equal(client.calls.length, before);
    for (const what of [
      'holdHotkey',
      'registerHotkey',
      'choose',
      'selectedText',
      'setOpenAtLogin',
      'followRun',
      'turnOn',
    ]) {
      assert.deepEqual(did(what), [], what);
    }
    assert.deepEqual(carried, []);
  });
});

describe('whether the panel shows what it had', () => {
  test('is the core’s answer', async () => {
    let kept = true;
    const { link } = await joined({ 'launcher.shown': () => ({ kept }) });
    assert.equal(await link.shown(), true);
    kept = false;
    assert.equal(await link.shown(), false);
  });

  test('is no where the core doesn’t say, fails or is away', async () => {
    const quiet = await joined();
    assert.equal(await quiet.link.shown(), false);
    const odd = await joined({ 'launcher.shown': () => ({ kept: 'yes' }) });
    assert.equal(await odd.link.shown(), false);
    const failing = await joined({
      'launcher.shown': () => {
        throw new Error('no');
      },
    });
    assert.equal(await failing.link.shown(), false);
    failing.client.state = 'reconnecting';
    assert.equal(failing.link.shown(), false);
  });
});

describe('the screen’s own calls', () => {
  test('shown: how pasting stands, then that it shows', async () => {
    let ready = false;
    const { client, link } = await joined(undefined, {
      pasteReady: () => ready,
    });
    ready = true;
    link.shown();
    link.hidden();
    await settle();
    const after = client.calls.slice(-3).map(({ method, params }) => ({
      method,
      params,
    }));
    assert.deepEqual(after, [
      { method: 'launcher.context', params: { pasteReady: true } },
      { method: 'launcher.shown', params: undefined },
      { method: 'launcher.hidden', params: undefined },
    ]);
  });

  test('each goes to its method, by what it names', async () => {
    const { client, link } = await joined({
      'launcher.pillOf': () => ({ title: 'Compress' }),
      'launcher.launcherPaths': () => ['/Users/a/x.mov'],
    });
    link.holdHistory(true);
    link.cancelTimer('t1');
    link.pauseClipboard();
    link.resumeClipboard();
    link.stopAwake();
    link.unmuteMics();
    link.say('Done');
    assert.deepEqual(await link.pillOf('run-1'), { title: 'Compress' });
    assert.deepEqual(await link.launcherPaths({ jobs: ['j'] }), [
      '/Users/a/x.mov',
    ]);
    await link.holdFiles(['/Users/a/x.mov'], 'dock');
    await link.windowActions([{ token: 't' }]);
    await link.openPage('/history');
    // What joining asked (the gauges as they are) is left out.
    const made = client.calls
      .filter(
        ({ method }) =>
          method !== 'launcher.context' && method !== 'launcher.gauges',
      )
      .slice(1);
    assert.deepEqual(made, [
      { method: 'launcher.holdHistory', params: { on: true } },
      { method: 'launcher.cancelTimer', params: { id: 't1' } },
      { method: 'launcher.pauseClipboard', params: undefined },
      { method: 'launcher.resumeClipboard', params: undefined },
      {
        method: 'launcher.deepLink',
        params: { url: 'offlane://run/command:system-stay-awake-stop' },
      },
      {
        method: 'launcher.deepLink',
        params: { url: 'offlane://run/command:unmute-microphones' },
      },
      { method: 'launcher.say', params: { note: 'Done' } },
      { method: 'launcher.pillOf', params: { runId: 'run-1' } },
      { method: 'launcher.launcherPaths', params: { jobs: ['j'] } },
      {
        method: 'launcher.holdFiles',
        params: { paths: ['/Users/a/x.mov'], add: false, via: 'dock' },
      },
      { method: 'launcher.windowActions', params: { given: [{ token: 't' }] } },
      { method: 'launcher.openPage', params: { route: '/history' } },
    ]);
  });

  test('a pill the core can’t say is no pill', async () => {
    const { link } = await joined({
      'launcher.pillOf': () => {
        throw new Error('gone');
      },
    });
    assert.equal(await link.pillOf('run-1'), null);
  });
});

describe('files shown on the screen of the moment', () => {
  const PATHS = ['/Users/a/x.pdf'];

  test('asked while stood down, never joined: shown when the core says so', async () => {
    const client = new FakeClient({
      'launcher.holdFiles': () => ({ shown: true, files: [] }),
    });
    const link = connectedScreen({ client, topics, pageTopics: panelTopics });
    assert.equal(await link.showHolding(PATHS), true);
    assert.deepEqual(client.calls, [
      {
        method: 'launcher.holdFiles',
        params: { paths: PATHS, add: false, via: 'dock', show: true },
      },
    ]);
  });

  test('asked after standing down: the core is still asked', async () => {
    const { client, link } = await joined({
      'launcher.holdFiles': () => ({ shown: true }),
    });
    link.leave();
    assert.equal(await link.showHolding(PATHS), true);
    assert.equal(client.of('launcher.holdFiles').length, 1);
  });

  test('not shown, or an answer that doesn’t say: not taken', async () => {
    for (const answer of [{ shown: false }, null, { files: [] }, 'yes']) {
      const client = new FakeClient({ 'launcher.holdFiles': () => answer });
      const link = connectedScreen({ client, topics, pageTopics: panelTopics });
      assert.equal(await link.showHolding(PATHS), false);
    }
  });

  test('without the core, it rejects', async () => {
    const client = new FakeClient();
    client.state = 'reconnecting';
    const link = connectedScreen({ client, topics, pageTopics: panelTopics });
    await assert.rejects(link.showHolding(PATHS), /Not connected/);
  });

  test('with the core in the app’s process, no other screen shows it', async () => {
    const link = localLink({ service: {} } as never);
    assert.equal(await link.showHolding(PATHS), false);
  });
});

describe('losing the core and finding it again', () => {
  test('item hotkeys are let go of; joined again, it says it all again', async () => {
    const { client, did } = await joined();
    client.event(SCREEN_TOPICS.screen, {
      request: 'registerHotkey',
      id: 'r1',
      accelerator: 'Cmd+1',
    });
    await settle();
    client.become('reconnecting');
    assert.deepEqual(did('unregisterHotkey'), [['Cmd+1']]);
    // Said while away: nothing is sent.
    const away = client.calls.length;
    client.event(SCREEN_TOPICS.menu, menu());
    assert.equal(client.calls.length, away);

    client.become('connected');
    await settle();
    assert.equal(client.of('launcher.attach').length, 2);
    // Everything is told again, as the core has forgotten it.
    assert.deepEqual(client.of('launcher.context').at(-2), {
      canPaste: true,
      pasteReady: false,
      trusted: true,
      openAtLogin: 'off',
      visible: false,
      menuBar: true,
    });
  });

  test('another screen took it: this one lets go, and doesn’t take it back', async () => {
    const { client, did } = await joined();
    client.event(SCREEN_TOPICS.screen, {
      request: 'registerHotkey',
      id: 'r1',
      accelerator: 'Cmd+1',
    });
    await settle();
    client.event(SCREEN_TOPICS.detached, null);
    assert.equal(did('turnOff').length, 1);
    assert.deepEqual(did('unregisterHotkey'), [['Cmd+1']]);
    // Nothing it is asked now is done.
    client.event(SCREEN_TOPICS.screen, { request: 'turnOn' });
    client.event(LAUNCHER_IPC.results, {});
    assert.equal(did('turnOn').length, 0);
    assert.equal(did('publish').length, 0);
    client.become('reconnecting');
    client.become('connected');
    await settle();
    assert.equal(client.of('launcher.attach').length, 1);
  });
});

describe('standing down for the native launcher', () => {
  test('its item hotkeys are let go of, and nothing the core asks is done', async () => {
    const { client, link, did } = await joined();
    client.event(SCREEN_TOPICS.screen, {
      request: 'registerHotkey',
      id: 'r1',
      accelerator: 'Cmd+1',
    });
    await settle();
    link.leave();
    assert.deepEqual(did('unregisterHotkey'), [['Cmd+1']]);
    const before = client.calls.length;
    // The core, not yet told of the native launcher, still asks this
    // screen: none of it is done, nor answered.
    client.event(SCREEN_TOPICS.screen, { request: 'turnOn' });
    client.event(SCREEN_TOPICS.screen, {
      request: 'holdHotkey',
      id: 'h1',
      accelerator: 'Alt+Space',
    });
    client.event(SCREEN_TOPICS.screen, {
      request: 'registerHotkey',
      id: 'r2',
      accelerator: 'Cmd+2',
    });
    client.event(LAUNCHER_IPC.results, {});
    link.refresh();
    await settle();
    assert.equal(did('turnOn').length, 0);
    assert.equal(did('holdHotkey').length, 0);
    assert.equal(did('registerHotkey').length, 1);
    assert.equal(did('publish').length, 0);
    assert.equal(client.calls.length, before);
  });

  test('the core is told, once, that this is no longer a screen', async () => {
    const { client, link } = await joined();
    link.leave();
    link.leave();
    await settle();
    assert.deepEqual(client.of('launcher.detach'), [undefined]);
    // Stepping in and standing down again tells it again.
    await link.rejoin();
    link.leave();
    await settle();
    assert.equal(client.of('launcher.detach').length, 2);
  });

  test('a core that couldn’t be told is logged, and standing down goes on', async () => {
    const lines: string[] = [];
    const client = new FakeClient({
      'launcher.detach': () => {
        throw new Error('No such method');
      },
    });
    const link = connectedScreen({
      client,
      topics,
      pageTopics: panelTopics,
      log: (line) => void lines.push(line),
    });
    const { face, did } = fakeFace();
    link.join(face, fakeCarryOut().carryOut);
    await settle();
    client.event(SCREEN_TOPICS.screen, {
      request: 'registerHotkey',
      id: 'r1',
      accelerator: 'Cmd+1',
    });
    await settle();
    assert.doesNotThrow(() => link.leave());
    await settle();
    assert.deepEqual(did('unregisterHotkey'), [['Cmd+1']]);
    assert.equal(client.of('launcher.detach').length, 1);
    assert.ok(lines.some((line) => /launcher\.detach failed/.test(line)));
  });

  test('without the core, nothing is sent to it', async () => {
    const { client, link } = await joined();
    client.become('reconnecting');
    link.leave();
    await settle();
    assert.equal(client.of('launcher.detach').length, 0);
  });

  test('the core found again meanwhile: it doesn’t join', async () => {
    const { client, link } = await joined();
    link.leave();
    client.become('reconnecting');
    client.become('connected');
    await settle();
    assert.equal(client.of('launcher.attach').length, 1);
  });

  test('stepping back in, it joins again and does what it is asked', async () => {
    const { client, link, did } = await joined();
    link.leave();
    // The native launcher took the launcher meanwhile.
    client.event(SCREEN_TOPICS.detached, null);
    await link.rejoin();
    assert.equal(client.of('launcher.attach').length, 2);
    client.event(SCREEN_TOPICS.screen, { request: 'turnOn' });
    assert.equal(did('turnOn').length, 1);
  });

  test('stepping in before joining at all does nothing of itself', async () => {
    const client = new FakeClient();
    const link = connectedScreen({ client, topics, pageTopics: panelTopics });
    await link.rejoin();
    assert.equal(client.calls.length, 0);
  });

  test('the service in this process can’t stand down', () => {
    const link = localLink({} as never);
    assert.throws(() => link.leave(), /can’t stand down/);
  });
});

describe('the service in this process', () => {
  test('the screen joins it, and its calls are the service’s own', async () => {
    const calls: unknown[][] = [];
    const kept =
      (name: string, answer?: unknown) =>
      (...args: unknown[]) => {
        calls.push([name, ...args]);
        return answer;
      };
    const service = {
      settings: { get: () => ({ showInMenuBar: true, showOn: 'cursor' }) },
      shown: kept('shown', true),
      hidden: kept('hidden'),
      holdHistory: kept('holdHistory'),
      pillOf: kept('pillOf', null),
      nextTimer: kept('nextTimer', 9),
      menu: kept('menu', menu()),
      holdFiles: kept('holdFiles', Promise.resolve(null)),
      deepLink: kept('deepLink', Promise.resolve()),
    };
    const attached: unknown[] = [];
    const link = localLink({
      service,
      attach: (face: unknown, carryOut: unknown) =>
        attached.push(face, carryOut),
    } as never);
    const { face } = fakeFace();
    const { carryOut } = fakeCarryOut();
    link.join(face, carryOut);
    // The face given is the screen's, but for what it publishes, which
    // goes through the link so main hears the gauges.
    assert.deepEqual(attached, [
      { ...face, publish: (attached[0] as typeof face).publish },
      carryOut,
    ]);
    assert.equal(link.look().showInMenuBar, true);
    // Answered at once, as before: no waiting in this process.
    assert.equal(link.pillOf('r'), null);
    assert.equal(link.nextTimer(), 9);
    assert.deepEqual(link.menu('Alt+Space'), menu());
    // Whether the panel's place was kept is the service's own answer.
    assert.equal(link.shown(), true);
    link.hidden();
    link.holdHistory(true);
    await link.holdFiles(['/Users/a/x.mov'], 'app');
    assert.deepEqual(calls, [
      ['pillOf', 'r'],
      ['nextTimer'],
      ['menu', 'Alt+Space'],
      ['shown'],
      ['hidden'],
      ['holdHistory', true],
      ['holdFiles', ['/Users/a/x.mov'], false, 'app'],
    ]);
  });

  test('settings changed: the page is told so, as over the socket', () => {
    const attached: { publish: LauncherFace['publish'] }[] = [];
    const link = localLink({
      service: {},
      attach: (given: { publish: LauncherFace['publish'] }) =>
        attached.push(given),
    } as never);
    const { face, did } = fakeFace();
    link.join(face, fakeCarryOut().carryOut);
    const settings = { showInMenuBar: false, showOn: 'cursor' };
    attached[0].publish(SCREEN_TOPICS.settings, settings);
    attached[0].publish(LAUNCHER_IPC.results, { requestId: 1 });
    assert.deepEqual(did('publish'), [
      [SCREEN_TOPICS.settings, settings],
      [PREPARING_IPC.changed, null],
      [LAUNCHER_IPC.results, { requestId: 1 }],
    ]);
  });
});

describe('what the screen takes from the core', () => {
  test('settings', () => {
    // A core from before the panel's own settings: drawn as it always was.
    assert.deepEqual(
      lookOf({ showInMenuBar: false, showOn: 'cursor' }),
      PLAIN_LOOK,
    );
    assert.deepEqual(
      lookOf({
        showInMenuBar: false,
        showOn: 'cursor',
        returnAfter: 'never',
        interfaceSize: 'small',
        slimStart: true,
      }),
      {
        showInMenuBar: false,
        showOn: 'cursor',
        returnAfter: 'never',
        interfaceSize: 'small',
        slimStart: true,
      },
    );
    // One of them that isn't a choice there is: that one alone is plain.
    assert.deepEqual(
      lookOf({
        showInMenuBar: false,
        showOn: 'cursor',
        returnAfter: 45,
        interfaceSize: 'huge',
        slimStart: 'yes',
      }),
      PLAIN_LOOK,
    );
    // The main display, which a newer core may name.
    assert.equal(
      lookOf({ showInMenuBar: true, showOn: 'main' })?.showOn,
      'main',
    );
    assert.equal(lookOf({ showInMenuBar: true, showOn: 'elsewhere' }), null);
    assert.equal(lookOf([]), null);
    assert.equal(lookOf({ showOn: 'cursor' }), null);
  });

  test('a menu', () => {
    assert.deepEqual(menuOf({ ...menu(), nextTimer: 'soon' })?.nextTimer, null);
    assert.equal(menuOf({ ...menu(), hotkey: 4 }), null);
    assert.equal(menuOf({ ...menu(), downloads: [null] }), null);
    assert.equal(menuOf({ ...menu(), clipboard: 'maybe' }), null);
    assert.equal(menuOf({ ...menu(), runs: 'x' }), null);
    // How the Mac is kept awake: a line, cut as the others are, or none.
    assert.equal(
      menuOf({ ...menu(), awake: 'Staying Awake' })?.awake,
      'Staying Awake',
    );
    assert.equal(
      menuOf({ ...menu(), awake: 'x'.repeat(500) })?.awake?.length,
      200,
    );
    assert.equal('awake' in (menuOf(menu()) ?? {}), false);
    assert.equal(menuOf({ ...menu(), awake: 4 }), null);
    // The microphones muted: only ever true, or not said.
    assert.equal(menuOf({ ...menu(), micsMuted: true })?.micsMuted, true);
    assert.equal('micsMuted' in (menuOf(menu()) ?? {}), false);
    assert.equal(menuOf({ ...menu(), micsMuted: false }), null);
    assert.equal(menuOf({ ...menu(), micsMuted: 'yes' }), null);
    // A work session: kept when it can be drawn, else left out alone.
    const session = {
      goal: 'Write the report',
      list: 'Distractions',
      onBreak: true,
      until: 1,
      endsAt: 2,
      left: 3,
    };
    assert.deepEqual(
      menuOf({ ...menu(), workSession: session })?.workSession,
      session,
    );
    assert.equal('workSession' in (menuOf(menu()) ?? {}), false);
    assert.equal(
      'workSession' in
        (menuOf({ ...menu(), workSession: { ...session, goal: 7 } }) ?? {}),
      false,
    );
    assert.equal(menuOf(null), null);
  });

  test('a menu’s background part, only as strings, short and few', () => {
    const background = {
      jobs: 2,
      jobsLine: 'Background: 2 Jobs',
      downloads: ['Whisper Small: 40%'],
    };
    assert.deepEqual(menuOf({ ...menu(), background })?.background, background);
    // A damaged part is left out, and the rest of the menu kept.
    for (const bad of [
      'x',
      { jobs: '2', jobsLine: null, downloads: [] },
      { jobs: 2, jobsLine: 3, downloads: [] },
      { jobs: 2, jobsLine: null, downloads: 'x' },
    ]) {
      const read = menuOf({ ...menu(), background: bad });
      assert.ok(read);
      assert.equal('background' in read, false);
    }
    assert.deepEqual(
      menuBackgroundOf({
        jobs: 1,
        jobsLine: 'x'.repeat(500),
        downloads: [1, 'a', ...Array.from({ length: 40 }, () => 'b')],
      }),
      {
        jobs: 1,
        jobsLine: 'x'.repeat(200),
        downloads: ['a', ...Array.from({ length: 15 }, () => 'b')],
      },
    );
  });
});

/** A menu as the core tells it. */
function menu() {
  return {
    hotkey: 'Alt+Space',
    downloads: [],
    timers: [],
    clipboard: 'off',
    nextTimer: null,
  };
}

describe('the menu bar’s gauges', () => {
  const CPU = { id: 'cpu', title: '12%', level: 0.12, label: 'CPU 12%' };
  const MENU = { id: 'cpu', title: 'CPU', lines: ['Idle: 88%'], apps: [] };

  /** A screen joined with gauges to draw, and how often main was told. */
  const withGauges = async (
    answers: Record<string, (params: unknown) => unknown> = {},
  ) => {
    const screen = await joined({
      'launcher.gauges': () => [CPU],
      'launcher.gaugeMenu': () => MENU,
      ...answers,
    });
    let told = 0;
    screen.link.followGauges(() => {
      told += 1;
    });
    return { ...screen, told: () => told };
  };

  test('they are asked for as the screen joins', async () => {
    const { client, link } = await withGauges();
    assert.equal(client.of('launcher.gauges').length, 1);
    assert.deepEqual(link.gauges(), [CPU]);
  });

  test('each change is drawn by main, and not sent to the panel', async () => {
    const { client, link, did, told } = await withGauges();
    const next = { ...CPU, title: '40%', label: 'CPU 40%' };
    client.event(SCREEN_TOPICS.gauges, [next]);
    assert.deepEqual(link.gauges(), [next]);
    assert.equal(told(), 1);
    assert.deepEqual(did('publish'), []);
  });

  test('what isn’t a list of gauges changes nothing', async () => {
    const { client, link, told } = await withGauges();
    client.event(SCREEN_TOPICS.gauges, { cpu: '99%' });
    client.event(SCREEN_TOPICS.gauges, null);
    assert.deepEqual(link.gauges(), [CPU]);
    assert.equal(told(), 0);
  });

  test('a gauge’s menu is the core’s, checked for the gauge clicked', async () => {
    const { client, link } = await withGauges();
    assert.deepEqual(await link.gaugeMenu('cpu'), MENU);
    assert.deepEqual(client.of('launcher.gaugeMenu'), [{ id: 'cpu' }]);
    assert.equal(await link.gaugeMenu('memory'), null);
  });

  test('a menu the core can’t answer is none, not a rejection', async () => {
    const { link } = await withGauges({
      'launcher.gaugeMenu': () => {
        throw new Error('nettop went');
      },
    });
    assert.equal(await link.gaugeMenu('network'), null);
  });

  test('Test Connection is told to the core', async () => {
    const { client, link } = await withGauges();
    link.testConnection();
    assert.equal(client.of('launcher.testConnection').length, 1);
  });

  test('losing the core takes them away, and joining again brings them back', async () => {
    const { client, link, told } = await withGauges();
    client.become('reconnecting');
    assert.deepEqual(link.gauges(), []);
    assert.equal(told(), 1);
    // Not connected: the menu isn't asked for.
    assert.equal(await link.gaugeMenu('cpu'), null);
    assert.equal(client.of('launcher.gaugeMenu').length, 0);
    client.become('connected');
    await settle();
    assert.deepEqual(link.gauges(), [CPU]);
  });

  test('standing down for the native launcher takes them away', async () => {
    const { client, link } = await withGauges();
    link.leave();
    assert.deepEqual(link.gauges(), []);
    client.event(SCREEN_TOPICS.gauges, [CPU]);
    assert.deepEqual(link.gauges(), []);
    assert.equal(await link.gaugeMenu('cpu'), null);
  });

  test('a core from before the gauges isn’t asked for them', async () => {
    const client = new FakeClient({ 'launcher.gauges': () => [CPU] });
    const link = connectedScreen({
      client,
      topics: topics.filter((topic) => topic !== SCREEN_TOPICS.gauges),
      pageTopics: panelTopics,
    });
    link.join(fakeFace().face, fakeCarryOut().carryOut);
    await settle();
    assert.equal(client.of('launcher.gauges').length, 0);
    assert.deepEqual(link.gauges(), []);
  });
});

describe('the Top-Edge Tray the core speaks of', () => {
  /** The tray holding these, as the core itself says it. */
  const saying = (...paths: string[]) =>
    trayState(
      paths.map((path, at) => ({
        id: `t${at}`,
        path,
        folder: false,
        added: 1,
        dev: '1',
        ino: String(at),
      })),
    );
  const HELD = saying('/Users/a/Report.pdf');
  const TURN_ON = { request: 'turnOn' };
  const TURN_OFF = { request: 'turnOff' };

  /** A screen joined to a core that has the tray, with the launcher on
   *  unless `on` is false, and what its tray was told. */
  const withTray = async (
    answers: Record<string, (params: unknown) => unknown> = {},
    given: readonly Topic[] = topics,
    on = true,
  ) => {
    const told: unknown[][] = [];
    const tray: EdgeTrayScreen = {
      setState: (state) => void told.push(['state', state]),
      off: () => void told.push(['off']),
    };
    const client = new FakeClient({
      [EDGE_TRAY_METHODS.state]: () => HELD,
      ...answers,
    });
    const link = connectedScreen({
      client,
      topics: given,
      pageTopics: panelTopics,
    });
    link.edgeTray(tray);
    const face = fakeFace();
    const carry = fakeCarryOut();
    link.join(face.face, carry.carryOut);
    await settle();
    const ask = async (asked: unknown) => {
      client.event(SCREEN_TOPICS.screen, asked);
      await settle();
    };
    if (on) await ask(TURN_ON);
    return { client, link, told, ask, ...face, ...carry };
  };

  test('it is asked for as the launcher turns on, and each change is drawn', async () => {
    const { client, told, did } = await withTray();
    assert.equal(client.of(EDGE_TRAY_METHODS.state).length, 1);
    const next = saying();
    client.event(EDGE_TRAY_TOPIC, next);
    assert.deepEqual(told, [
      ['state', EDGE_TRAY_EMPTY],
      ['state', HELD],
      ['state', next],
    ]);
    // It is the tray's, and never sent on to the panel's page.
    assert.deepEqual(did('publish'), []);
  });

  test('asked to look again, the core says what the tray holds now', async () => {
    let now = HELD;
    const { client, link, told, ask } = await withTray({
      [EDGE_TRAY_METHODS.state]: () => now,
    });
    now = saying('/Users/a/Renamed.pdf');
    link.edgeTrayRefresh();
    await settle();
    assert.deepEqual(told.at(-1), ['state', now]);
    // Not with the launcher off.
    await ask(TURN_OFF);
    link.edgeTrayRefresh();
    await settle();
    assert.deepEqual(told.at(-1), ['off']);
    assert.equal(client.of(EDGE_TRAY_METHODS.state).length, 2);
  });

  test('with the launcher off it stays off, whatever is put in it', async () => {
    const { client, told, ask } = await withTray({}, topics, false);
    client.event(EDGE_TRAY_TOPIC, HELD);
    assert.deepEqual(told, []);
    assert.equal(client.of(EDGE_TRAY_METHODS.state).length, 0);
    await ask(TURN_ON);
    assert.deepEqual(told.at(-1), ['state', HELD]);
    await ask(TURN_OFF);
    assert.deepEqual(told.at(-1), ['off']);
    client.event(EDGE_TRAY_TOPIC, HELD);
    assert.deepEqual(told.at(-1), ['off']);
    // Turned on again, it is asked for afresh.
    await ask(TURN_ON);
    assert.deepEqual(told.at(-1), ['state', HELD]);
  });

  test('an answer that comes once the launcher is off turns nothing on', async () => {
    let answer: (state: unknown) => void = () => {};
    const { client, told } = await withTray({
      [EDGE_TRAY_METHODS.state]: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    client.event(SCREEN_TOPICS.screen, TURN_OFF);
    answer(HELD);
    await settle();
    assert.deepEqual(told.at(-1), ['off']);
  });

  test('another screen taking the launcher turns it off', async () => {
    const { client, told } = await withTray();
    client.event(SCREEN_TOPICS.detached, null);
    assert.deepEqual(told.at(-1), ['off']);
    client.event(EDGE_TRAY_TOPIC, HELD);
    assert.deepEqual(told.at(-1), ['off']);
  });

  test('what isn’t a tray changes nothing', async () => {
    const { client, told } = await withTray();
    const before = told.length;
    client.event(EDGE_TRAY_TOPIC, { items: [{ id: 'a' }], full: false });
    client.event(EDGE_TRAY_TOPIC, null);
    assert.equal(told.length, before);
  });

  test('what is dropped and done is told to the core', async () => {
    // The core says nothing of a file it had.
    let had = false;
    const { client, link } = await withTray({
      [EDGE_TRAY_METHODS.add]: () =>
        had ? HELD : { ...HELD, note: 'Added 1 file' },
    });
    assert.equal(await link.edgeTrayAdd(['/Users/a/one.pdf']), 'Added 1 file');
    had = true;
    assert.equal(
      await link.edgeTrayAdd(['/Users/a/one.pdf']),
      'Already in the tray',
    );
    link.edgeTrayRemove(['t0']);
    link.edgeTrayClear();
    assert.deepEqual(client.of(EDGE_TRAY_METHODS.add), [
      { paths: ['/Users/a/one.pdf'] },
      { paths: ['/Users/a/one.pdf'] },
    ]);
    assert.deepEqual(client.of(EDGE_TRAY_METHODS.remove), [{ ids: ['t0'] }]);
    assert.equal(client.of(EDGE_TRAY_METHODS.clear).length, 1);
  });

  test('files the core refuses say nothing, and don’t reject', async () => {
    const { link } = await withTray({
      [EDGE_TRAY_METHODS.add]: () => {
        throw new Error('Couldn’t find those files');
      },
    });
    assert.equal(await link.edgeTrayAdd(['/Users/a/gone.pdf']), null);
  });

  test('what is done with a row carries out what the core decided', async () => {
    const SHOW: Effect = { kind: 'show' };
    const { client, link, carried } = await withTray({
      [EDGE_TRAY_METHODS.act]: () => ({ effects: [SHOW] }),
    });
    for (const action of ['open', 'reveal', 'tool'] as const) {
      link.edgeTrayAct(action, ['t0']);
    }
    await settle();
    assert.deepEqual(client.of(EDGE_TRAY_METHODS.act), [
      { action: 'open', ids: ['t0'] },
      { action: 'reveal', ids: ['t0'] },
      { action: 'tool', ids: ['t0'] },
    ]);
    assert.deepEqual(carried, [[SHOW], [SHOW], [SHOW]]);
  });

  test('files to drag or share are handed to the tray, not carried out', async () => {
    const files = ['/Users/a/Report.pdf'];
    const { link, carried } = await withTray({
      [EDGE_TRAY_METHODS.act]: (params) => ({
        effects: [
          (params as { action: string }).action === 'drag'
            ? { kind: 'dragOut', files }
            : { kind: 'airDrop', files },
        ],
      }),
    });
    assert.deepEqual(await link.edgeTrayFiles('drag', ['t0']), files);
    assert.deepEqual(await link.edgeTrayFiles('airdrop', ['t0']), files);
    assert.deepEqual(carried, []);
  });

  test('an answer that isn’t one carries out nothing', async () => {
    const { link, carried } = await withTray({
      [EDGE_TRAY_METHODS.act]: () => 'opened',
    });
    link.edgeTrayAct('tool', ['t0']);
    assert.deepEqual(await link.edgeTrayFiles('drag', ['t0']), []);
    await settle();
    assert.deepEqual(carried, []);
  });

  test('a recipe on its files carries out what the core decided', async () => {
    const FORM: Effect = { kind: 'show' };
    const recipe = 'a'.repeat(32);
    const { client, link, carried } = await withTray({
      [EDGE_TRAY_METHODS.act]: () => ({ value: null, effects: [FORM] }),
      'recipes.list': () => ({ recipes: [{ id: recipe }] }),
    });
    assert.deepEqual(await link.edgeTrayRecipes(), [{ id: recipe }]);
    link.edgeTrayRecipe(['t0'], recipe);
    await settle();
    assert.deepEqual(client.of(EDGE_TRAY_METHODS.act), [
      { action: 'recipe', ids: ['t0'], recipe },
    ]);
    assert.deepEqual(carried, [[FORM]]);
  });

  test('recipes listed in another shape are none', async () => {
    const { link } = await withTray({ 'recipes.list': () => ['a'] });
    assert.deepEqual(await link.edgeTrayRecipes(), []);
  });

  test('losing the core, or standing down, turns it off', async () => {
    const { client, link, told } = await withTray();
    client.become('reconnecting');
    assert.deepEqual(told.at(-1), ['off']);
    client.become('connected');
    await settle();
    // Joined again, the core turns the launcher on, and the tray with it.
    client.event(SCREEN_TOPICS.screen, TURN_ON);
    await settle();
    assert.deepEqual(told.at(-1), ['state', HELD]);
    link.leave();
    assert.deepEqual(told.at(-1), ['off']);
    // Stood down, what the core says of it is left alone.
    client.event(EDGE_TRAY_TOPIC, HELD);
    assert.deepEqual(told.at(-1), ['off']);
    link.edgeTrayAct('tool', ['t0']);
    assert.deepEqual(await link.edgeTrayFiles('drag', ['t0']), []);
    assert.equal(await link.edgeTrayAdd(['/Users/a/one.pdf']), null);
    assert.equal(client.of(EDGE_TRAY_METHODS.add).length, 0);
    link.edgeTrayRecipe(['a'], 'a'.repeat(32));
    assert.equal(client.of(EDGE_TRAY_METHODS.act).length, 0);
    assert.deepEqual(await link.edgeTrayRecipes(), []);
  });

  test('a core from before the tray isn’t asked for it', async () => {
    const { client, told } = await withTray(
      {},
      topics.filter((topic) => topic !== EDGE_TRAY_TOPIC),
    );
    assert.equal(client.of(EDGE_TRAY_METHODS.state).length, 0);
    assert.deepEqual(told, []);
  });

  test('the tray is given one screen', () => {
    const link = connectedScreen({
      client: new FakeClient(),
      topics,
      pageTopics: panelTopics,
    });
    const tray: EdgeTrayScreen = {
      setState: () => {},
      off: () => {},
    };
    link.edgeTray(tray);
    assert.throws(() => link.edgeTray(tray), /already/);
  });
});

describe('the released core, over its socket', () => {
  let root: string;
  let data: string;
  let willQuit: ((hold: () => void) => void) | undefined;
  /** The core has stopped, and written what it keeps. */
  let exited = false;
  const clients: CoreClient[] = [];
  const uid = process.getuid?.() ?? 0;

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
    data = path.join(root, 'data');
    builtCore();
    const main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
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
        exit: () => {
          exited = true;
        },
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
  });

  after(async () => {
    for (const client of clients) client.close();
    // Only once it has stopped is its folder taken away: the launcher
    // writes what it learnt as it stops.
    willQuit?.(() => {});
    for (let i = 0; i < 200 && !exited; i += 1) {
      await new Promise((wait) => setTimeout(wait, 50));
    }
    rmSync(root, { recursive: true, force: true });
  });

  /** Joins the core as the app does. */
  const reach = async () => {
    const client = await reachCore({
      file: coreSocketPath(data, tmpdir(), uid)!,
      uid,
      packaged: false,
      version: '2.0.0',
      start: () => {},
      verifyServer: () => true,
      appSecret: async () => null,
    });
    clients.push(client);
    return client;
  };

  /** Waits until `ready` says so, or ten seconds have gone: the whole
   *  suite runs at once. */
  const until = async (ready: () => boolean) => {
    for (let i = 0; i < 200 && !ready(); i += 1) {
      await new Promise((wait) => setTimeout(wait, 50));
    }
    return ready();
  };

  test('the core turns its screen on, gives it its hotkey and settings', async () => {
    const client = await reach();
    const link = connectedScreen({ client, topics, pageTopics: panelTopics });
    const { face, did } = fakeFace();
    await link.join(face, fakeCarryOut().carryOut);
    // Joined: the panel was made as the core asked, before the app goes on
    // to decide whether the launcher can be reached.
    assert.equal(did('turnOn').length, 1);

    assert.ok(await until(() => did('holdHotkey').length > 0), 'hotkey');
    assert.ok(
      await until(() => did('syncMenuBar').length > 0),
      'settings or menu told',
    );
    // Its own calls are the core's to answer, on this connection.
    assert.equal(await link.nextTimer(), null);
    const drawn = await link.menu(null);
    assert.ok(Array.isArray(drawn.timers));
    assert.equal(await link.pillOf('no-such-run'), null);
    // None is turned on as it starts. A gauge's menu is the core's: none
    // where this machine can't read it, not a rejection, and where it can,
    // the menu of that gauge.
    assert.deepEqual(link.gauges(), []);
    const memory = await link.gaugeMenu('memory');
    assert.ok(memory === null || memory.id === 'memory', 'memory menu');
    link.shown();
    link.hidden();
    // A second screen takes it: this one is told, and lets go.
    const other = await reach();
    const second = fakeFace();
    connectedScreen({ client: other, topics, pageTopics: panelTopics }).join(
      second.face,
      fakeCarryOut().carryOut,
    );
    assert.ok(await until(() => did('turnOff').length > 0), 'let go');
    assert.ok(await until(() => second.did('turnOn').length > 0));
  });

  test('the tray is on with the launcher, and told each change', async () => {
    const client = await reach();
    const lines: string[] = [];
    const link = connectedScreen({
      client,
      topics,
      pageTopics: panelTopics,
      log: (line) => void lines.push(line),
    });
    const told: EdgeTrayState[] = [];
    link.edgeTray({
      setState: (state) => void told.push(state),
      off: () => {},
    });
    await link.join(fakeFace().face, fakeCarryOut().carryOut);
    // Empty as the launcher turned on, then as the core answers it is.
    assert.ok(await until(() => told.length === 2), 'answered');
    // The core here has no key to keep a file with, so only what needs none
    // is asked: emptying it, which is told as every change is.
    link.edgeTrayClear();
    assert.ok(await until(() => told.length === 3), 'told');
    assert.deepEqual(told, [EDGE_TRAY_EMPTY, EDGE_TRAY_EMPTY, EDGE_TRAY_EMPTY]);
    assert.deepEqual(lines, []);
    // Each method is one the core has: it refuses what it was asked, not
    // the asking.
    assert.deepEqual(await link.edgeTrayFiles('drag', ['t0']), []);
    assert.equal(await link.edgeTrayAdd([path.join(root, 'gone')]), null);
    assert.equal(lines.length, 2);
    assert.match(lines[0], /Those files aren’t in the tray/);
    assert.match(lines[1], /Couldn’t find those files/);
  });

  test('the file index deleted: Settings › Launcher is told, and the page', async () => {
    const client = await reach();
    const link = connectedScreen({ client, topics, pageTopics: panelTopics });
    const { face, did } = fakeFace();
    await link.join(face, fakeCarryOut().carryOut);
    // What the main window follows, on the same connection, as main
    // follows it.
    const heard: unknown[] = [];
    await forwardEvents(client, pageTopics(shipped, 'main'), (topic, data) => {
      if (topic === FILE_SEARCH_IPC.changed) heard.push(data);
    });
    // What joining told is let pass first.
    await new Promise((wait) => setTimeout(wait, 200));
    heard.length = 0;
    const told = () =>
      did('publish').filter(([channel]) => channel === PREPARING_IPC.changed)
        .length;
    const before = told();
    // There is no index to delete here: the core still says how it stands.
    await client.call('launcher.fileIndex.delete');
    assert.ok(await until(() => heard.length > 0), 'Settings told');
    const state = heard[0];
    assert.ok(typeof state === 'object' && state !== null);
    assert.ok('fileIndexStatus' in state, 'with the index’s status');
    assert.ok(await until(() => told() > before), 'the page told');
  });
});
