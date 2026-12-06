// SPDX-License-Identifier: GPL-3.0-or-later
// Sharing anonymous usage data, exposed to the main window's page as
// `window.usage`: how it stands, turning it on and off, what was sent, and
// reporting what the window saw. Main checks every report against the fixed
// list of what may be sent, and the core checks it again.
import { ipcRenderer, type IpcRendererEvent } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import type { UsageState } from 'offlane-core/shared/usage/api';
import { USAGE_IPC, type UsageApi } from '../shared/usage';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const usage: UsageApi = {
  state: () => call(USAGE_IPC.state),
  set: (on) => call(USAGE_IPC.set, on === true),
  asked: () => call(USAGE_IPC.asked),
  // Nothing the page does waits on a report, or fails because one did.
  track: (name, params) => {
    ipcRenderer
      .invoke(USAGE_IPC.track, name, ...(params === undefined ? [] : [params]))
      .catch(() => {});
  },
  recent: () => call(USAGE_IPC.recent),
  onState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: UsageState) =>
      listener(state);
    ipcRenderer.on(USAGE_IPC.changed, handler);
    return () => {
      ipcRenderer.removeListener(USAGE_IPC.changed, handler);
    };
  },
};
