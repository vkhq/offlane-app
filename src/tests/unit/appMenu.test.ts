// SPDX-License-Identifier: GPL-3.0-or-later
// The app menu: Quit Offlane with no shortcut, ⌘Q hidden and closing the
// windows, and no ⌘⌥Q or Hide items. The Window menu: Show Launcher, with
// the launcher's hotkey shown but not taken.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MenuItemConstructorOptions } from 'electron';

import {
  appMenuItems,
  type LauncherLine,
  setAppMenu,
  SHOW_LAUNCHER,
  windowMenuItems,
} from '../../main/appMenu';

const setUp = () => {
  const calls: string[] = [];
  const items = appMenuItems({
    closeWindows: () => void calls.push('close windows'),
    quit: () => void calls.push('quit'),
    showLauncher: () => void calls.push('show launcher'),
  });
  const click = (item: MenuItemConstructorOptions) =>
    item.click?.({} as never, undefined, {} as never);
  return { calls, items, click };
};

test('the app menu lists About, Services and Quit Offlane, and no Hide items', () => {
  const { items } = setUp();
  const shown = items.filter(({ visible }) => visible !== false);
  assert.deepEqual(
    shown.map(({ role, label, type }) => role ?? label ?? type),
    ['about', 'separator', 'services', 'separator', 'Quit Offlane'],
  );
  for (const { role } of items) {
    assert.ok(!['hide', 'hideOthers', 'unhide', 'quit'].includes(role ?? ''));
  }
});

test('Quit Offlane has no shortcut, and runs the quit', () => {
  const { items, calls, click } = setUp();
  const quit = items.find(({ label }) => label === 'Quit Offlane');
  assert.ok(quit);
  assert.equal(quit.accelerator, undefined);
  assert.notEqual(quit.visible, false);
  click(quit);
  assert.deepEqual(calls, ['quit']);
});

test('⌘Q is a hidden item that closes the windows; ⌘⌥Q is nothing', () => {
  const { items, calls, click } = setUp();
  const accelerators = items.flatMap(({ accelerator }) =>
    accelerator ? [String(accelerator)] : [],
  );
  assert.deepEqual(accelerators, ['Command+Q']);
  const commandQ = items.find(({ accelerator }) => accelerator === 'Command+Q');
  assert.ok(commandQ);
  assert.equal(commandQ.visible, false);
  click(commandQ);
  assert.deepEqual(calls, ['close windows']);
});

const barFor = (launcher: LauncherLine) => {
  const built: MenuItemConstructorOptions[][] = [];
  let set: unknown = 'unset';
  const calls: string[] = [];
  setAppMenu(
    {
      buildFromTemplate: (template) => {
        built.push(template as MenuItemConstructorOptions[]);
        return 'menu' as never;
      },
      setApplicationMenu: (menu) => void (set = menu),
    },
    'Offlane',
    {
      closeWindows: () => {},
      quit: () => {},
      showLauncher: () => void calls.push('show launcher'),
    },
    launcher,
  );
  assert.equal(set, 'menu');
  return { bar: built[0], calls };
};

const showLauncherIn = (items: MenuItemConstructorOptions[]) => {
  const item = items.find(({ label }) => label === SHOW_LAUNCHER);
  assert.ok(item);
  return item;
};

test('the menu bar is the app menu, Electron’s own menus, and the Window menu', () => {
  const { bar } = barFor({ showable: true, hotkey: 'Alt+Space' });
  assert.equal(bar[0].label, 'Offlane');
  assert.deepEqual(
    bar.slice(1).map(({ role }) => role),
    ['fileMenu', 'editMenu', 'viewMenu', 'window'],
  );
  const windowMenu = bar[4];
  assert.equal(windowMenu.label, 'Window');
  // Electron's own items are still there, around Show Launcher.
  assert.deepEqual(
    (windowMenu.submenu as MenuItemConstructorOptions[]).map(
      ({ role, label, type }) => role ?? label ?? type,
    ),
    ['minimize', 'zoom', 'separator', SHOW_LAUNCHER, 'separator', 'front'],
  );
});

test('Show Launcher in the Window menu shows the launcher', () => {
  const { bar, calls } = barFor({ showable: true, hotkey: 'Alt+Space' });
  const item = showLauncherIn(bar[4].submenu as MenuItemConstructorOptions[]);
  assert.notEqual(item.enabled, false);
  assert.notEqual(item.visible, false);
  item.click?.({} as never, undefined, {} as never);
  assert.deepEqual(calls, ['show launcher']);
});

test('Show Launcher shows the launcher’s hotkey, and never takes it', () => {
  const item = showLauncherIn(
    windowMenuItems(
      { showLauncher: () => {} },
      { showable: true, hotkey: 'Command+Shift+Space' },
    ),
  );
  assert.equal(item.accelerator, 'Command+Shift+Space');
  assert.equal(item.registerAccelerator, false);
});

test('Show Launcher has no shortcut while the launcher holds no hotkey', () => {
  const item = showLauncherIn(
    windowMenuItems(
      { showLauncher: () => {} },
      { showable: true, hotkey: null },
    ),
  );
  assert.equal(item.accelerator, undefined);
  assert.notEqual(item.enabled, false);
});

test('Show Launcher is dimmed while there is no launcher to show', () => {
  const item = showLauncherIn(
    windowMenuItems(
      { showLauncher: () => {} },
      { showable: false, hotkey: null },
    ),
  );
  assert.equal(item.enabled, false);
});
