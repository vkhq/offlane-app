// SPDX-License-Identifier: GPL-3.0-or-later
// Recording the screen, joined up: the follower (follow.ts), the bar's
// window (barWindow.ts) and the pages' messages (ipc.ts), fed by the core's
// recording topic on the app's own connection.
import type { IpcMain, WebContents } from 'electron';

import type { Effect } from 'offlane-core/shared/launcher/effects';
import type { RecordingView } from '../../shared/recordScreen';
import { RECORD_SCREEN_IPC } from '../../shared/recordScreen';
import { screenHandlers } from '../ipc/adapter';
import { fromOrigin } from '../launcher/ipc';
import type { Dress } from '../launcher/screen/glass';
import { makeBarWindow } from './barWindow';
import { RecordingFollower } from './follow';
import { registerRecordScreenIpc } from './ipc';

export interface RecordScreenDeps {
  /** The app's guarded ipcMain (see pageGuard in ipc/adapter.ts). */
  ipcMain: Pick<IpcMain, 'handle' | 'on'>;
  appOrigin: string;
  launcherOrigin: string;
  mainPage: () => WebContents | null;
  /** Calls one of the core's methods as the app. */
  asApp: (method: string, params?: unknown) => Promise<unknown>;
  /** Carries out what the core handed back, in the launcher in use. */
  carryOut: (effects: Effect[]) => Promise<void>;
  /** Gives the bar the launcher's glass, as the panel has. */
  dress: Dress;
  /** Told what the core says on its recording topic. */
  onRecording: (listener: (data: unknown) => void) => void;
  /** Told each time the app's connection to the core is made again. */
  onBack: (listener: () => void) => void;
  /** Told each time the core goes away. */
  onAway: (listener: () => void) => void;
  macos: string;
  /** The tests' hidden mode, with no window on screen: the bar never
   *  shows. */
  hidden: boolean;
}

export function startRecordScreen(deps: RecordScreenDeps): {
  /** Asks the core how a recording stands, once it can be asked. */
  refresh: () => void;
  close: () => void;
} {
  let barPage: number | null = null;
  const follower: RecordingFollower = new RecordingFollower({
    call: deps.asApp,
    carryOut: deps.carryOut,
    makeBar: () => {
      if (deps.hidden) return { show: () => {}, hide: () => {} };
      const bar = makeBarWindow(deps.dress, {
        moved: () => follower.barMoved(),
        movedTo: (place) => follower.movedTo(place),
      });
      barPage = bar.pageId;
      return bar;
    },
    tellPage: (view: RecordingView) => {
      const page = deps.mainPage();
      if (page && !page.isDestroyed()) {
        page.send(RECORD_SCREEN_IPC.changed, view);
      }
    },
    macos: deps.macos,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) =>
      clearTimeout(handle as ReturnType<typeof setTimeout>),
  });

  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  registerRecordScreenIpc({
    handleFrom,
    onFromLauncher: fromOrigin(deps.launcherOrigin, deps.ipcMain).onFrom,
    mainPage: () => deps.mainPage()?.id ?? null,
    barPage: () => barPage,
    follower,
    log: (line, error) => console.warn(`[recording] ${line}`, error),
  });

  deps.onRecording((data) => follower.told(data));
  const refresh = () =>
    void follower.refresh().catch((error: unknown) => {
      console.warn('[recording] How a recording stands wasn’t read:', error);
    });
  deps.onBack(refresh);
  // Away, the core can't be asked to pause or stop: the bar goes, rather
  // than count on, until the core is back and says how it stands.
  deps.onAway(() => follower.away());
  return { refresh, close: () => follower.close() };
}
