// SPDX-License-Identifier: GPL-3.0-or-later
// A window of its own for one of the main window's routes, which draws
// that route alone (see renderer/index.tsx): the Activity Board's and Disk
// Tidy's. One at a time; opening it again brings the one there is forward.
// Opened from the menu bar or Settings, so it takes the focus from the app
// in front. The page never navigates away from the app, and opens no
// windows.
import { app, BrowserWindow, shell } from 'electron';

export interface PageWindowDeps {
  /** The window's address: the main window's page, on its route. */
  url: string;
  /** What every URL of the main window's page starts with: the window
   *  never goes anywhere else. */
  origin: string;
  /** The main window's preload, which gives the page its messages. */
  preload: string;
  /** The window's title, which the Window menu and Mission Control show. */
  title: string;
  /** The window's size as it first opens. */
  width: number;
  height: number;
  /** Told the page's number as its window closes, so whatever it held of
   *  the core's is let go of. */
  gone?: (page: number) => void;
}

/** The window, made when first opened. */
export function pageWindow(deps: PageWindowDeps) {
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
      width: deps.width,
      height: deps.height,
      minWidth: 640,
      minHeight: 480,
      title: deps.title,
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
    const page = made.webContents.id;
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
      deps.gone?.(page);
    });
    made.loadURL(deps.url).catch((error: unknown) => {
      console.error(`[${deps.title}] The window couldn’t be loaded:`, error);
    });
  };

  return {
    open,
    /** Closes the window, if it is open. */
    close: () => {
      if (window && !window.isDestroyed()) window.close();
    },
    /** Whether the window is open. */
    isOpen: () => window !== null && !window.isDestroyed(),
  };
}
