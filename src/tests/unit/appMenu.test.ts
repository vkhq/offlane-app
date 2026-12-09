// SPDX-License-Identifier: GPL-3.0-or-later
// The app menu: Quit Offlane with no shortcut, ⌘Q hidden and closing the
// windows, and no ⌘⌥Q or Hide items.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MenuItemConstructorOptions } from 'electron';

import { appMenuItems, setAppMenu } from '../../main/appMenu';

const setUp = () => {
  const calls: string[] = [];
  const items = appMenuItems({
    closeWindows: () => void calls.push('close windows'),
    quit: () => void calls.push('quit'),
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

test('the menu bar is the app menu and Electron’s own menus', () => {
  const built: MenuItemConstructorOptions[][] = [];
  let set: unknown = 'unset';
  setAppMenu(
    {
      buildFromTemplate: (template) => {
        built.push(template as MenuItemConstructorOptions[]);
        return 'menu' as never;
      },
      setApplicationMenu: (menu) => void (set = menu),
    },
    'Offlane',
    { closeWindows: () => {}, quit: () => {} },
  );
  assert.equal(set, 'menu');
  const [bar] = built;
  assert.equal(bar[0].label, 'Offlane');
  assert.deepEqual(
    bar.slice(1).map(({ role }) => role),
    ['fileMenu', 'editMenu', 'viewMenu', 'windowMenu'],
  );
});
