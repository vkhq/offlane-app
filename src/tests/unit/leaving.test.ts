// SPDX-License-Identifier: GPL-3.0-or-later
// The app's own way out, over an Electron that closes windows, quits and
// calls the installer in the order the real one does (its browser.cc,
// window_list.cc and electron_api_auto_updater.cc), with the app's real
// windows in it.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';

import type { Capture } from 'offlane-core/shared/capture/types';
import { Leaving, type LeavingDeps } from '../../main/leaving';
import { quitEvent } from '../../main/launcher/screen/appearance';
import { PageSaves } from '../../main/pageSaves';
import { type QuitEvent, quitFromDock, QuitFlow } from '../../main/quitting';

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** An event that can be called off. */
const event = () => {
  const made = {
    defaultPrevented: false,
    preventDefault: () => void (made.defaultPrevented = true),
  };
  return made;
};

/** An object that takes any call, and does nothing but what `own` does. */
const lenient = <T extends object>(own: T): T =>
  new Proxy(own, {
    get: (target, key) =>
      key in target || typeof key === 'symbol'
        ? Reflect.get(target, key, target)
        : () => undefined,
  });

let pages = 0;
let windows: FakeWindow[] = [];

class FakeWindow extends EventEmitter {
  readonly webContents = lenient(
    Object.assign(new EventEmitter(), {
      id: (pages += 1),
      isDestroyed: () => this.gone,
      isLoading: () => false,
    }),
  );
  gone = false;
  private shown: boolean;

  constructor(options: { show?: boolean } = {}) {
    super();
    this.shown = options.show !== false;
    windows.push(this);
    // What a test doesn't look at is taken and forgotten.
    return lenient(this);
  }
  isDestroyed = () => this.gone;
  isVisible = () => this.shown;
  show = () => void (this.shown = true);
  showInactive = this.show;
  hide = () => void (this.shown = false);
  loadURL = async () => {};
  getBounds = () => ({ x: 0, y: 0, width: 10, height: 10 });
  /** Closes as asked to, unless what it shows keeps it. */
  close = () => {
    const closing = event();
    this.emit('close', closing);
    if (!closing.defaultPrevented) this.destroy();
  };
  destroy = () => {
    if (this.gone) return;
    this.gone = true;
    windows = windows.filter((window) => window.webContents.id !== this.id());
    this.emit('closed');
    if (windows.length === 0) electron.allClosed();
  };
  private id = () => this.webContents.id;
}

/** The parts of Electron that quit, and what they came to. */
const electron = {
  /** Electron's own idea that it is quitting. */
  quitting: false,
  /** Called once every window has closed, by the updater. */
  whenClosed: null as (() => void) | null,
  ended: [] as string[],
  app: new EventEmitter(),

  closeAll: () => {
    for (const window of windows.slice().reverse()) window.close();
  },
  quit: () => {
    if (electron.quitting) return;
    const asked = event();
    electron.app.emit('before-quit', asked);
    if (asked.defaultPrevented) return;
    electron.quitting = true;
    if (windows.length === 0) electron.shutDown();
    else electron.closeAll();
  },
  shutDown: () => {
    const asked = event();
    electron.app.emit('will-quit', asked);
    if (asked.defaultPrevented) electron.quitting = false;
    else electron.ended.push('quit');
  },
  allClosed: () => {
    if (electron.quitting) electron.shutDown();
    else electron.app.emit('window-all-closed');
    electron.whenClosed?.();
  },
  /** autoUpdater.quitAndInstall: the windows first, then the installer,
   *  which writes what it needs and only then quits the app. */
  quitAndInstall: () => {
    const handOver = () => {
      electron.whenClosed = null;
      setTimeout(() => {
        if (electron.ended.length > 0) return;
        electron.ended.push('handed over');
        electron.quit();
      }, 20);
    };
    if (windows.length === 0) return handOver();
    electron.whenClosed = handOver;
    electron.closeAll();
  },
};

const display = { workArea: { x: 0, y: 0, width: 1440, height: 900 } };
const fakeElectron = {
  app: lenient(Object.assign(electron.app, { isPackaged: true })),
  BrowserWindow: FakeWindow,
  screen: lenient(
    Object.assign(new EventEmitter(), {
      getCursorScreenPoint: () => ({ x: 5, y: 5 }),
      getDisplayNearestPoint: () => display,
      getAllDisplays: () => [display],
    }),
  ),
  shell: lenient({}),
  Menu: lenient({}),
  nativeImage: lenient({}),
};

// The windows' own modules, loaded with that Electron in the real one's
// place, and the names the build gives each page's address and preload.
type Load = (request: string, parent: unknown, isMain: boolean) => unknown;
const internal = Module as unknown as { _load: Load };
const load = internal._load;
internal._load = function (request, parent, isMain) {
  if (request === 'electron') return fakeElectron;
  return load.call(this, request, parent, isMain);
};
for (const page of ['LAUNCHER', 'PAD']) {
  for (const part of ['', 'PRELOAD_']) {
    Object.assign(globalThis, {
      [`${page}_WINDOW_${part}WEBPACK_ENTRY`]: 'file:///index.html',
    });
  }
}
const main = <T>(file: string): T =>
  createRequire(__filename)(path.join('../../main', file)) as T;
const { createPadWindow } =
  main<typeof import('../../main/pad/window')>('pad/window');
const { routeWindow } =
  main<typeof import('../../main/routeWindow')>('routeWindow');
const { createPanel } = main<
  typeof import('../../main/launcher/screen/window')
>('launcher/screen/window');
const { Pill } = main<typeof import('../../main/launcher/screen/pill')>(
  'launcher/screen/pill',
);
const { makeOverlayWindow } = main<
  typeof import('../../main/launcher/screen/overlayWindow')
>('launcher/screen/overlayWindow');
const { makeEdgeTrayWindow } = main<
  typeof import('../../main/launcher/screen/edgeTrayWindow')
>('launcher/screen/edgeTrayWindow');
const { makeBarWindow } = main<
  typeof import('../../main/recordScreen/barWindow')
>('recordScreen/barWindow');
const { makeCardsWindow, makePinWindow, makePreviewWindow } =
  main<typeof import('../../main/capture/windows')>('capture/windows');
internal._load = load;

const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-leave-')));
after(() => rmSync(folder, { recursive: true, force: true }));

beforeEach(() => {
  windows = [];
  electron.quitting = false;
  electron.whenClosed = null;
  electron.ended = [];
  electron.app.removeAllListeners();
});

/** The app's way out, hung off Electron's events as main hangs it. */
function leavingOf(saves: PageSaves, over: Partial<LeavingDeps> = {}) {
  const steps: string[] = [];
  // This test's own, so a timer left from it can't end a later one's app.
  const { ended } = electron;
  const leaving = new Leaving({
    onlyWindows: () => false,
    closeWindows: () => void steps.push('close windows'),
    leaveCore: async () => void steps.push('leave core'),
    holdForPage: (held, again) => saves.hold(held, again),
    begin: () => void steps.push('begin'),
    quitApp: electron.quit,
    exitApp: () => void ended.push('exit'),
    quitWithinMs: 1000,
    endsWithWindows: false,
    installWithinMs: 1000,
    log: (line) => void steps.push(line),
    ...over,
  });
  electron.app.on('window-all-closed', () => leaving.windowAllClosed());
  electron.app.on('before-quit', (held) => leaving.beforeQuit(held));
  electron.app.on('will-quit', (held) => leaving.willQuit(held));
  return { leaving, steps };
}

/** One of every kind of window the app has: some open, some hidden. */
function openEverything(isQuitting: () => boolean, saves: PageSaves) {
  const dress = () => {};
  // The main window, as main makes it: closing waits for its page's saves.
  const mainWindow = new FakeWindow();
  mainWindow.on('close', (closing: { preventDefault(): void }) => {
    if (!isQuitting()) saves.hold(closing, () => mainWindow.close());
  });
  for (const label of ['activity', 'tidy', 'meeting']) {
    routeWindow({
      url: 'app://bundle/main_window/x',
      origin: 'app://bundle/main_window',
      preload: '/preload.js',
      title: label,
      width: 10,
      height: 10,
      minWidth: 1,
      minHeight: 1,
      label,
    }).open();
  }
  const pad = () =>
    createPadWindow({
      placeFile: path.join(folder, 'place.json'),
      isQuitting,
      otherWindowShown: () => true,
    });
  pad().open(null);
  const putAway = pad();
  putAway.open(null);
  putAway.hide();
  createPanel(isQuitting);
  createPanel(isQuitting).window.show();
  new Pill(() => null, dress).follow('run');
  for (const kind of ['material', 'clear', 'lock', 'grid'] as const) {
    makeOverlayWindow(kind as never, dress, () => {});
  }
  makeEdgeTrayWindow(dress);
  makeBarWindow(dress, { moved: () => null, movedTo: () => {} });
  makeCardsWindow(dress, () => {}).show();
  makePinWindow(
    dress,
    { width: 4, height: 3 } as Capture,
    { x: 0, y: 0, width: 4, height: 3 },
    () => {},
  );
  makePreviewWindow(dress);
  return windows.length;
}

describe('a quit for an update, with every kind of window', () => {
  test('called as it is, the installer is never reached: two windows only hide', async () => {
    const saves = new PageSaves();
    const { leaving } = leavingOf(saves);
    openEverything(() => leaving.quitting, saves);
    electron.quitAndInstall();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(electron.ended, []);
    // Both of Pad's, and both of the launcher's.
    assert.equal(windows.length, 4);
    for (const window of windows) assert.equal(window.isVisible(), false);
  });

  test('each one closes, and the installer is handed over to before the app ends', async () => {
    // The page still has a change that it never says it saved.
    const saves = new PageSaves(() => {}, 20);
    const { leaving, steps } = leavingOf(saves);
    assert.equal(
      openEverything(() => leaving.quitting, saves),
      18,
    );
    const flow = new QuitFlow({
      ask: async () => ({ stopped: true }),
      holdStarts: () => {},
      confirm: async () => true,
      leave: async () => {},
      quitLauncher: async () => {},
      quitApp: electron.quit,
      coreGone: async () => {
        saves.set(true);
        return true;
      },
      reopenLauncher: async () => {},
      readyForUpdate: () => leaving.forUpdate(),
      log: () => {},
    });
    const quitting = flow.quitForUpdate(electron.quitAndInstall);
    assert.deepEqual(await quitting, { installing: true });
    assert.equal(windows.length, 0);
    await new Promise((resolve) => setTimeout(resolve, 60));
    // Ended by Electron itself, after the hand-over; never by `exit`.
    assert.deepEqual(electron.ended, ['handed over', 'quit']);
    assert.deepEqual(steps, ['leave core', 'begin']);
  });

  test('with no window at all, it goes the same way', async () => {
    const { leaving } = leavingOf(new PageSaves());
    assert.equal(await leaving.forUpdate(), true);
    electron.quitAndInstall();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(electron.ended, ['handed over', 'quit']);
  });

  test('an installer that never quits the app doesn’t leave it running', async () => {
    const { leaving } = leavingOf(new PageSaves(), { installWithinMs: 20 });
    assert.equal(await leaving.forUpdate(), true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(electron.ended, ['exit']);
  });

  test('a quit begun meanwhile goes on as itself, and the update is off', async () => {
    const left: (() => void)[] = [];
    const { leaving } = leavingOf(new PageSaves(), {
      leaveCore: () => new Promise((resolve) => void left.push(resolve)),
    });
    const ready = leaving.forUpdate();
    electron.quit();
    for (const done of left) done();
    assert.equal(await ready, false);
    assert.equal(await leaving.forUpdate(), false);
    await turn();
    assert.deepEqual(electron.ended, ['exit']);
  });
});

/** The app with its window, its launcher and a job, asked to quit by an
 *  event the native part reads as `asked`. */
function askedBy(asked: QuitEvent | null, saves = new PageSaves()) {
  const native = { setDark: () => false, quitEvent: () => asked };
  const job = { status: 'running' };
  let mainWindow: FakeWindow | null = null;
  const { leaving, steps } = leavingOf(saves, {
    onlyWindows: () => quitFromDock(quitEvent(native)),
    closeWindows: () => mainWindow?.close(),
    leaveCore: async () => {
      steps.push('leave core');
      job.status = 'stopped';
    },
  });
  const { window: panel } = createPanel(() => leaving.quitting);
  mainWindow = new FakeWindow();
  mainWindow.on('close', (closing: { preventDefault(): void }) => {
    if (!leaving.quitting) saves.hold(closing, () => mainWindow?.close());
  });
  return { leaving, steps, job, panel, mainWindow };
}

describe('a quit by who sent it', () => {
  const DOCK = { sender: 'com.apple.dock', reason: null };

  test('the Dock: the window closes, and the app, its launcher and its job carry on', async () => {
    const { leaving, steps, job, panel, mainWindow } = askedBy(DOCK);
    electron.quit();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(mainWindow.isDestroyed(), true);
    assert.equal(panel.isDestroyed(), false);
    assert.equal(job.status, 'running');
    // Nothing of a quit was begun: no hotkey let go of, no core left.
    assert.deepEqual(steps, []);
    assert.equal(leaving.quitting, false);
    assert.deepEqual(electron.ended, []);
  });

  test('the Dock: the page’s last change is saved before its window closes', async () => {
    const saves = new PageSaves();
    const { mainWindow } = askedBy(DOCK, saves);
    saves.set(true);
    electron.quit();
    assert.equal(mainWindow.isDestroyed(), false);
    saves.set(false);
    await turn();
    assert.equal(mainWindow.isDestroyed(), true);
    assert.deepEqual(electron.ended, []);
  });

  test('the Dock: no time limit is left running that would end the app later', async () => {
    const closed: string[] = [];
    leavingOf(new PageSaves(), {
      onlyWindows: () => true,
      closeWindows: () => void closed.push('windows'),
      quitWithinMs: 10,
    });
    electron.quit();
    electron.quit();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(closed, ['windows', 'windows']);
    assert.deepEqual(electron.ended, []);
  });

  test('a quit after the Dock’s ends the app as ever', async () => {
    let asked: QuitEvent | null = DOCK;
    const { steps } = leavingOf(new PageSaves(), {
      onlyWindows: () => quitFromDock(asked),
    });
    electron.quit();
    asked = null;
    electron.quit();
    await turn();
    assert.deepEqual(steps, ['close windows', 'begin', 'leave core']);
    assert.deepEqual(electron.ended, ['exit']);
  });

  test('the Dock, while another quit waits for the page: that quit goes on', async () => {
    const saves = new PageSaves();
    let asked: QuitEvent | null = null;
    const { leaving, steps } = leavingOf(saves, {
      onlyWindows: () => quitFromDock(asked),
    });
    saves.set(true);
    electron.quit();
    asked = DOCK;
    electron.quit();
    assert.equal(steps.includes('close windows'), false);
    saves.set(false);
    await turn();
    await turn();
    assert.equal(leaving.quitting, true);
    assert.ok(electron.ended.includes('exit'));
  });

  const ends: [string, QuitEvent | null][] = [
    ['another app', { sender: 'com.apple.ScriptEditor2', reason: null }],
    ['a script, which is no app', { sender: '', reason: null }],
    // The codes of macOS's AERegistry.h: log out, restart, shut down, quit all.
    ...['rlgo', 'logo', 'rest', 'rrst', 'shut', 'rsdn', 'quia'].flatMap(
      (reason): [string, QuitEvent][] => [
        [`macOS, for ${reason}`, { sender: 'com.apple.loginwindow', reason }],
        [`the Dock, for ${reason}`, { ...DOCK, reason }],
      ],
    ),
    ['the Dock, for a reason that can’t be read', { ...DOCK, reason: '' }],
    ['one that can’t be told', null],
    ['an answer that is no such event', {} as QuitEvent],
    ['the Dock, with the reason unread', { sender: DOCK.sender } as QuitEvent],
  ];
  for (const [who, asked] of ends) {
    test(`${who}: the app ends, at once`, async () => {
      const { leaving, steps, mainWindow } = askedBy(asked);
      electron.quit();
      assert.equal(leaving.quitting, true);
      assert.equal(mainWindow.isDestroyed(), true);
      await turn();
      assert.deepEqual(steps, ['begin', 'leave core']);
      assert.deepEqual(electron.ended, ['exit']);
    });
  }

  test('a native part that is missing, older or failing can’t tell, so the app ends', (t) => {
    t.mock.method(console, 'warn', () => {});
    const setDark = () => false;
    const failing = () => {
      throw new Error('no');
    };
    assert.equal(quitEvent(null), null);
    assert.equal(quitEvent({ setDark }), null);
    assert.equal(quitEvent({ setDark, quitEvent: failing }), null);
    assert.equal(quitFromDock(null), false);
  });

  test('main and the native part are joined as these tests join them', () => {
    const read = (file: string) =>
      readFileSync(path.join(__dirname, '../../main', file), 'utf8');
    const index = read('index.ts');
    assert.match(
      index,
      /onlyWindows: \(\) => openReady && quitFromDock\(quitEvent\(\)\),\n {2}closeWindows: putWindowsAway,/,
    );
    // ⌘Q closes the windows the same way.
    const commandQ = index.slice(index.indexOf('const closeWindows = '));
    assert.match(
      commandQ.slice(0, commandQ.indexOf('\n};')),
      /putWindowsAway\(\)/,
    );
    const mm = read('launcher/native_modules/window_appearance.mm');
    for (const part of ['"quitEvent"', '"sender"', '"reason"']) {
      assert.ok(mm.includes(part), part);
    }
    // For a logout, a restart and a shutdown alike: any reason at all.
    assert.match(mm, /attributeDescriptorForKeyword:kAEQuitReason/);
  });
});

describe('an ordinary quit, as before', () => {
  test('the windows close, the core is let go of, and the app exits', async () => {
    const saves = new PageSaves();
    const { leaving, steps } = leavingOf(saves);
    openEverything(() => leaving.quitting, saves);
    electron.quit();
    assert.equal(windows.length, 0);
    await turn();
    assert.deepEqual(steps, ['begin', 'leave core']);
    assert.deepEqual(electron.ended, ['exit']);
  });

  test('the page’s last change is saved first', async () => {
    const saves = new PageSaves();
    const { leaving } = leavingOf(saves);
    saves.set(true);
    electron.quit();
    assert.equal(leaving.quitting, false);
    saves.set(false);
    await turn();
    assert.equal(leaving.quitting, true);
    await turn();
    assert.deepEqual(electron.ended, ['exit']);
  });

  test('however it goes, it is over within its time', async () => {
    leavingOf(new PageSaves(), {
      quitWithinMs: 20,
      leaveCore: () => new Promise(() => {}),
    });
    electron.quit();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.ok(electron.ended.includes('exit'));
  });

  test('the last window closing ends the app once it quits, and not before', async () => {
    const { leaving } = leavingOf(new PageSaves());
    new FakeWindow().close();
    await turn();
    assert.deepEqual(electron.ended, []);
    // As a SIGTERM brings it.
    leaving.beforeQuit(event());
    leaving.windowAllClosed();
    await turn();
    assert.deepEqual(electron.ended, ['exit']);
  });
});
