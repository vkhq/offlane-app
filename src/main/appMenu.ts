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
  /** Show Launcher: the launcher in use, as its hotkey shows it. */
  showLauncher: () => void;
};

/** What the Window menu says of the launcher. */
export type LauncherLine = {
  /** Whether there is one to show now. */
  showable: boolean;
  /** Its hotkey, while it holds one; null else. */
  hotkey: string | null;
};

/** The Window menu's item that shows the launcher. */
export const SHOW_LAUNCHER = 'Show Launcher';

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

/**
 * The Window menu: Electron's own items, and Show Launcher, so the
 * launcher can be opened from the app's own menu bar, which assistive
 * tech reaches, as well as by its hotkey or the menu bar icon. The hotkey
 * is shown beside it but never taken by the menu: it is the launcher's
 * already, held for every app.
 */
export function windowMenuItems(
  actions: Pick<AppMenuActions, 'showLauncher'>,
  launcher: LauncherLine,
): MenuItemConstructorOptions[] {
  return [
    { role: 'minimize' },
    { role: 'zoom' },
    { type: 'separator' },
    {
      label: SHOW_LAUNCHER,
      enabled: launcher.showable,
      ...(launcher.hotkey !== null && {
        accelerator: launcher.hotkey,
        registerAccelerator: false,
      }),
      click: () => actions.showLauncher(),
    },
    { type: 'separator' },
    { role: 'front' },
  ];
}

/** macOS's menu bar: Electron's own, but for the app menu and the Window
 *  menu above. Set again whenever what it says of the launcher changes. */
export function setAppMenu(
  menu: Pick<typeof Menu, 'buildFromTemplate' | 'setApplicationMenu'>,
  name: string,
  actions: AppMenuActions,
  launcher: LauncherLine,
): void {
  menu.setApplicationMenu(
    menu.buildFromTemplate([
      { label: name, submenu: appMenuItems(actions) },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      // `window` makes it macOS's Window menu, which lists the open
      // windows, as Electron's whole default menu would.
      {
        label: 'Window',
        role: 'window',
        submenu: windowMenuItems(actions, launcher),
      },
    ]),
  );
}
