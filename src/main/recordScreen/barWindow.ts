// SPDX-License-Identifier: GPL-3.0-or-later
// The recording's bar: a small window with the time, Pause or Resume and
// Stop, above every app and on every Space, full-screen ones too. It never
// takes the keys or brings Offlane to the front, so the app being recorded
// keeps them. It can be dragged anywhere, and goes back there for the next
// recording while the app runs. It is never in the recording: macOS is
// told to leave it out of every capture, and the core leaves out all of
// Offlane's windows as well. Its page is the launcher's, drawn as only the
// bar (see renderer/launcher/RecordingBar.tsx), in the pill's size and
// material.
import { BrowserWindow, screen } from 'electron';

import { PILL_HEIGHT, PILL_WIDTH } from 'offlane-core/shared/launcher/pill';
import {
  type BarView,
  barPlace,
  RECORD_SCREEN_IPC,
  type Rect,
  stillOnScreen,
} from '../../shared/recordScreen';
import {
  setWindowAppearance,
  keepInactive,
} from '../launcher/screen/appearance';
import { pageUrl } from '../launcher/screen/window';
import type { BarWindow } from './follow';

declare const LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

export interface BarPlaces {
  /** Where the person last moved it, if they did. */
  moved: () => Rect | null;
  /** They moved it there. */
  movedTo: (place: Rect) => void;
}

/** The bar's window and its page's number, made hidden. */
export function makeBarWindow(
  dark: boolean,
  places: BarPlaces,
): BarWindow & { pageId: number } {
  const size = { width: PILL_WIDTH, height: PILL_HEIGHT };
  const window = new BrowserWindow({
    type: 'panel',
    show: false,
    // Never the key window: the app being recorded keeps the keys. Its
    // buttons still take a click, as a panel's do.
    focusable: false,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hiddenInMissionControl: true,
    hasShadow: true,
    roundedCorners: true,
    vibrancy: 'hud',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    ...size,
    webPreferences: {
      preload: LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  setWindowAppearance(window, dark ? 'dark' : 'light');
  // Left out of every picture and recording of the screen.
  window.setContentProtection(true);
  window.setAlwaysOnTop(true, 'pop-up-menu');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  keepInactive(window);
  const { webContents } = window;
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Dragged by the person: kept for the next recording.
  window.on('moved', () => {
    if (!window.isDestroyed()) places.movedTo(window.getBounds());
  });

  let loaded = false;
  /** What its page was last told, kept until it can be told. */
  let last: BarView | null = null;
  /** Asked to show and not since to hide. */
  let wanted = false;
  const alive = () => !window.isDestroyed();

  /** Where it goes as it appears: where it was moved to while that is
   *  still on a display, else at the top of the one with the pointer. */
  const place = () => {
    const moved = places.moved();
    const areas = screen.getAllDisplays().map(({ workArea }) => workArea);
    if (moved && stillOnScreen(moved, areas)) {
      window.setBounds({ x: moved.x, y: moved.y, ...size });
      return;
    }
    const pointer = screen.getCursorScreenPoint();
    const { workArea } = screen.getDisplayNearestPoint(pointer);
    window.setBounds(barPlace(workArea, size));
  };

  webContents.once('did-finish-load', () => {
    loaded = true;
    if (!alive()) return;
    webContents.send(RECORD_SCREEN_IPC.barView, last);
    // Once its page is there: never an empty window.
    if (wanted) window.showInactive();
  });
  void window.loadURL(`${pageUrl()}#recording-bar`).catch((error: unknown) => {
    console.warn('[recording] The bar couldn’t be loaded:', error);
  });

  return {
    pageId: webContents.id,
    show: (view) => {
      if (!alive()) return;
      last = view;
      if (loaded) webContents.send(RECORD_SCREEN_IPC.barView, view);
      if (wanted) return;
      wanted = true;
      place();
      if (loaded) window.showInactive();
    },
    hide: () => {
      wanted = false;
      if (alive()) window.hide();
    },
  };
}
