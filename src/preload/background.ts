// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Background, exposed to the main window's page as
// `window.background`: what Offlane's background part is doing, Stop and
// Restart, and Start at Login. The page is told words and numbers only.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import { BACKGROUND_IPC, type BackgroundApi } from '../shared/background';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const background: BackgroundApi = {
  status: () => call(BACKGROUND_IPC.status),
  stop: (force) => call(BACKGROUND_IPC.stop, force === true),
  restart: (force) => call(BACKGROUND_IPC.restart, force === true),
  startAtLogin: () => call(BACKGROUND_IPC.startAtLogin),
  setStartAtLogin: (on) => call(BACKGROUND_IPC.setStartAtLogin, on === true),
  openLoginItems: () => call(BACKGROUND_IPC.openLoginItems),
};
