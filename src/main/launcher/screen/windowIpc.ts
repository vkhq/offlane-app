// SPDX-License-Identifier: GPL-3.0-or-later
// The main window's messages to the launcher's side of main: only the main
// window's page may send them, checked by its URL, and each is answered
// with an IpcResult (see ipc.ts).
import {
  WINDOW_IPC,
  type WindowActions,
} from 'offlane-core/shared/launcher/window';
import { type ChannelIpc, fromOrigin } from '../ipc';

export interface WindowIpcDeps {
  /** Registers the page's messages (Electron's ipcMain, or a fake). */
  ipcMain: ChannelIpc;
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  /** The rows for files given to the window; `given` is untrusted. */
  actionsFor: (given: unknown) => Promise<WindowActions>;
  /** Back to the app the page was opened from; untrusted. */
  handBack: (jobId: unknown) => Promise<void>;
  /** Opens the launcher holding what the page gave it; untrusted. */
  openLauncher: (request: unknown) => Promise<void>;
}

export function registerWindowIpc(deps: WindowIpcDeps): void {
  const { handle } = fromOrigin(deps.appOrigin, deps.ipcMain);
  handle(WINDOW_IPC.actionsFor, (given: unknown) => deps.actionsFor(given));
  handle(WINDOW_IPC.handBack, (jobId: unknown) => deps.handBack(jobId));
  handle(WINDOW_IPC.openLauncher, (request: unknown) =>
    deps.openLauncher(request),
  );
}
