// SPDX-License-Identifier: GPL-3.0-or-later
// The engines each tool offers on this Mac, exposed as `window.engines`:
// what a tool's Engine option lists, and why one can't run.
import { ipcRenderer, type IpcRendererEvent } from 'electron';

import {
  ENGINE_IPC,
  type EngineView,
  type EnginesApi,
} from '../shared/engines';
import type { IpcResult } from '../shared/ipc';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const engines: EnginesApi = {
  view: () => call<EngineView>(ENGINE_IPC.view),
  onChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, view: EngineView) =>
      listener(view);
    ipcRenderer.on(ENGINE_IPC.changed, handler);
    return () => ipcRenderer.removeListener(ENGINE_IPC.changed, handler);
  },
};
