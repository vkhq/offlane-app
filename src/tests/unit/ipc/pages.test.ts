import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { Registry } from '../../../main/api/registry';
import { pageGuard } from '../../../main/ipc/adapter';
import {
  APP_IPC,
  channelOf,
  isUnder,
  PAGE_CHANNELS,
  PAGE_EVENTS,
  pageAt,
  type PageName,
  type PageOrigins,
} from '../../../main/ipc/pages';
import {
  LAUNCHER_PAGE_METHODS,
  LAUNCHER_PAGE_SCREEN,
  LAUNCHER_SETTINGS_METHODS,
  LAUNCHER_SETTINGS_SCREEN,
} from '../../../main/launcher/ipc';
import { addDownloadMethods } from '../../../main/methods/downloads';
import { addEngineMethods } from '../../../main/methods/engines';
import { addJobMethods } from '../../../main/methods/jobs';
import { addLauncherMethods } from '../../../main/methods/launcher';
import { addMacMethods } from '../../../main/methods/mac';
import { addMediaMethods } from '../../../main/methods/media';
import { addPdfMethods } from '../../../main/methods/pdf';
import { addRecordingMethods } from '../../../main/methods/recordings';
import { addResultMethods } from '../../../main/methods/results';
import { addSessionMethods } from '../../../main/methods/sessions';
import { addSettingsMethods } from '../../../main/methods/settings';
import { addSignatureMethods } from '../../../main/methods/signatures';
import { addStorageMethods } from '../../../main/methods/storage';
import { addToolkitMethods } from '../../../main/methods/toolkits';
import { addToolMethods } from '../../../main/methods/tools';
import { ENGINE_DOWNLOADS_IPC } from 'offlane-core/shared/engineDownloads';
import { ENGINE_IPC } from 'offlane-core/shared/engines';
import { MAC_IPC } from 'offlane-core/shared/helper/reasons';
import { IPC } from 'offlane-core/shared/ipc';
import {
  APP_OPEN,
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
} from 'offlane-core/shared/launcher/types';
import { WINDOW_IPC } from 'offlane-core/shared/launcher/window';
import { PAGE_INPUT_IPC } from 'offlane-core/shared/pageInput';
import { SIGNATURES_IPC } from 'offlane-core/shared/pdf/signatures';
import { PDF_IPC } from 'offlane-core/shared/pdf/types';
import { RESULTS_IPC } from 'offlane-core/shared/results';
import { TOOL_SETTINGS_IPC } from 'offlane-core/shared/toolSettings';
import { fakeLauncherService } from '../methods/launcherFake';

const src = path.resolve(__dirname, '../../..');

/** Every table of channel names, by the name it is exported as. */
const TABLES: Record<string, Record<string, string>> = {
  IPC,
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
  TOOL_SETTINGS_IPC,
  PAGE_INPUT_IPC,
  ENGINE_IPC,
  ENGINE_DOWNLOADS_IPC,
  MAC_IPC,
  RESULTS_IPC,
  SIGNATURES_IPC,
  PDF_IPC,
  WINDOW_IPC,
  APP_IPC,
};

/** Every channel any table or constant names. */
const allChannels = [
  ...Object.values(TABLES).flatMap((table) => Object.values(table)),
  APP_OPEN,
];

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });

const origins: PageOrigins = {
  main: 'app://bundle/main_window',
  launcher: 'app://bundle/launcher_window',
};
const urlOf: Record<PageName, string> = {
  main: `${origins.main}/tools/compress-video`,
  launcher: `${origins.launcher}/index.html#pill`,
};
const other: Record<PageName, PageName> = {
  main: 'launcher',
  launcher: 'main',
};

describe('the table of channels', () => {
  test('lists every table of channels there is', () => {
    // The app's own shared code, and the core's, where most tables are.
    const found = [
      ...files(path.join(src, 'shared')),
      ...files(path.join(src, '../node_modules/offlane-core/shared')),
    ].flatMap((file) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /export const ((?:\w+_)?IPC) = \{/g,
        ),
      ].map((match) => match[1]),
    );
    assert.deepEqual(
      found.sort(),
      Object.keys(TABLES)
        .filter((name) => name !== 'APP_IPC')
        .sort(),
    );
  });

  test('every channel is a page’s message or main’s, never both nor neither', () => {
    for (const channel of allChannels) {
      const sent = channelOf(channel) !== undefined;
      const told = Object.hasOwn(PAGE_EVENTS, channel);
      assert.ok(sent !== told, channel);
    }
    assert.deepEqual(
      [...Object.keys(PAGE_CHANNELS), ...Object.keys(PAGE_EVENTS)].sort(),
      [...new Set(allChannels)].sort(),
    );
  });

  test('a channel is only ever named once', () => {
    assert.equal(new Set(allChannels).size, allChannels.length);
  });

  test('each method a channel names is one the app has', () => {
    const registry = new Registry();
    addDownloadMethods(registry, { manager: { on: () => {} } } as never);
    addLauncherMethods(registry, { service: fakeLauncherService().service });
    // With every part a PDF screen may have, as the app has.
    addPdfMethods(registry, { pictures: {}, looks: {}, out: {} } as never);
    for (const add of [
      addEngineMethods,
      addJobMethods,
      addMacMethods,
      addMediaMethods,
      addRecordingMethods,
      addResultMethods,
      addSessionMethods,
      addSettingsMethods,
      addSignatureMethods,
      addStorageMethods,
      addToolkitMethods,
      addToolMethods,
    ]) {
      (add as (registry: Registry, deps: unknown) => void)(registry, {});
    }
    for (const [channel, { method }] of Object.entries(PAGE_CHANNELS)) {
      if (method !== null) assert.ok(registry.has(method), channel);
    }
  });

  test('agrees with the launcher’s own lists', () => {
    for (const [channel, method] of Object.entries(LAUNCHER_PAGE_METHODS)) {
      assert.deepEqual(channelOf(channel), { page: 'launcher', method });
    }
    for (const channel of LAUNCHER_PAGE_SCREEN) {
      assert.deepEqual(channelOf(channel), { page: 'launcher', method: null });
    }
    for (const [channel, method] of Object.entries(LAUNCHER_SETTINGS_METHODS)) {
      assert.deepEqual(channelOf(channel), { page: 'main', method });
    }
    for (const channel of LAUNCHER_SETTINGS_SCREEN) {
      assert.deepEqual(channelOf(channel), { page: 'main', method: null });
    }
  });

  test('the launcher’s page reaches only the launcher’s methods', () => {
    for (const { page, method } of Object.values(PAGE_CHANNELS)) {
      if (page === 'launcher' && method !== null) {
        assert.match(method, /^launcher\./);
      }
    }
  });

  test('the main window reaches no launcher method but Settings › Launcher’s', () => {
    const settings = new Set<string>(Object.values(LAUNCHER_SETTINGS_IPC));
    for (const [channel, { page, method }] of Object.entries(PAGE_CHANNELS)) {
      if (page === 'main' && method?.startsWith('launcher.')) {
        assert.ok(settings.has(channel), channel);
      }
    }
  });

  test('what the app does without a method is a short list', () => {
    const appOnly = Object.entries(PAGE_CHANNELS)
      .filter(([, { method }]) => method === null)
      .map(([channel]) => channel)
      .sort();
    assert.deepEqual(
      appOnly,
      [
        // The window, its menu and its player.
        APP_IPC.quit,
        APP_IPC.canvasShown,
        APP_IPC.userName,
        APP_IPC.version,
        APP_IPC.contextMenu,
        IPC.cancelPlayback,
        IPC.toolsCancelPlayback,
        IPC.toolsCancelSource,
        IPC.mediaPlay,
        IPC.mediaCancelPlay,
        IPC.mediaPlayTrack,
        // System Settings.
        IPC.openPrivacySettings,
        MAC_IPC.openSettings,
        LAUNCHER_SETTINGS_IPC.openLoginItems,
        // Hotkeys held off while one is pressed.
        LAUNCHER_SETTINGS_IPC.startRecording,
        LAUNCHER_SETTINGS_IPC.stopRecording,
        // The main window's way into the launcher's screen.
        WINDOW_IPC.actionsFor,
        WINDOW_IPC.handBack,
        WINDOW_IPC.openLauncher,
        ...LAUNCHER_PAGE_SCREEN,
      ].sort(),
    );
  });
});

describe('each page keeps what its preload gives it', () => {
  const preloads = path.join(src, 'preload');
  /** The channels a preload names, by table and by literal. */
  const named = (file: string) => {
    const text = readFileSync(path.join(preloads, file), 'utf8');
    const byTable = [...text.matchAll(/\b((?:\w+_)?IPC)\.(\w+)/g)].map(
      ([, table, key]) => {
        const channel = TABLES[table]?.[key];
        assert.ok(channel, `${file}: ${table}.${key}`);
        return channel;
      },
    );
    const literal = [
      ...text.matchAll(/ipcRenderer\.(?:invoke|send|on)\(\s*'([^']+)'/g),
    ].map((match) => match[1]);
    const opened = /\bAPP_OPEN\b/.test(text) ? [APP_OPEN] : [];
    return [...byTable, ...literal, ...opened];
  };
  const pageOfPreload = (file: string): PageName =>
    file === 'launcher.ts' ? 'launcher' : 'main';
  const byPage: Record<PageName, Set<string>> = {
    main: new Set(),
    launcher: new Set(),
  };
  for (const file of readdirSync(preloads)) {
    for (const channel of named(file)) byPage[pageOfPreload(file)].add(channel);
  }

  test('every channel a preload names is its page’s', () => {
    for (const page of ['main', 'launcher'] as const) {
      for (const channel of byPage[page]) {
        const entry = channelOf(channel);
        const toldTo = PAGE_EVENTS[channel];
        assert.equal(entry?.page ?? toldTo, page, channel);
      }
    }
  });

  test('no page is given a channel its preload doesn’t name', () => {
    for (const [channel, { page }] of Object.entries(PAGE_CHANNELS)) {
      assert.ok(byPage[page].has(channel), `${page}: ${channel}`);
    }
  });
});

describe('the guard', () => {
  type Listener = (event: unknown, ...args: unknown[]) => unknown;

  /** Every channel registered through the guard, as each kind of message,
   *  noting which reached its handler. */
  function guarded() {
    const handlers = new Map<string, Listener>();
    const listeners = new Map<string, Listener>();
    const reached: string[] = [];
    const guard = pageGuard(
      {
        handle: (channel: string, fn: Listener) =>
          void handlers.set(channel, fn),
        on: (channel: string, fn: Listener) => {
          listeners.set(channel, fn);
          return undefined as never;
        },
      } as never,
      origins,
    );
    for (const channel of Object.keys(PAGE_CHANNELS)) {
      guard.handle(channel, () => {
        reached.push(channel);
        return { ok: true, value: channel };
      });
      guard.on(channel, () => void reached.push(channel));
    }
    const event = (url: string | undefined) => ({
      senderFrame: url === undefined ? null : { url },
      sender: { id: 1 },
    });
    const invoke = (channel: string, url: string | undefined) =>
      handlers.get(channel)?.(event(url));
    const send = (channel: string, url: string | undefined) =>
      listeners.get(channel)?.(event(url));
    return { invoke, send, reached };
  }

  const forbidden = { ok: false, error: { message: 'Forbidden' } };

  test('each channel answers its own page', async () => {
    const g = guarded();
    for (const [channel, { page }] of Object.entries(PAGE_CHANNELS)) {
      assert.deepEqual(await g.invoke(channel, urlOf[page]), {
        ok: true,
        value: channel,
      });
      g.send(channel, urlOf[page]);
    }
    assert.equal(g.reached.length, 2 * Object.keys(PAGE_CHANNELS).length);
  });

  test('a channel called from the other page is refused unseen', async () => {
    const g = guarded();
    for (const [channel, { page }] of Object.entries(PAGE_CHANNELS)) {
      const from = urlOf[other[page]];
      assert.deepEqual(await g.invoke(channel, from), forbidden, channel);
      g.send(channel, from);
    }
    assert.deepEqual(g.reached, []);
  });

  test('a page that went elsewhere, or looks like one of ours, gets nothing', async () => {
    const g = guarded();
    const strangers = [
      undefined,
      '',
      'https://example.com/',
      `${origins.main}2/`,
      `${origins.launcher}-evil/index.html`,
      'app://bundle/',
      `file://${origins.main}`,
    ];
    for (const channel of Object.keys(PAGE_CHANNELS)) {
      for (const url of strangers) {
        assert.deepEqual(await g.invoke(channel, url), forbidden, channel);
        g.send(channel, url);
      }
    }
    assert.deepEqual(g.reached, []);
  });

  test('no channel answers both pages', async () => {
    const g = guarded();
    for (const channel of Object.keys(PAGE_CHANNELS)) {
      const answered = (
        await Promise.all(
          (['main', 'launcher'] as const).map((page) =>
            g.invoke(channel, urlOf[page]),
          ),
        )
      ).filter((answer) => (answer as { ok: boolean }).ok);
      assert.equal(answered.length, 1, channel);
    }
  });

  test('a channel no page sends can’t be registered', () => {
    const guard = pageGuard(
      { handle: () => {}, on: () => undefined as never } as never,
      origins,
    );
    for (const channel of [
      'dl:something-new',
      IPC.jobUpdated,
      LAUNCHER_IPC.results,
      APP_OPEN,
      'toString',
      '__proto__',
    ]) {
      assert.throws(() => guard.handle(channel, () => null), /No page sends/);
      assert.throws(() => guard.on(channel, () => {}), /No page sends/);
    }
  });
});

describe('which page a URL is', () => {
  test('a page’s own URLs, and no others', () => {
    assert.equal(pageAt(origins.main, origins), 'main');
    assert.equal(pageAt(`${origins.main}/settings`, origins), 'main');
    assert.equal(pageAt(`${origins.main}#x`, origins), 'main');
    assert.equal(pageAt(`${origins.main}?x`, origins), 'main');
    assert.equal(pageAt(urlOf.launcher, origins), 'launcher');
    assert.equal(pageAt(`${origins.main}_x`, origins), null);
    assert.equal(pageAt(undefined, origins), null);
  });

  test('an origin given with its slash still needs the slash', () => {
    assert.equal(isUnder('app://offlane/x', 'app://offlane/'), true);
    assert.equal(isUnder('app://offlane', 'app://offlane/'), false);
    assert.equal(isUnder('app://anything', ''), false);
  });

  test('origins that nest make a page neither', () => {
    const nested = { main: 'app://x/a', launcher: 'app://x/a/b' };
    assert.equal(pageAt('app://x/a/b/index.html', nested), null);
    assert.equal(pageAt('app://x/a/c', nested), 'main');
  });
});
