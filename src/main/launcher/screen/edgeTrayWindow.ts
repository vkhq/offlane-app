// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray's window: a small borderless one on macOS's HUD
// material, as the overlays' notes and lists are, above everything and on
// every Space. It takes files dropped on it without bringing Offlane
// forward, and leaves the keys with the app in front.
// Its page is the launcher's, drawn as only the tray (see
// renderer/launcher/views/EdgeTrayView.tsx). When it opens and what it
// holds are decided in edgeTray.ts; this only makes the window.
import {
  app,
  BrowserWindow,
  Menu,
  type MenuItemConstructorOptions,
  ShareMenu,
} from 'electron';

import {
  EDGE_TRAY_IPC,
  type EdgeTrayChoice,
  type EdgeTrayView,
} from '../../../shared/launcher/edgeTray';
import { recoverPage } from '../../pageRecovery';
import { keepInactive } from './appearance';
import type { Dress } from './glass';
import type { EdgeTrayWindow } from './edgeTray';
import { pageUrl } from './window';

declare const LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

/** The menu of a row, from the choices the tray worked out. */
const menuOf = (
  choices: EdgeTrayChoice[],
  picked: (id: string) => void,
): MenuItemConstructorOptions[] =>
  choices.map((choice) =>
    choice.submenu
      ? {
          label: choice.label,
          submenu: menuOf(choice.submenu, picked),
        }
      : {
          label: choice.label,
          click: () => picked(choice.id),
        },
  );

/**
 * Makes the tray's window, hidden. It shows only once its page has loaded
 * and been told what to draw: never an empty window.
 */
export function makeEdgeTrayWindow(dress: Dress): EdgeTrayWindow {
  const window = new BrowserWindow({
    // A panel takes a drop without bringing Offlane to the front, as the
    // launcher's own does.
    type: 'panel',
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    // Not hidden in Mission Control, which macOS opens for a file dragged
    // against the top of the screen, as far as Electron can ask for that:
    // macOS may still hide a window kept above the others, as this is.
    hiddenInMissionControl: false,
    hasShadow: true,
    roundedCorners: true,
    vibrancy: 'hud',
    visualEffectState: 'active',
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
  dress(window);
  window.setAlwaysOnTop(true, 'pop-up-menu');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  keepInactive(window);
  const { webContents } = window;
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  let loaded = false;
  /** What its page was last told, kept until it can be told. */
  let last: EdgeTrayView | null = null;
  /** Asked to show, and not since to hide. */
  let wanted = false;
  const alive = () => !window.isDestroyed();
  // Loaded again, it is told what to draw, and shown if it still should be.
  recoverPage(window, {
    label: 'edge tray',
    gone: () => {
      loaded = false;
      window.hide();
    },
  });
  webContents.on('did-finish-load', () => {
    loaded = true;
    if (!alive()) return;
    webContents.send(EDGE_TRAY_IPC.view, last);
    // What it was to show may have gone while it loaded.
    if (wanted) window.showInactive();
  });
  void window.loadURL(`${pageUrl()}#edge-tray`).catch((error: unknown) => {
    console.warn('[launcher] The tray couldn’t be loaded:', error);
  });

  return {
    pageId: webContents.id,
    setBounds: (bounds) => {
      if (alive()) window.setBounds(bounds);
    },
    send: (view) => {
      last = view;
      if (loaded && alive()) webContents.send(EDGE_TRAY_IPC.view, view);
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
    dragOut: (paths, still) => {
      const [file] = paths;
      if (!file) return;
      // As Finder shows it.
      app
        .getFileIcon(file, { size: 'normal' })
        .then((icon) => {
          if (!alive() || !still()) return;
          webContents.startDrag({ file, files: paths, icon });
        })
        .catch((error: unknown) => {
          console.warn('[launcher] A held file couldn’t be dragged:', error);
        });
    },
    menu: (choices, picked, closed) => {
      if (!alive()) return closed();
      Menu.buildFromTemplate(menuOf(choices, picked)).popup({
        window,
        callback: closed,
      });
    },
    share: (paths, closed) => {
      if (!alive()) return closed();
      new ShareMenu({ filePaths: paths }).popup({ window, callback: closed });
    },
  };
}
