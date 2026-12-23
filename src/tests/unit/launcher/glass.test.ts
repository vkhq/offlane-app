// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's windows are given the glass of the colour set in use, and
// keep to it as the set's mode changes while the app runs: Appearance
// changed in Settings, or macOS going dark or light under Match macOS. The
// windows are changed where they are, never made again or shown, and a
// page is told its colours only once its glass is right, so its tint is
// the set's own.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import type { Core } from 'offlane-core/dist/core.js';
import type { SchemeMode } from 'offlane-core/shared/launcher/scheme';
import { DEFAULT_SCHEME_ID } from 'offlane-core/shared/launcher/schemeBuiltIns';
import { callForPage } from '../../../main/ipc/adapter';
import { Schemes } from '../../../main/launcher/schemes';
import {
  glassFollowsSchemes,
  type GlassWindow,
  LauncherGlass,
} from '../../../main/launcher/screen/glass';
import { builtCore, fakeElectron, oneTool } from '../builtCore';

// macOS reaches its temporary folder through a link.
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'glass-')));
const cores: Core[] = [];
after(async () => {
  for (const core of cores) await core.shutdown();
  rmSync(dir, { recursive: true, force: true });
});

const mainDir = path.join(import.meta.dirname, '../../../main');

/** A window that notes nothing itself: what is asked of it is noted by the
 *  glass's own way to it, below. */
class FakeWindow extends EventEmitter {
  destroyed = false;
  constructor(readonly name: string) {
    super();
  }
  getNativeWindowHandle = () => Buffer.alloc(8);
  isDestroyed = () => this.destroyed;
  close(): void {
    this.destroyed = true;
    this.emit('closed');
  }
}

const windowOf = (name: string) => new FakeWindow(name);
const asWindow = (window: FakeWindow) => window as unknown as GlassWindow;

/** A glass that notes each appearance asked of a window. */
function glassOf(canChange = true) {
  const asked: [string, SchemeMode][] = [];
  const glass = new LauncherGlass({
    set: (window, look) => {
      asked.push([(window as unknown as FakeWindow).name, look]);
      return true;
    },
    canChange: () => canChange,
  });
  return { glass, asked };
}

/** Main's schemes over a core of their own, with a glass that follows
 *  them, as the app joins the two. */
async function started(systemDark: boolean) {
  const root = mkdtempSync(path.join(dir, 'case-'));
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
  cores.push(core);
  const system = { dark: systemDark };
  const { glass, asked } = glassOf();
  const schemes = new Schemes({
    call: (method, params) =>
      callForPage<unknown>(core.registry, { id: 0 }, method, params),
    systemDark: () => system.dark,
    material: () => glass.mode(),
    log: () => {},
  });
  glassFollowsSchemes(glass, schemes);
  await schemes.refresh();
  // As the app starts: the glass is said, then the windows are made.
  glass.follow(schemes.mode());
  return { schemes, system, glass, asked };
}

describe('the launcher’s glass', () => {
  test('is given to each window as it is made, in the mode said at the start', () => {
    const { glass, asked } = glassOf();
    assert.equal(glass.mode(), undefined);
    glass.follow('light');
    assert.equal(glass.mode(), 'light');
    glass.dress(asWindow(windowOf('panel')));
    assert.deepEqual(asked, [['panel', 'light']]);
  });

  test('is dark for a window made before it is said, and put right when it is', () => {
    const { glass, asked } = glassOf();
    glass.dress(asWindow(windowOf('bar')));
    glass.follow('light');
    assert.deepEqual(asked, [
      ['bar', 'dark'],
      ['bar', 'light'],
    ]);
  });

  test('changes every window still open, in place, when the mode does', () => {
    const { glass, asked } = glassOf();
    glass.follow('dark');
    const panel = windowOf('panel');
    const tray = windowOf('tray');
    const menu = windowOf('menu');
    for (const window of [panel, tray, menu]) glass.dress(asWindow(window));
    menu.close();
    asked.length = 0;
    assert.equal(glass.follow('light'), true);
    assert.deepEqual(asked, [
      ['panel', 'light'],
      ['tray', 'light'],
    ]);
    assert.equal(glass.mode(), 'light');
    // One made from now on is made light, and goes back with the others.
    glass.dress(asWindow(windowOf('pill')));
    asked.length = 0;
    glass.follow('dark');
    assert.deepEqual(asked, [
      ['panel', 'dark'],
      ['tray', 'dark'],
      ['pill', 'dark'],
    ]);
  });

  test('asks nothing of the windows while the mode stays', () => {
    const { glass, asked } = glassOf();
    glass.follow('dark');
    glass.dress(asWindow(windowOf('panel')));
    asked.length = 0;
    assert.equal(glass.follow('dark'), true);
    assert.deepEqual(asked, []);
  });

  test('never asks a window that has gone, and lets go of it', () => {
    const { glass, asked } = glassOf();
    glass.follow('dark');
    const gone = windowOf('gone');
    glass.dress(asWindow(gone));
    // Destroyed without its closing having been heard.
    gone.destroyed = true;
    asked.length = 0;
    glass.follow('light');
    glass.follow('dark');
    assert.deepEqual(asked, []);
  });

  test('a window dressed twice is still asked once', () => {
    const { glass, asked } = glassOf();
    glass.follow('dark');
    const panel = windowOf('panel');
    glass.dress(asWindow(panel));
    glass.dress(asWindow(panel));
    asked.length = 0;
    glass.follow('light');
    assert.deepEqual(asked, [['panel', 'light']]);
    assert.equal(panel.listenerCount('closed'), 1);
  });

  test('stays as first made where a window can’t be made light again', () => {
    const { glass, asked } = glassOf(false);
    glass.follow('dark');
    glass.dress(asWindow(windowOf('panel')));
    asked.length = 0;
    assert.equal(glass.follow('light'), false);
    assert.deepEqual(asked, []);
    // The pages go on being drawn as over dark glass.
    assert.equal(glass.mode(), 'dark');
  });
});

describe('the glass, as the colour set’s mode changes', () => {
  test('follows Appearance changed in Settings, before a page is told', async () => {
    const { schemes, glass, asked } = await started(true);
    assert.equal(glass.mode(), 'dark');
    const panel = windowOf('panel');
    const tray = windowOf('tray');
    glass.dress(asWindow(panel));
    glass.dress(asWindow(tray));
    assert.deepEqual(asked, [
      ['panel', 'dark'],
      ['tray', 'dark'],
    ]);
    asked.length = 0;
    // What a page would be told, as each change is told.
    const told: (string | undefined)[] = [];
    schemes.onChange(() => told.push(schemes.inUse().colours?.tint));

    await schemes.setAppearance('light');
    assert.deepEqual(asked, [
      ['panel', 'light'],
      ['tray', 'light'],
    ]);
    const light = schemes.scheme(DEFAULT_SCHEME_ID).light.tint;
    // The set's own tint, as after a restart: not the nearly solid one
    // drawn over glass of the other appearance.
    assert.deepEqual(told, [light]);
    assert.equal(schemes.inUse().colours?.tint, light);

    asked.length = 0;
    await schemes.setAppearance('dark');
    assert.deepEqual(asked, [
      ['panel', 'dark'],
      ['tray', 'dark'],
    ]);
    // The launcher's own dark colours again, as its CSS has them.
    assert.equal(schemes.inUse().colours, null);
  });

  test('follows macOS under Match macOS, and not under Dark or Light', async () => {
    const { schemes, system, glass, asked } = await started(false);
    glass.dress(asWindow(windowOf('panel')));
    // Choosing Match macOS while macOS is light is itself a change.
    await schemes.setAppearance('system');
    assert.deepEqual(asked, [
      ['panel', 'dark'],
      ['panel', 'light'],
    ]);
    asked.length = 0;

    system.dark = true;
    schemes.systemChanged();
    assert.deepEqual(asked, [['panel', 'dark']]);
    assert.equal(schemes.inUse().colours, null);

    system.dark = false;
    schemes.systemChanged();
    assert.deepEqual(asked, [
      ['panel', 'dark'],
      ['panel', 'light'],
    ]);
    assert.equal(
      schemes.inUse().colours?.tint,
      schemes.scheme(DEFAULT_SCHEME_ID).light.tint,
    );

    // Set to Light, macOS going dark changes nothing.
    await schemes.setAppearance('light');
    asked.length = 0;
    system.dark = true;
    schemes.systemChanged();
    assert.deepEqual(asked, []);
    assert.equal(glass.mode(), 'light');
  });

  test('asks nothing of the windows for a change that keeps the mode', async () => {
    const { schemes, glass, asked } = await started(true);
    glass.dress(asWindow(windowOf('panel')));
    asked.length = 0;
    await schemes.setAppearance('dark');
    await schemes.list();
    assert.deepEqual(asked, []);
  });

  test('is not said by a change heard before the app has said it', async () => {
    const { glass } = glassOf();
    const listeners: (() => void)[] = [];
    glassFollowsSchemes(glass, {
      mode: () => 'light',
      onChange: (listener) => {
        listeners.push(listener);
        return () => {};
      },
    });
    for (const listener of listeners) listener();
    assert.equal(glass.mode(), undefined);
  });
});

describe('the app’s windows and the glass', () => {
  const index = readFileSync(path.join(mainDir, 'index.ts'), 'utf8');

  test('the glass follows the schemes before any page is told of them', () => {
    const follows = index.indexOf(
      'glassFollowsSchemes(launcherGlass, schemes)',
    );
    const pages = index.indexOf('registerSchemesIpc({');
    assert.ok(follows > 0 && pages > follows);
    assert.match(index, /material: \(\) => launcherGlass\.mode\(\)/);
    assert.match(index, /launcherGlass\.follow\(schemes\.mode\(\)\);/);
  });

  test('the launcher, the capture windows and the recording bar are handed the glass that follows', () => {
    // Left without it, each falls back to the dark glass alone, which
    // never changes, while the pages are told their glass has.
    const starters = [
      'startRecordScreen({',
      'startLauncher({',
      'startCaptureScreen({',
    ];
    const handed = 'dress: launcherGlass.dress,';
    for (const [at, starter] of starters.entries()) {
      const from = index.indexOf(starter);
      const next = starters[at + 1];
      const to = next ? index.indexOf(next) : index.length;
      assert.ok(from > 0 && to > from, starter);
      assert.ok(index.slice(from, to).includes(handed), starter);
    }
  });

  test('Settings doesn’t say the glass waits for Offlane to open again', () => {
    const settings = readFileSync(
      path.join(mainDir, '../renderer/settings/schemes/ColourSchemes.tsx'),
      'utf8',
    );
    assert.match(
      settings,
      /note="Which of a scheme’s two sets the launcher uses\."/,
    );
    assert.doesNotMatch(settings, /next time Offlane opens/);
  });

  test('no launcher window is made in a glass it then keeps', () => {
    const files = readdirSync(mainDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => ({
        file,
        text: readFileSync(path.join(mainDir, file), 'utf8'),
      }));
    for (const { file, text } of files) {
      // Told once whether it is dark, a window could never follow.
      assert.doesNotMatch(text, /setWindowAppearance\([^)]*\?/, file);
    }
    // Each window on the launcher's material is dressed by the glass.
    for (const { file, text } of files) {
      if (!text.includes("vibrancy: 'hud'")) continue;
      assert.match(text, /\bdress\(/, file);
    }
  });
});
