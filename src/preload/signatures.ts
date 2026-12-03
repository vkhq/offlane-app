// SPDX-License-Identifier: GPL-3.0-or-later
// Saved signatures, exposed to the main window's page as `window.signatures`.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  SIGNATURES_IPC,
  type SignaturesApi,
} from 'offlane-core/shared/pdf/signatures';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const signatures: SignaturesApi = {
  list: () => call(SIGNATURES_IPC.list),
  picture: (id) => call(SIGNATURES_IPC.picture, id),
  add: (signature) => call(SIGNATURES_IPC.add, signature),
  remove: (id) => call(SIGNATURES_IPC.remove, id),
};
