// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window asks of the launcher's side of main, exposed to its
// page as `window.windowActions`. A dropped file goes by its path, which
// only the preload can see, and only for a real File; any other by the
// token main handed out for it.
import { ipcRenderer, webUtils } from 'electron';

import type { IpcResult } from '../shared/ipc';
import {
  type GivenFile,
  WINDOW_IPC,
  type WindowActionsApi,
} from '../shared/launcher/window';

/** Invokes a channel and unwraps the { ok, value | error } envelope. */
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const windowActions: WindowActionsApi = {
  actionsFor: (items) => {
    const given = items.map((item): GivenFile | null => {
      if (item instanceof File) {
        const path = webUtils.getPathForFile(item);
        return path ? { path } : null;
      }
      return typeof item?.token === 'string' ? { token: item.token } : null;
    });
    if (given.some((one) => one === null)) {
      return Promise.reject(new Error('Not a file on disk'));
    }
    return call(WINDOW_IPC.actionsFor, given);
  },
  actionsForOutputs: (outputs) =>
    call(
      WINDOW_IPC.actionsFor,
      outputs.map(({ source, jobId, index }) => ({
        output: { source, jobId, index },
      })),
    ),
};
