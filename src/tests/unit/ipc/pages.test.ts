import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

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
  LAUNCHER_KEYS_METHODS,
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
} from '../../../main/launcher/ipc';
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
import { ACCOUNT_IPC } from '../../../shared/account';
import { BACKGROUND_IPC } from '../../../shared/background';
import { CONNECTED_APPS_IPC } from '../../../shared/connectedApps';
import { CORE_STATE_IPC } from '../../../shared/coreState';
import { APP_LOOK_IPC } from '../../../shared/appLook';
import { APP_ACCENT_IPC } from '../../../shared/focusRing';
import { KEYS_IPC } from '../../../shared/launcher/keysPage';
import { LAST_WINDOW_IPC } from '../../../shared/launcher/macSwitches';
import { FILE_SEARCH_IPC } from '../../../shared/launcher/fileSearch';
import { ACTIVITY_IPC } from '../../../shared/launcher/activityBoard';
import { ACTIVITY_METHODS } from '../../../main/launcher/activityIpc';
import { TIDY_IPC } from '../../../shared/launcher/diskTidy';
import { FILE_ACCESS_IPC } from '../../../shared/launcher/filesView';
import { PREPARING_IPC } from '../../../shared/launcher/preparing';
import { UNDO_NEXT_IPC } from '../../../shared/launcher/undoNext';
import { TIDY_METHODS } from '../../../main/launcher/tidyIpc';
import { SCHEMES_IPC } from '../../../shared/launcher/schemeList';
import { GRID_IPC } from '../../../shared/launcher/gridView';
import { EDGE_TRAY_IPC } from '../../../shared/launcher/edgeTray';
import {
  CAPTURE_OPTIONS_IPC,
  CAPTURE_SCREEN_IPC,
} from '../../../shared/capture/cardScreen';
import { OVERLAY_IPC } from '../../../shared/launcher/overlay';
import { PANEL_IPC } from '../../../shared/launcher/size';
import { TRACE_IPC } from '../../../shared/launcher/trace';
import { WALKTHROUGH_IPC } from '../../../shared/launcher/walkthrough';
import { LAUNCHER_KIND_IPC } from '../../../shared/launcherKind';
import { SPEAK_HISTORY_IPC } from '../../../shared/launcher/speakHistory';
import { SPEAK_TO_TYPE_IPC } from '../../../shared/launcher/speakSettings';
import { READ_ALOUD_IPC } from '../../../shared/launcher/reading';
import { WORK_SESSIONS_IPC } from '../../../shared/launcher/workSessions';
import { RECORDINGS_IPC } from '../../../shared/recordings';
import { SILENCES_IPC } from '../../../shared/silences';
import { SAVES_TO_IPC } from '../../../shared/savesTo';
import { CUT_WORDS_IPC } from '../../../shared/cutWords';
import { RECORD_SCREEN_IPC } from '../../../shared/recordScreen';
import { RECIPES_IPC } from '../../../shared/recipes/ipc';
import { RULES_IPC } from '../../../shared/rules/ipc';
import { MEETING_IPC } from '../../../shared/meetings';
import { NOTES_FOLDER_IPC } from '../../../shared/notesFolder';
import { OFFLANE_FOLDER_IPC } from '../../../shared/offlaneFolder';
import { FOLDER_TRACE_IPC } from '../../../shared/folderTrace';
import { STILL_NEEDED_IPC } from '../../../shared/stillNeeded';
import { AGENDA_IPC } from '../../../shared/agenda';
import { TODAY_IPC } from '../../../shared/today';
import { PROJECTS_IPC } from '../../../shared/projects';
import { BREAKS_IPC } from '../../../shared/breakNudges';
import { RECORDING_SEARCH_IPC } from '../../../shared/recordingSearch';
import { MEETING_NOTES_IPC } from '../../../shared/meetingNotes';
import { SUPPORT_IPC } from '../../../shared/support';
import { TWEAKS_IPC } from '../../../shared/tweaks';
import { USAGE_IPC } from '../../../shared/usage';
import { PAD_IPC } from '../../../shared/pad/window';
import { PAD_METHODS, PAD_SCREEN } from '../../../main/pad/ipc';
import { builtCore, fakeElectron, oneTool } from '../builtCore';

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
  CONNECTED_APPS_IPC,
  LAUNCHER_KIND_IPC,
  BACKGROUND_IPC,
  SUPPORT_IPC,
  TWEAKS_IPC,
  RECORDINGS_IPC,
  SILENCES_IPC,
  SAVES_TO_IPC,
  CUT_WORDS_IPC,
  RECORD_SCREEN_IPC,
  RECIPES_IPC,
  RULES_IPC,
  MEETING_IPC,
  APP_IPC,
  CORE_STATE_IPC,
  APP_LOOK_IPC,
  APP_ACCENT_IPC,
  USAGE_IPC,
  ACCOUNT_IPC,
  WALKTHROUGH_IPC,
  PANEL_IPC,
  TRACE_IPC,
  OVERLAY_IPC,
  EDGE_TRAY_IPC,
  CAPTURE_SCREEN_IPC,
  CAPTURE_OPTIONS_IPC,
  GRID_IPC,
  KEYS_IPC,
  LAST_WINDOW_IPC,
  FILE_SEARCH_IPC,
  ACTIVITY_IPC,
  TIDY_IPC,
  WORK_SESSIONS_IPC,
  SPEAK_HISTORY_IPC,
  SPEAK_TO_TYPE_IPC,
  READ_ALOUD_IPC,
  SCHEMES_IPC,
  PAD_IPC,
  FILE_ACCESS_IPC,
  PREPARING_IPC,
  UNDO_NEXT_IPC,
  NOTES_FOLDER_IPC,
  OFFLANE_FOLDER_IPC,
  FOLDER_TRACE_IPC,
  STILL_NEEDED_IPC,
  BREAKS_IPC,
  AGENDA_IPC,
  TODAY_IPC,
  PROJECTS_IPC,
  RECORDING_SEARCH_IPC,
  MEETING_NOTES_IPC,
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
  pad: 'app://bundle/pad_window',
};
const urlOf: Record<PageName, string> = {
  main: `${origins.main}/tools/compress-video`,
  launcher: `${origins.launcher}/index.html#pill`,
  pad: `${origins.pad}/index.html`,
};
const PAGES = Object.keys(origins) as PageName[];
/** Every page but `page`. */
const others = (page: PageName) => PAGES.filter((one) => one !== page);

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

  test('every channel in the list is one main answers', () => {
    // By name in main's own files: one listed here and answered nowhere
    // looks fine to every other test, and fails only once a page asks.
    const main = path.join(import.meta.dirname, '../../../main');
    const pages = readFileSync(path.join(main, 'ipc/pages.ts'), 'utf8');
    const others = readdirSync(main, { recursive: true, encoding: 'utf8' })
      .filter((one) => one.endsWith('.ts') && one !== 'ipc/pages.ts')
      .map((one) => readFileSync(path.join(main, one), 'utf8'))
      .join('\n');
    const named = [...pages.matchAll(/^ +\[(\w*IPC\.\w+)\]: \w+\(/gm)];
    assert.ok(named.length > 250, `${named.length} found`);
    const missing = named
      .map(([, name]) => name)
      .filter((name) => !new RegExp(`\\b${name}\\b`).test(others));
    assert.deepEqual(missing, []);
  });

  test('a channel is only ever named once', () => {
    assert.equal(new Set(allChannels).size, allChannels.length);
  });

  test('each method a channel names is one the core it ships has', async () => {
    // The release the app is built with, composed as main composes it,
    // the launcher's service with it.
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
    const core = builtCore().composeCore({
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
    // The core's own methods (core.*), which its own process adds to the
    // same table.
    builtCore().addCoreMethods(core.registry, {
      life: {
        status: () => {
          throw new Error('Not asked here');
        },
        stop: () => ({ stopping: true }),
        quit: () => ({ stopped: true }),
      },
      restartWhenIdle: () => ({ stopping: true }),
    });
    try {
      for (const [channel, { method }] of Object.entries(PAGE_CHANNELS)) {
        if (method !== null) assert.ok(core.registry.has(method), channel);
      }
    } finally {
      await core.shutdown();
      rmSync(root, { recursive: true, force: true });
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
    for (const [channel, method] of Object.entries({
      ...LAUNCHER_WALKTHROUGH_METHODS,
      ...LAUNCHER_SAVES_TO_METHODS,
    })) {
      assert.deepEqual(channelOf(channel), { page: 'launcher', method });
    }
    for (const [channel, method] of Object.entries(LAUNCHER_KEYS_METHODS)) {
      assert.deepEqual(channelOf(channel), { page: 'main', method });
    }
    for (const [channel, method] of Object.entries(
      LAUNCHER_LAST_WINDOW_METHODS,
    )) {
      assert.deepEqual(channelOf(channel), { page: 'main', method });
    }
    for (const [channel, method] of Object.entries(PAD_METHODS)) {
      assert.deepEqual(channelOf(channel), { page: 'pad', method });
    }
    for (const channel of PAD_SCREEN) {
      assert.deepEqual(channelOf(channel), { page: 'pad', method: null });
    }
    for (const [channel, method] of Object.entries(ACTIVITY_METHODS)) {
      assert.deepEqual(channelOf(channel), { page: 'main', method });
    }
    assert.deepEqual(channelOf(ACTIVITY_IPC.open), {
      page: 'main',
      method: null,
    });
    for (const [channel, method] of Object.entries(TIDY_METHODS)) {
      assert.deepEqual(channelOf(channel), { page: 'main', method });
    }
    assert.deepEqual(channelOf(TIDY_IPC.open), { page: 'main', method: null });
    for (const [channel, method] of Object.entries({
      ...LAUNCHER_WORK_SESSIONS_METHODS,
      ...LAUNCHER_SPEAK_HISTORY_METHODS,
      ...LAUNCHER_SPEAK_TO_TYPE_METHODS,
    })) {
      assert.deepEqual(channelOf(channel), { page: 'main', method });
    }
    // The panel's own height is the screen's alone, and only its page's.
    assert.deepEqual(channelOf(PANEL_IPC.slim), {
      page: 'launcher',
      method: null,
    });
  });

  test('the launcher’s page reaches the settings only to set its hotkey', () => {
    const reaching = Object.entries(PAGE_CHANNELS)
      .filter(
        ([, { page, method }]) =>
          page === 'launcher' &&
          (method?.startsWith('launcher.settings.') ||
            method === 'launcher.permissions.request'),
      )
      .map(([channel]) => channel);
    assert.deepEqual(reaching.sort(), [
      WALKTHROUGH_IPC.allow,
      WALKTHROUGH_IPC.hotkey,
    ]);
  });

  test('the launcher’s page reaches only the launcher’s methods', () => {
    for (const { page, method } of Object.values(PAGE_CHANNELS)) {
      if (page === 'launcher' && method !== null) {
        assert.match(method, /^launcher\./);
      }
    }
  });

  test('Pad’s page reaches only the core’s pages, and no other page does', () => {
    for (const { page, method } of Object.values(PAGE_CHANNELS)) {
      if (page === 'pad' && method !== null) assert.match(method, /^pad\./);
      if (page !== 'pad') assert.doesNotMatch(method ?? '', /^pad\./);
    }
  });

  test('the main window reaches no launcher method but its Settings pages’', () => {
    // Settings › Launcher's, its apps that stay open as their last window
    // closes, Settings › Keys and Names', and the Activity Board's, a
    // window of the same page.
    const settings = new Set<string>([
      ...Object.values(LAUNCHER_SETTINGS_IPC),
      ...Object.values(LAST_WINDOW_IPC),
      ...Object.values(FILE_SEARCH_IPC),
      ...Object.values(ACTIVITY_IPC),
      ...Object.values(WORK_SESSIONS_IPC),
      ...Object.values(SPEAK_HISTORY_IPC),
      ...Object.values(SPEAK_TO_TYPE_IPC),
      ...Object.values(KEYS_IPC),
      // And Read Aloud, for a text result a run made.
      ...Object.values(READ_ALOUD_IPC),
    ]);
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
        APP_IPC.saving,
        APP_IPC.version,
        APP_IPC.commit,
        APP_IPC.contextMenu,
        APP_LOOK_IPC.now,
        IPC.cancelPlayback,
        IPC.toolsCancelPlayback,
        IPC.toolsCancelSource,
        IPC.mediaPlay,
        IPC.mediaPicture,
        IPC.mediaCancelPlay,
        IPC.mediaPlayTrack,
        // Stopping Cut by Words' call for words, as the page's Cancel.
        CUT_WORDS_IPC.stop,
        // Settings › Connected Apps: the folder dialog, and copying a key
        // so clipboard histories don't keep it.
        CONNECTED_APPS_IPC.chooseFolder,
        CONNECTED_APPS_IPC.copy,
        // Settings › Tweaks: the dialog an app is chosen in.
        TWEAKS_IPC.chooseApp,
        // Recipes: the folder dialog a recipe's results go to, and a folder
        // rule's folders.
        RECIPES_IPC.chooseFolder,
        RULES_IPC.chooseFolder,
        // System Settings.
        IPC.openPrivacySettings,
        MAC_IPC.openSettings,
        LAUNCHER_SETTINGS_IPC.openLoginItems,
        FILE_SEARCH_IPC.openFullDisk,
        BACKGROUND_IPC.openLoginItems,
        TWEAKS_IPC.openSettings,
        AGENDA_IPC.openSettings,
        // Start at Login, which macOS keeps.
        BACKGROUND_IPC.startAtLogin,
        BACKGROUND_IPC.setStartAtLogin,
        // Hotkeys held off while one is pressed.
        LAUNCHER_SETTINGS_IPC.startRecording,
        LAUNCHER_SETTINGS_IPC.stopRecording,
        // Which launcher draws the launcher: the app's own or the native one.
        LAUNCHER_KIND_IPC.get,
        LAUNCHER_KIND_IPC.set,
        // Colour schemes, which main passes to the core: Settings' list and
        // its changes, files and the clipboard; and what the launcher's
        // page is drawn by.
        SCHEMES_IPC.view,
        SCHEMES_IPC.choose,
        SCHEMES_IPC.appearance,
        SCHEMES_IPC.add,
        SCHEMES_IPC.change,
        SCHEMES_IPC.remove,
        SCHEMES_IPC.exportFile,
        SCHEMES_IPC.importFile,
        SCHEMES_IPC.copyLink,
        SCHEMES_IPC.inUse,
        // Opening the Activity Board's window and Disk Tidy's, from
        // Settings.
        ACTIVITY_IPC.open,
        TIDY_IPC.open,
        // Opening Record Meeting's window, and showing what a meeting
        // became in the main window.
        MEETING_IPC.open,
        MEETING_IPC.show,
        // Stopping notes being made, which main holds the call for, and
        // playing a point's moment in the Recordings page.
        MEETING_NOTES_IPC.cancel,
        MEETING_NOTES_IPC.play,
        // A press on a screen recording's bar, which main checks came from
        // the bar's own window before it asks the core.
        RECORD_SCREEN_IPC.barAct,
        // The main window's way into the launcher's screen.
        WINDOW_IPC.actionsFor,
        WINDOW_IPC.handBack,
        WINDOW_IPC.openLauncher,
        ...LAUNCHER_PAGE_SCREEN,
        // The panel's own height, while only its search field shows.
        PANEL_IPC.slim,
        // A query's times, which main writes with its own when the trace
        // is on.
        TRACE_IPC.report,
        TRACE_IPC.show,
        TRACE_IPC.frames,
        // A moment of the Offlane folder's screens, which main writes when
        // its trace is on.
        FOLDER_TRACE_IPC.report,
        // A press on an overlay, checked by the screen that shows it, and
        // a key or a drag on a grid.
        OVERLAY_IPC.press,
        OVERLAY_IPC.input,
        // Pad's window: put away, and a page's link opened in the browser.
        PAD_IPC.hide,
        PAD_IPC.openLink,
        // Files let go of on the Top-Edge Tray, and what is done to its
        // rows, checked by the tray that shows them.
        EDGE_TRAY_IPC.drop,
        EDGE_TRAY_IPC.act,
        // What is done to a capture's card or pinned picture, checked by
        // the screen that shows them.
        CAPTURE_SCREEN_IPC.act,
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
    file === 'launcher.ts' ? 'launcher' : file === 'pad.ts' ? 'pad' : 'main';
  const byPage: Record<PageName, Set<string>> = {
    main: new Set(),
    launcher: new Set(),
    pad: new Set(),
  };
  for (const file of readdirSync(preloads)) {
    for (const channel of named(file)) byPage[pageOfPreload(file)].add(channel);
  }

  test('every channel a preload names is its page’s', () => {
    for (const page of PAGES) {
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

  test('no page is told the name of the person using the Mac', () => {
    // Main has no channel for it, so the guard turns away any page asking.
    assert.equal(channelOf('user-name'), undefined);
    assert.equal(Object.hasOwn(APP_IPC, 'userName'), false);
    for (const page of ['main', 'launcher'] as const) {
      assert.equal(byPage[page].has('user-name'), false, page);
    }
    // And the main window's preload offers no way to ask.
    const preload = readFileSync(path.join(preloads, 'index.ts'), 'utf8');
    assert.doesNotMatch(preload, /\buserName\b/);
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

  test('a channel called from another page is refused unseen', async () => {
    const g = guarded();
    for (const [channel, { page }] of Object.entries(PAGE_CHANNELS)) {
      for (const from of others(page).map((one) => urlOf[one])) {
        assert.deepEqual(await g.invoke(channel, from), forbidden, channel);
        g.send(channel, from);
      }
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
      `${origins.pad}2/index.html`,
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

  test('no channel answers two pages', async () => {
    const g = guarded();
    for (const channel of Object.keys(PAGE_CHANNELS)) {
      const answered = (
        await Promise.all(PAGES.map((page) => g.invoke(channel, urlOf[page])))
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
    assert.equal(pageAt(urlOf.pad, origins), 'pad');
    assert.equal(pageAt(`${origins.main}_x`, origins), null);
    assert.equal(pageAt(undefined, origins), null);
  });

  test('an origin given with its slash still needs the slash', () => {
    assert.equal(isUnder('app://offlane/x', 'app://offlane/'), true);
    assert.equal(isUnder('app://offlane', 'app://offlane/'), false);
    assert.equal(isUnder('app://anything', ''), false);
  });

  test('origins that nest make a page neither', () => {
    const nested = {
      main: 'app://x/a',
      launcher: 'app://x/a/b',
      pad: 'app://x/p',
    };
    assert.equal(pageAt('app://x/a/b/index.html', nested), null);
    assert.equal(pageAt('app://x/a/c', nested), 'main');
  });
});
