// SPDX-License-Identifier: GPL-3.0-or-later
// A window of the main window's page on a route of its own, which draws one
// thing alone (see renderer/index.tsx): the Activity Board, Disk Tidy,
// Record Meeting. One at a time; opening it again brings the one there is
// forward. It never goes anywhere but the app's page, and opens no windows
// of its own.
import { app, BrowserWindow, shell } from 'electron';

import { setWindowAppearance } from './launcher/screen/appearance';
import { recoverPage } from './pageRecovery';

export interface RouteWindowDeps {
  /** Its address: the main window's page, on the window's route. */
  url: string;
  /** What every URL of the main window's page starts with: the window
   *  never goes anywhere else. */
  origin: string;
  /** The main window's preload, which gives the page its messages. */
  preload: string;
  title: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  /** What its messages in the log start with. */
  label: string;
  /** Told the page's number as the window closes, or its page is lost, so
   *  whatever it held of the core's is let go of. */
  gone?: (page: number) => void;
}

/** The window, made when first opened. */
export function routeWindow(deps: RouteWindowDeps) {
  let window: BrowserWindow | null = null;

  const live = () => (window && !window.isDestroyed() ? window : null);

  const open = () => {
    const shown = live();
    if (shown) {
      if (shown.isMinimized()) shown.restore();
      shown.show();
      shown.focus();
      // Opened from the menu bar, Offlane isn't the app in front.
      app.focus({ steal: true });
      return;
    }
    const made = new BrowserWindow({
      width: deps.width,
      height: deps.height,
      minWidth: deps.minWidth,
      minHeight: deps.minHeight,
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
    // Its page is light only for now, so its window is too, whatever
    // macOS's appearance is.
    setWindowAppearance(made, 'light');
    // Kept now: the page's number can't be read once the window is gone.
    const page = made.webContents.id;
    recoverPage(made, { label: deps.label, gone: () => deps.gone?.(page) });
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
      deps.gone?.(page);
    });
    made.loadURL(deps.url).catch((error: unknown) => {
      console.error(`[${deps.label}] The window couldn’t be loaded:`, error);
    });
  };

  return {
    open,
    /** Closes the window, if it is open. */
    close: () => live()?.close(),
    /** Whether the window is open. */
    isOpen: () => live() !== null,
    /** Its page's main frame, while it is open. */
    frame: () => live()?.webContents.mainFrame ?? null,
    /** Tells its page something, while it is open and loaded; a page still
     *  loading asks for what it needs as it starts. */
    send: (channel: string, data: unknown) => {
      const contents = live()?.webContents;
      if (contents && !contents.isLoading()) contents.send(channel, data);
    },
  };
}
