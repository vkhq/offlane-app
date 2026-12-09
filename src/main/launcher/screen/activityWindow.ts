// SPDX-License-Identifier: GPL-3.0-or-later
// The Activity Board's window: one at a time, of the main window's page on
// a route of its own, which draws only the board (see renderer/index.tsx).
// Opened from a gauge's menu or from Settings; opening it again brings the
// one there is forward. It stops the core reading the Mac for it as it
// closes (see ../activityIpc.ts).
import { app, BrowserWindow, shell } from 'electron';

export interface ActivityWindowDeps {
  /** The board's address: the main window's page, on the board's route. */
  url: string;
  /** What every URL of the main window's page starts with: the window
   *  never goes anywhere else. */
  origin: string;
  /** The main window's preload, which gives the board its messages. */
  preload: string;
}

/** The board's window, made when first opened. */
export function activityWindow(deps: ActivityWindowDeps) {
  let window: BrowserWindow | null = null;

  const open = () => {
    if (window && !window.isDestroyed()) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      // Opened from the menu bar, Offlane isn't the app in front.
      app.focus({ steal: true });
      return;
    }
    const made = new BrowserWindow({
      width: 880,
      height: 720,
      minWidth: 640,
      minHeight: 480,
      title: 'Activity Board',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 16 },
      show: false,
      webPreferences: {
        preload: deps.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    window = made;
    // The page never navigates away from the app, and opens no windows.
    made.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(deps.origin)) event.preventDefault();
    });
    made.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    made.once('ready-to-show', () => {
      made.show();
      app.focus({ steal: true });
    });
    made.on('closed', () => {
      if (window === made) window = null;
    });
    made.loadURL(deps.url).catch((error: unknown) => {
      console.error('[activity] The board couldn’t be loaded:', error);
    });
  };

  return {
    open,
    /** Closes the board's window, if it is open. */
    close: () => {
      if (window && !window.isDestroyed()) window.close();
    },
    /** Whether the board's window is open. */
    isOpen: () => window !== null && !window.isDestroyed(),
  };
}
