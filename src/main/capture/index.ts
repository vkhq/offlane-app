// SPDX-License-Identifier: GPL-3.0-or-later
// Captures on screen, joined to the core: the cards in a corner after each
// capture and the pictures pinned over other windows (cards.ts), a
// scrolling capture's preview as it grows (scrollPreview.ts), and the
// capture choices in Settings › Launcher. What the core tells of captures
// comes on the app's own connection; what the cards' pages send comes on
// the launcher page's channels, checked against the windows that sent it.
import { app, screen } from 'electron';

import type { Effect } from 'offlane-core/shared/launcher/effects';
import {
  CAPTURE_OPTIONS_IPC,
  CAPTURE_SCREEN_IPC,
  captureOptionsPatchOf,
} from '../../shared/capture/cardScreen';
import type { ipcAdapter } from '../ipc/adapter';
import { type ChannelIpc, fromOrigin } from '../launcher/ipc';
import type { Dress } from '../launcher/screen/glass';
import { launcherOrigin } from '../launcher/screen/window';
import { CaptureCards } from './cards';
import { recipesForCapture } from './recipes';
import { ScrollPreview } from './scrollPreview';
import {
  makeCardsWindow,
  makePinWindow,
  makePreviewWindow,
  pictureOf,
} from './windows';

export interface CaptureScreenDeps {
  /** The app's guarded ipcMain, whose table names each page's channels. */
  ipcMain: ChannelIpc;
  /** Calls one of the core's methods as the app. */
  call: (method: string, params?: unknown) => Promise<unknown>;
  /** Follows the core's capture topics, as it tells them. */
  onCapture: (listener: (topic: string, data: unknown) => void) => void;
  /** Told each time the core is reached again. */
  onBack: (listener: () => void) => void;
  /** Told each recipe run as it moves on, for the cards sent to one. */
  onRecipeRun: (listener: (view: unknown) => void) => void;
  /** Carries out what the core answered, as the launcher does. */
  carryOut: (effects: Effect[]) => Promise<boolean>;
  /** Gives each window the launcher's glass, as the panel has. */
  dress: Dress;
  /** Told whether capture cards are on screen, as that changes. */
  cardsShown?: (on: boolean) => void;
}

/** The capture cards, running: how to stop them, whether any are on
 *  screen, and Go to Capture Cards, which answers whether there were any
 *  to go to. */
export interface CaptureScreen {
  stop: () => void;
  cardsShown: () => boolean;
  goToCards: () => boolean;
  /** The launcher's panel opened, or closed: the cards stay while open. */
  panelOpen: (open: boolean) => void;
}

const log = (line: string) => console.warn(`[capture] ${line}`);

/** Starts drawing the capture cards. */
export function startCaptureScreen(deps: CaptureScreenDeps): CaptureScreen {
  const workArea = () =>
    screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const cards = new CaptureCards({
    call: deps.call,
    makeCards: (keys) => makeCardsWindow(deps.dress, keys),
    makePin: (capture, bounds, closed) =>
      makePinWindow(deps.dress, capture, bounds, closed),
    workArea,
    picture: (file, width, height) =>
      pictureOf(file, width, height).catch(() => null),
    carryOut: deps.carryOut,
    recipesFor: (name) => recipesForCapture(deps.call, name),
    downloadFolder: async () => {
      const settings = await deps.call('settings.get');
      const folder =
        typeof settings === 'object' && settings !== null
          ? (settings as { downloadDir?: unknown }).downloadDir
          : null;
      if (typeof folder !== 'string') throw new Error('No Download Folder');
      return folder;
    },
    log,
    onShown: (on) => deps.cardsShown?.(on),
  });
  const preview = new ScrollPreview({
    call: deps.call,
    makeWindow: () => makePreviewWindow(deps.dress),
    workArea,
    log,
  });
  deps.onCapture((topic, data) => {
    cards.heard(topic, data);
    preview.heard(topic, data);
  });
  deps.onRecipeRun((view) => cards.heardRun(view));
  deps.onBack(() => void cards.refresh());
  void cards.refresh();

  const { onFrom } = fromOrigin(launcherOrigin(), deps.ipcMain);
  onFrom(CAPTURE_SCREEN_IPC.act, (page, act) => {
    cards.fromPage(page.id, act);
  });
  // Quitting the app leaves the pins to the core, which keeps them for the
  // app's next start: their windows go without unpinning them.
  const stop = () => {
    cards.stop();
    preview.stop();
  };
  app.once('before-quit', stop);
  return {
    stop,
    cardsShown: () => cards.cardsShown(),
    goToCards: () => cards.reach(),
    panelOpen: (open) => cards.panelOpen(open),
  };
}

/** Settings › Launcher › Captures: the choices, and a change to them,
 *  checked here and again by the core. */
export function registerCaptureOptionsIpc(
  ipcHandle: ReturnType<typeof ipcAdapter>,
): void {
  ipcHandle(CAPTURE_OPTIONS_IPC.get, 'capture.options');
  ipcHandle(CAPTURE_OPTIONS_IPC.set, 'capture.setOptions', (patch) => {
    const checked = captureOptionsPatchOf(patch);
    if (!checked) throw new Error('Invalid request');
    return checked;
  });
}
