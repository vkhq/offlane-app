// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher's screen does with Electron and macOS: open in an app,
// put a picture on the clipboard, put the main window's page on a route.
// Its service never imports this; what the service itself needs of
// Electron (notifications, pictures, the Keychain) the core takes from its
// own electronForCore.
import { execFile } from 'node:child_process';

import {
  app,
  type BrowserWindow,
  clipboard,
  ClipboardItem,
  ShareMenu,
} from 'electron';

import type { LauncherSound } from 'offlane-core/shared/launcher/effects';
import { APP_OPEN } from 'offlane-core/shared/launcher/types';
import type { PageRequest } from '../../../shared/usage';

/** Opens a link or a file in one app; no shell, so nothing in it is run. */
export function openInApp(appPath: string, target: string): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile(
      '/usr/bin/open',
      ['-a', appPath, target],
      { timeout: 10_000 },
      (error) => (error ? reject(error) : resolve()),
    ),
  );
}

/** The system's own sound for each of the screen's: soft, short, and the
 *  same on every Mac. */
const SOUNDS: Readonly<Record<LauncherSound, string>> = {
  'listen-start': '/System/Library/Sounds/Tink.aiff',
  'listen-stop': '/System/Library/Sounds/Pop.aiff',
};

/** Plays one of the screen's sounds, without waiting for it to end; one
 *  that can't be played is left unheard, as a sound is never needed. */
export function playSound(sound: LauncherSound): void {
  execFile('/usr/bin/afplay', [SOUNDS[sound]], { timeout: 5_000 }, (error) => {
    if (error) console.warn('[launcher] A sound couldn’t be played:', error);
  });
}

/**
 * Offers files to be sent by AirDrop, in the system's share menu at the
 * pointer, AirDrop among it, over `window` if there is one. It settles once
 * the menu has closed, whatever was picked.
 */
export function offerAirDrop(
  files: string[],
  window: BrowserWindow | null,
): Promise<void> {
  return new Promise((resolve) =>
    new ShareMenu({ filePaths: files }).popup({
      ...(window && { window }),
      callback: () => resolve(),
    }),
  );
}

/** Puts a picture on the clipboard. */
export function writeClipboardImage(png: Uint8Array): Promise<void> {
  return clipboard.write([
    new ClipboardItem({
      'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }),
    }),
  ]);
}

/**
 * Opens a page in the main window: the panel goes, the main window comes
 * back if it was closed, and its page is told which route to open (a tool
 * in a new tab, History, Settings' modal). Offlane comes to the front,
 * except for a background tab, which opens behind whatever you were doing.
 */
export async function openPage(
  request: PageRequest,
  {
    hidePanel,
    getMainWindow,
    createMainWindow,
    shown,
  }: {
    hidePanel: () => Promise<void>;
    getMainWindow: () => BrowserWindow | null;
    /** Opens the main window (after it was closed); it is then the one
     *  getMainWindow answers. */
    createMainWindow: () => void;
    /** Told when the main window was opened, or brought forward from
     *  behind; not when it was in front already. */
    shown?: () => void;
  },
): Promise<void> {
  // The panel goes first. Bringing the main window forward at the same
  // time would hold up the panel's page as it clears itself.
  await hidePanel();
  let window = getMainWindow();
  // Whether the person will see the window come: it is opened, or brought
  // forward when something else had their attention.
  const comes = !window || (!request.background && !window.isFocused());
  if (!window) {
    createMainWindow();
    window = getMainWindow();
  }
  if (!window) return;
  if (comes) shown?.();
  if (!request.background) {
    // A window just made brings the Dock icon back, and until macOS has done
    // so the app can't come to the front.
    await app.dock?.show();
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    // The panel never made Offlane the active app, so focusing a window
    // alone would leave the app that was in front still there.
    app.focus({ steal: true });
  }
  const { webContents } = window;
  const send = () => webContents.send(APP_OPEN, request);
  // A window just created (or reloading) can't take it until it has loaded;
  // its preload then keeps it until the page is listening.
  if (webContents.isLoading()) webContents.once('did-finish-load', send);
  else send();
}
