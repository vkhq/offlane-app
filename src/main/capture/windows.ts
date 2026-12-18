// SPDX-License-Identifier: GPL-3.0-or-later
// The capture cards' windows, made as the launcher's own small windows are
// (see launcher/screen/edgeTrayWindow.ts): borderless panels, above other
// windows and on every Space, over apps in full screen too, that show
// without bringing Offlane forward or taking the keys from the app in use.
// Their page is the launcher's, drawn as only the cards or a pinned
// picture or a scrolling capture's preview (see renderer/launcher/views/).
// What they show and where is decided in cards.ts and scrollPreview.ts;
// this only makes them.
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  Menu,
  type MenuItemConstructorOptions,
  nativeImage,
} from 'electron';

import type { Capture } from 'offlane-core/shared/capture/types';
import {
  type Box,
  CAPTURE_SCREEN_IPC,
  type CardsView,
  MIN_PIN,
  type PagePoint,
  type PinView,
  type PreviewView,
} from '../../shared/capture/cardScreen';
import {
  setWindowAppearance,
  keepInactive,
} from '../launcher/screen/appearance';
import { pageUrl } from '../launcher/screen/window';
import type { CardMenuItem, CardsWindow, PinWindow } from './cards';
import type { Square } from './keptList';
import type { PreviewWindow } from './scrollPreview';

declare const LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

/** What every one of these windows is. */
export const PANEL: BrowserWindowConstructorOptions = {
  // A panel shows over another app, and can take the keys when clicked,
  // without bringing Offlane to the front, as the launcher's own does.
  type: 'panel',
  show: false,
  frame: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  hiddenInMissionControl: true,
  backgroundColor: '#00000000',
  width: 1,
  height: 1,
  webPreferences: {
    preload: LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    spellcheck: false,
  },
};

/** Keeps a window above others, on every Space and over full screen. */
export function onTop(
  window: BrowserWindow,
  level: 'floating' | 'pop-up-menu',
) {
  window.setAlwaysOnTop(true, level);
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  keepInactive(window);
  const { webContents } = window;
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

/** A native menu, from the items the cards worked out. */
const menuOf = (items: CardMenuItem[]): MenuItemConstructorOptions[] =>
  items.map((item) =>
    item.submenu
      ? { label: item.label, submenu: menuOf(item.submenu) }
      : { label: item.label, enabled: item.enabled ?? true, click: item.pick },
  );

/** Drag and menu, as both the cards' and a pin's window do them. */
function dragAndMenu(window: BrowserWindow) {
  const alive = () => !window.isDestroyed();
  return {
    dragOut: (file: string) => {
      // As Finder shows it.
      app
        .getFileIcon(file, { size: 'normal' })
        .then((icon) => {
          if (alive()) window.webContents.startDrag({ file, icon });
        })
        .catch((error: unknown) => {
          console.warn('[capture] A capture couldn’t be dragged:', error);
        });
    },
    menu: (items: CardMenuItem[], closed: () => void, at?: PagePoint) => {
      if (!alive()) return closed();
      // Pressed by VoiceOver or a key rather than clicked: the window takes
      // the keys, as a click on it gives them, so they move through the
      // menu; and the menu shows at the button, its first item chosen,
      // rather than wherever the pointer was left.
      if (at) window.focus();
      Menu.buildFromTemplate(menuOf(items)).popup({
        window,
        callback: closed,
        ...(at && { x: at.x, y: at.y, positioningItem: 0 }),
      });
    },
    destroy: () => {
      if (alive()) window.destroy();
    },
  };
}

/**
 * Sends a page what it shows, once it has loaded; until then, the last
 * thing it was to show is kept. Answers how to send, and whether it has
 * loaded.
 */
export function sender<T>(
  window: BrowserWindow,
  channel: string,
  loaded: () => void,
) {
  let ready = false;
  let last: T | null = null;
  window.webContents.once('did-finish-load', () => {
    ready = true;
    if (window.isDestroyed()) return;
    window.webContents.send(channel, last);
    loaded();
  });
  return {
    send: (view: T | null) => {
      last = view;
      if (ready && !window.isDestroyed()) {
        window.webContents.send(channel, view);
      }
    },
    ready: () => ready,
  };
}

export const loadFailed = (what: string) => (error: unknown) => {
  console.warn(`[capture] ${what} couldn’t be loaded:`, error);
};

/**
 * The cards' window, hidden: clear, its cards drawing their own shadows.
 * It shows without the keys, and takes them only when the person clicks a
 * card; `keys` is told as it takes them and loses them.
 */
export function makeCardsWindow(
  dark: boolean,
  keys: (on: boolean) => void,
): CardsWindow {
  const window = new BrowserWindow({
    ...PANEL,
    resizable: false,
    movable: false,
    hasShadow: false,
    transparent: true,
  });
  setWindowAppearance(window, dark ? 'dark' : 'light');
  onTop(window, 'pop-up-menu');
  let wanted = false;
  const page = sender<CardsView>(window, CAPTURE_SCREEN_IPC.cards, () => {
    if (wanted && !window.isDestroyed()) window.showInactive();
  });
  window.on('focus', () => keys(true));
  window.on('blur', () => keys(false));
  void window
    .loadURL(`${pageUrl()}#capture-cards`)
    .catch(loadFailed('The capture cards'));
  const alive = () => !window.isDestroyed();
  return {
    pageId: window.webContents.id,
    ...dragAndMenu(window),
    setBounds: (bounds: Box) => {
      if (alive()) window.setBounds(bounds);
    },
    send: page.send,
    show: () => {
      wanted = true;
      if (page.ready() && alive()) window.showInactive();
    },
    hide: () => {
      wanted = false;
      if (alive()) window.hide();
    },
    setClickThrough: (on) => {
      // Still told where the pointer is, so a card can say it is under it.
      if (alive()) window.setIgnoreMouseEvents(on, { forward: true });
    },
    focus: () => {
      // A panel takes the keys without Offlane coming to the front.
      if (alive() && window.isVisible()) window.focus();
    },
  };
}

/**
 * A pinned picture's window, shown at `bounds` without the keys: above
 * other windows, moved by dragging it, and resized keeping the picture's
 * shape. `closed` is told if it goes other than by `destroy`.
 */
export function makePinWindow(
  dark: boolean,
  capture: Capture,
  bounds: Box,
  closed: () => void,
): PinWindow {
  const window = new BrowserWindow({
    ...PANEL,
    ...bounds,
    resizable: true,
    movable: true,
    hasShadow: true,
    roundedCorners: true,
    minWidth: MIN_PIN,
    minHeight: MIN_PIN,
  });
  setWindowAppearance(window, dark ? 'dark' : 'light');
  onTop(window, 'floating');
  window.setAspectRatio(capture.width / capture.height);
  let destroying = false;
  window.on('closed', () => {
    if (!destroying) closed();
  });
  const page = sender<PinView>(window, CAPTURE_SCREEN_IPC.pin, () => {
    if (!window.isDestroyed()) window.showInactive();
  });
  void window
    .loadURL(`${pageUrl()}#capture-pin`)
    .catch(loadFailed('A pinned picture'));
  const both = dragAndMenu(window);
  return {
    pageId: window.webContents.id,
    ...both,
    send: page.send,
    destroy: () => {
      destroying = true;
      both.destroy();
    },
  };
}

/**
 * A scrolling capture's preview, hidden: on the launcher's material, never
 * taking the keys or a click, and kept out of what the screen's pictures
 * hold as well as the core's own leaving out of Offlane's windows.
 */
export function makePreviewWindow(dark: boolean): PreviewWindow {
  const window = new BrowserWindow({
    ...PANEL,
    focusable: false,
    resizable: false,
    movable: false,
    hasShadow: true,
    roundedCorners: true,
    vibrancy: 'hud',
    visualEffectState: 'active',
  });
  setWindowAppearance(window, dark ? 'dark' : 'light');
  onTop(window, 'pop-up-menu');
  window.setIgnoreMouseEvents(true);
  window.setContentProtection(true);
  let wanted = false;
  const page = sender<PreviewView>(window, CAPTURE_SCREEN_IPC.preview, () => {
    if (wanted && !window.isDestroyed()) window.showInactive();
  });
  void window
    .loadURL(`${pageUrl()}#capture-preview`)
    .catch(loadFailed('The scrolling preview'));
  const alive = () => !window.isDestroyed();
  return {
    setBounds: (bounds) => {
      if (alive()) window.setBounds(bounds);
    },
    send: page.send,
    show: () => {
      wanted = true;
      if (page.ready() && alive()) window.showInactive();
    },
    hide: () => {
      wanted = false;
      if (alive()) window.hide();
    },
    destroy: () => {
      wanted = false;
      if (alive()) window.destroy();
    },
  };
}

/** A small copy of a picture, at most `width` by `height` pixels, as a
 *  PNG data URL; null where it can't be read. */
export async function pictureOf(
  file: string,
  width: number,
  height: number,
): Promise<string | null> {
  const image = await nativeImage.createThumbnailFromPath(file, {
    width,
    height,
  });
  return image.isEmpty() ? null : image.toDataURL();
}

/** A small square copy of a picture, made and cut as `square` says, as a
 *  PNG data URL; null where it can't be read. */
export async function squarePictureOf(
  file: string,
  square: Square,
): Promise<string | null> {
  const image = await nativeImage.createThumbnailFromPath(file, square.made);
  if (image.isEmpty()) return null;
  const cut = image.crop(square.cut);
  return cut.isEmpty() ? null : cut.toDataURL();
}
