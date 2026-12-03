// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window asks of the launcher's side of main, exposed to its
// page as `window.windowActions`. A dropped file goes by its path, which
// only the preload can see, and only for a real File; any other by the
// token main handed out for it.
import { ipcRenderer, webUtils } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import type { SavedFile } from 'offlane-core/shared/types';
import {
  type GivenFile,
  WINDOW_IPC,
  type WindowActionsApi,
} from 'offlane-core/shared/launcher/window';

/** Invokes a channel and unwraps the { ok, value | error } envelope. */
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

/** Each file as main is to know it: a real File by its path, a saved one
 *  by its token; null for anything else. */
function givenOf(items: readonly (File | SavedFile)[]): GivenFile[] | null {
  const given = items.map((item): GivenFile | null => {
    if (item instanceof File) {
      const path = webUtils.getPathForFile(item);
      return path ? { path } : null;
    }
    return typeof item?.token === 'string' ? { token: item.token } : null;
  });
  return given.every((one) => one !== null) ? given : null;
}

export const windowActions: WindowActionsApi = {
  actionsFor: (items) => {
    const given = givenOf(items);
    if (!given) return Promise.reject(new Error('Not a file on disk'));
    return call(WINDOW_IPC.actionsFor, given);
  },
  handBack: (jobId) => call(WINDOW_IPC.handBack, jobId),
  openLauncher: ({ jobs, items }) => {
    const files = items && items.length > 0 ? givenOf(items) : null;
    return call(WINDOW_IPC.openLauncher, {
      ...(jobs && jobs.length > 0 && { jobs: [...jobs] }),
      ...(files && { files }),
    });
  },
  actionsForOutputs: (outputs) =>
    call(
      WINDOW_IPC.actionsFor,
      outputs.map(({ source, jobId, index }) => ({
        output: { source, jobId, index },
      })),
    ),
};
