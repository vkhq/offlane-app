// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Connected Apps, exposed to the main window's page as
// `window.connectedApps`. Folders are named by the tokens main gives for the
// ones the person picked; a key arrives only in the answer that made it.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  CONNECTED_APPS_IPC,
  type ConnectedAppsApi,
} from '../shared/connectedApps';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const connectedApps: ConnectedAppsApi = {
  list: () => call(CONNECTED_APPS_IPC.list),
  activity: () => call(CONNECTED_APPS_IPC.activity),
  chooseFolder: () => call(CONNECTED_APPS_IPC.chooseFolder),
  add: (app) => call(CONNECTED_APPS_IPC.add, app),
  revoke: (id) => call(CONNECTED_APPS_IPC.revoke, id),
  rotate: (id) => call(CONNECTED_APPS_IPC.rotate, id),
  copy: (text) => call(CONNECTED_APPS_IPC.copy, text),
};
