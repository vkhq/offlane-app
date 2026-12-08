// SPDX-License-Identifier: GPL-3.0-or-later
// An overlay's window: a small borderless one that never takes the keys,
// above everything, on every Space. Its page is the launcher's, drawn as
// only the overlay (see renderer/launcher/views/OverlayView.tsx). Which
// overlays show and where is decided in overlay.ts; this only makes the
// window.
import { BrowserWindow } from 'electron';

import {
  OVERLAY_IPC,
  type OverlayView,
} from '../../../shared/launcher/overlay';
import { setDarkAppearance } from './appearance';
import type { OverlayWindow } from './overlay';
import { pageUrl } from './window';

declare const LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

/**
 * Makes an overlay's window, hidden. With `material` it is drawn on macOS's
 * HUD material, as the pill is; without, it is clear, for an outline. It
 * shows only once its page has loaded and been told what to draw: never an
 * empty window.
 */
export function makeOverlayWindow(
  material: boolean,
  dark: boolean,
): OverlayWindow {
  const window = new BrowserWindow({
    type: 'panel',
    show: false,
    // Never the key window: the app in front keeps the keys.
    focusable: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hiddenInMissionControl: true,
    hasShadow: material,
    roundedCorners: material,
    transparent: !material,
    ...(material && {
      vibrancy: 'hud' as const,
      visualEffectState: 'active' as const,
    }),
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
  });
  if (material && dark) setDarkAppearance(window);
  window.setAlwaysOnTop(true, 'pop-up-menu');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  const { webContents } = window;
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  let loaded = false;
  /** What its page was last told, kept until it can be told. */
  let last: OverlayView | null = null;
  /** Asked to show, and not since to hide. */
  let wanted = false;
  const alive = () => !window.isDestroyed();
  webContents.once('did-finish-load', () => {
    loaded = true;
    if (!alive()) return;
    webContents.send(OVERLAY_IPC.view, last);
    // What it was to show may have gone while it loaded.
    if (wanted) window.showInactive();
  });
  void window
    .loadURL(`${pageUrl()}#${material ? 'overlay' : 'overlay-clear'}`)
    .catch((error: unknown) => {
      console.warn('[launcher] An overlay couldn’t be loaded:', error);
    });

  return {
    pageId: webContents.id,
    setBounds: (bounds) => {
      if (alive()) window.setBounds(bounds);
    },
    setClickThrough: (on) => {
      if (alive()) window.setIgnoreMouseEvents(on);
    },
    send: (view) => {
      last = view;
      if (loaded && alive()) webContents.send(OVERLAY_IPC.view, view);
    },
    show: () => {
      wanted = true;
      if (loaded && alive()) window.showInactive();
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
