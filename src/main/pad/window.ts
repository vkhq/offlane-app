// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's window: small, kept above other windows while it shows, brought
// forward by its own hotkey or a page's row in the launcher, and put away
// rather than closed, so the page in it is there the next time. It comes
// back where it was last, unless that place is no longer on a screen.
import { app, BrowserWindow, screen, shell } from 'electron';

import {
  hotkeyDoes,
  openableLink,
  PAD_IPC,
  PAD_MIN_SIZE,
  type PadOpen,
  placePad,
} from '../../shared/pad/window';
import { setWindowAppearance } from '../launcher/screen/appearance';
import { recoverPage } from '../pageRecovery';
import { logWindowLife } from '../windowLog';
import { readPlaceFile, writePlaceFile } from './placeFile';

declare const PAD_WINDOW_WEBPACK_ENTRY: string;
declare const PAD_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

const isBuilt = () => PAD_WINDOW_WEBPACK_ENTRY.startsWith('file:');

/** The page's address: the dev server's, or app:// when built, always the
 *  page's file (app:// answers any other path with the main window's). */
const pageUrl = () =>
  isBuilt() ? 'app://bundle/pad_window/index.html' : PAD_WINDOW_WEBPACK_ENTRY;

/** What every URL of Pad's page starts with, for IPC sender checks. */
export const padOrigin = () =>
  isBuilt()
    ? 'app://bundle/pad_window'
    : PAD_WINDOW_WEBPACK_ENTRY.replace(/\/index\.html$/, '');

/** How long the window keeps still before where it is is written down. */
const PLACE_WRITE_MS = 400;

export interface PadWindow {
  /** Shows the window, at this page, or at the one it last showed. */
  open(id: string | null): void;
  /** The hotkey: puts the window away if it is in front, or brings it. */
  toggle(): void;
  /** Puts the window away, if it shows. */
  hide(): void;
  /** Whether the window is the one in front. */
  focused(): boolean;
}

export function createPadWindow(deps: {
  /** The file where the window's place is kept. */
  placeFile: string;
  isQuitting: () => boolean;
  /** Whether another of the app's windows shows: putting Pad away then
   *  leaves Offlane in front, and otherwise gives the front back. */
  otherWindowShown: () => boolean;
}): PadWindow {
  let window: BrowserWindow | null = null;
  let placeTimer: ReturnType<typeof setTimeout> | null = null;

  const keepPlace = (from: BrowserWindow) => {
    if (placeTimer) clearTimeout(placeTimer);
    placeTimer = setTimeout(() => {
      placeTimer = null;
      if (from.isDestroyed()) return;
      try {
        writePlaceFile(deps.placeFile, from.getBounds());
      } catch (error) {
        console.error('[pad] where the window is couldn’t be kept:', error);
      }
    }, PLACE_WRITE_MS);
  };

  const make = (): BrowserWindow => {
    const pointer = screen.getCursorScreenPoint();
    const place = placePad(
      readPlaceFile(deps.placeFile),
      screen.getAllDisplays().map(({ workArea }) => workArea),
      screen.getDisplayNearestPoint(pointer).workArea,
    );
    const made = new BrowserWindow({
      ...place,
      minWidth: PAD_MIN_SIZE.width,
      minHeight: PAD_MIN_SIZE.height,
      show: false,
      title: 'Pad',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
      fullscreenable: false,
      minimizable: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: PAD_WINDOW_PRELOAD_WEBPACK_ENTRY,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
      },
    });
    logWindowLife(made, 'pad');
    // Pad's page is light only for now, so its window is too, whatever
    // macOS's appearance is.
    setWindowAppearance(made, 'light');
    recoverPage(made, { label: 'pad' });
    // Above other apps' windows, as a floating palette is, while it shows.
    made.setAlwaysOnTop(true, 'floating');
    // Closing only puts it away, until the app quits.
    made.on('close', (event) => {
      if (deps.isQuitting()) return;
      event.preventDefault();
      putAway(made);
    });
    made.on('moved', () => keepPlace(made));
    made.on('resized', () => keepPlace(made));
    made.on('closed', () => {
      if (window === made) window = null;
    });
    // The page never goes elsewhere; its links open in the browser.
    made.webContents.on('will-navigate', (event) => event.preventDefault());
    made.webContents.setWindowOpenHandler(({ url }) => {
      if (openableLink(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    void made.loadURL(pageUrl()).catch((error: unknown) => {
      console.error('[pad] the page couldn’t be loaded:', error);
    });
    return made;
  };

  const putAway = (from: BrowserWindow) => {
    if (!from.isVisible()) return;
    from.hide();
    // Nothing else of Offlane's shows: the app that was in front before
    // comes back to the front.
    if (!deps.otherWindowShown()) app.hide();
  };

  const tell = (target: BrowserWindow, open: PadOpen) => {
    const { webContents } = target;
    const send = () => webContents.send(PAD_IPC.open, open);
    // Kept by its preload until the page is listening.
    if (webContents.isLoading()) webContents.once('did-finish-load', send);
    else send();
  };

  const open = (id: string | null) => {
    if (deps.isQuitting()) return;
    if (!window || window.isDestroyed()) window = make();
    const shown = window;
    tell(shown, { id });
    shown.show();
    shown.focus();
    // Offlane may not be the active app: the launcher's panel never makes
    // it so, and Pad's hotkey is pressed over any app.
    app.focus({ steal: true });
  };

  return {
    open,
    toggle() {
      const visible = !!window && !window.isDestroyed() && window.isVisible();
      const focused = visible && window!.isFocused();
      if (hotkeyDoes({ visible, focused }) === 'hide') putAway(window!);
      else open(null);
    },
    hide() {
      if (window && !window.isDestroyed()) putAway(window);
    },
    focused: () => !!window && !window.isDestroyed() && window.isFocused(),
  };
}
