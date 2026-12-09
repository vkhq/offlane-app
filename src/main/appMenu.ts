// SPDX-License-Identifier: GPL-3.0-or-later
// The app menu. Electron's Menu is passed in, so unit tests can load this.
import type { Menu, MenuItemConstructorOptions } from 'electron';

import { QUIT_OFFLANE } from './quitting';

/** What the app menu's items do. */
export type AppMenuActions = {
  /** ⌘Q: closes the app's windows, and its Dock icon goes. */
  closeWindows: () => void;
  /** Quit Offlane: the core, the app and the launcher, asked first while
   *  work is under way. */
  quit: () => void;
};

/**
 * The app menu's items. Quit Offlane has no shortcut, as it ends all of
 * Offlane. ⌘Q only closes the windows: its item is hidden, so the menu
 * never lists ⌘Q as a quit. There are no Hide items, as ⌘Tab covers them.
 */
export function appMenuItems(
  actions: AppMenuActions,
): MenuItemConstructorOptions[] {
  return [
    { role: 'about' },
    { type: 'separator' },
    { role: 'services' },
    { type: 'separator' },
    { label: QUIT_OFFLANE, click: () => actions.quit() },
    {
      label: 'Close Windows',
      accelerator: 'Command+Q',
      visible: false,
      click: () => actions.closeWindows(),
    },
  ];
}

/** macOS's menu bar: Electron's own, but for the app menu above. */
export function setAppMenu(
  menu: Pick<typeof Menu, 'buildFromTemplate' | 'setApplicationMenu'>,
  name: string,
  actions: AppMenuActions,
): void {
  menu.setApplicationMenu(
    menu.buildFromTemplate([
      { label: name, submenu: appMenuItems(actions) },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  );
}
