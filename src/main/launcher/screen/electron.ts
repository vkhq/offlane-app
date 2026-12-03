// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher's screen does with Electron and macOS: open, reveal,
// notify, read pictures, put the main window's page on a route. Its
// service gets these passed in; it never imports this.
import { execFile } from 'node:child_process';

import {
  app,
  type BrowserWindow,
  clipboard,
  ClipboardItem,
  nativeImage,
  Notification,
  safeStorage,
  shell,
} from 'electron';

import { THUMBNAIL_PX } from '../../../shared/launcher/clipboard';
import { APP_OPEN, type OpenRequest } from '../../../shared/launcher/types';
import type { KeySealer } from '../service/db';
import type { NoteWindow } from '../service/notify';

/**
 * Shows something in Finder, with Finder in front. The launcher never makes
 * Offlane the active app, and from there shell.showItemInFolder selects it
 * in a Finder that stays behind; `open -R` brings Finder forward. Every
 * path main holds is absolute, so none can be read as an option.
 */
export function reveal(...targets: string[]): Promise<void> {
  return new Promise((resolve) =>
    execFile(
      '/usr/bin/open',
      ['-R', ...targets],
      { timeout: 5000 },
      (error) => {
        if (error && targets[0]) shell.showItemInFolder(targets[0]);
        resolve();
      },
    ),
  );
}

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

/** Notifications that can still be clicked: one that is collected as garbage
 *  no longer can. */
const shown = new Set<Notification>();

/** Shows a notification; clicked, shows `file` in Finder. */
export function showNotification(
  { title, body, file }: { title: string; body: string; file?: string },
  onRefused: () => void,
): void {
  const notification = new Notification({
    title,
    body,
    ...(file && { actions: [{ type: 'button', text: 'Reveal' }] }),
  });
  shown.add(notification);
  const gone = () => void shown.delete(notification);
  const show = () => {
    gone();
    if (file) void reveal(file);
  };
  notification.on('click', show);
  notification.on('action', show);
  notification.on('close', gone);
  // The person turned them off, or the app isn't signed.
  notification.on('failed', (_event, error) => {
    gone();
    console.warn('[launcher] notification not shown:', error);
    onRefused();
  });
  notification.show();
}

/** A notification for a run that ended, with buttons. */
export function makeNote({
  title,
  body,
  buttons,
}: {
  title: string;
  body: string;
  buttons: readonly string[];
}): NoteWindow {
  return new Notification({
    title,
    body,
    actions: buttons.map((text) => ({ type: 'button' as const, text })),
  }) as NoteWindow;
}

/** Wraps the launcher database's keys with a key macOS keeps in the
 *  Keychain. */
export const keychain: KeySealer = {
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => (await safeStorage.decryptStringAsync(data)).result,
};

/** The picture on the clipboard, as PNG; one too big isn't read. */
export async function readClipboardImage(
  max: number,
): Promise<Buffer | 'too-big' | null> {
  const items = await clipboard.read();
  const item = items.find(({ types }) => types.includes('image/png'));
  if (!item) return null;
  const blob = await item.getType('image/png');
  if (blob.size > max) return 'too-big';
  return Buffer.from(await blob.arrayBuffer());
}

/** Puts a picture on the clipboard. */
export function writeClipboardImage(png: Uint8Array): Promise<void> {
  return clipboard.write([
    new ClipboardItem({
      'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }),
    }),
  ]);
}

/** A picture's size, and its thumbnail, at most 160px a side. */
export async function makeThumbnail(png: Buffer) {
  const image = nativeImage.createFromBuffer(png);
  if (image.isEmpty()) throw new Error('Not a picture');
  const { width, height } = image.getSize();
  const scale = Math.min(1, THUMBNAIL_PX / Math.max(width, height));
  const thumbnail = image
    .resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      quality: 'best',
    })
    .toPNG();
  return { width, height, thumbnail };
}

/** A file's Quick Look thumbnail, `px` high, as a data URL. */
export async function thumbnailOf(file: string, px: number): Promise<string> {
  return (
    await nativeImage.createThumbnailFromPath(file, { width: px, height: px })
  )
    .resize({ height: px, quality: 'best' })
    .toDataURL();
}

/** An app's icon as Quick Look draws it, which macOS makes 256px whatever
 *  is asked, so it is made `px` a side. */
export async function appIconOf(appPath: string, px: number): Promise<Buffer> {
  return (
    await nativeImage.createThumbnailFromPath(appPath, {
      width: px,
      height: px,
    })
  )
    .resize({ width: px, height: px, quality: 'best' })
    .toPNG();
}

/** Width over height of a picture given as a data URL, or null. */
export function aspectOf(picture: string): number | null {
  const { width, height } = nativeImage.createFromDataURL(picture).getSize();
  return height > 0 ? width / height : null;
}

/** The app that opens a link, by its scheme. */
export async function appForLink(url: string) {
  const info = await app.getApplicationInfoForProtocol(url);
  return {
    name: info.name.replace(/\.app$/, ''),
    path: info.path,
    icon: () => info.icon.resize({ width: 36, height: 36 }).toDataURL(),
  };
}

/**
 * Opens a page in the main window: the panel goes, the main window comes
 * back if it was closed, and its page is told which route to open (a tool
 * in a new tab, History, Settings' modal). Offlane comes to the front,
 * except for a background tab, which opens behind whatever you were doing.
 */
export async function openPage(
  request: OpenRequest,
  {
    hidePanel,
    getMainWindow,
    createMainWindow,
  }: {
    hidePanel: () => Promise<void>;
    getMainWindow: () => BrowserWindow | null;
    /** Opens the main window (after it was closed); it is then the one
     *  getMainWindow answers. */
    createMainWindow: () => void;
  },
): Promise<void> {
  // The panel goes first. Bringing the main window forward at the same
  // time would hold up the panel's page as it clears itself.
  await hidePanel();
  let window = getMainWindow();
  if (!window) {
    createMainWindow();
    window = getMainWindow();
  }
  if (!window) return;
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
