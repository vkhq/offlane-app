// SPDX-License-Identifier: GPL-3.0-or-later
// The engines each tool offers on this Mac, exposed as `window.engines`:
// what a tool's Engine option lists, and why one can't run. Downloading
// them, as `window.engineDownloads`: the sheet, how each download is
// going, and Settings › Engines.
import { ipcRenderer, type IpcRendererEvent } from 'electron';

import {
  ENGINE_DOWNLOADS_IPC,
  type EngineDownloadsApi,
  type EngineDownloadsView,
  type EngineSheet,
} from '../shared/engineDownloads';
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

/** Listens to `channel`'s messages from main, until the returned
 *  function is called. */
function listen<T>(channel: string, listener: (value: T) => void) {
  const handler = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

export const engines: EnginesApi = {
  view: () => call<EngineView>(ENGINE_IPC.view),
  onChanged: (listener) => listen(ENGINE_IPC.changed, listener),
};

export const engineDownloads: EngineDownloadsApi = {
  view: () => call<EngineDownloadsView>(ENGINE_DOWNLOADS_IPC.view),
  sheet: (area, id) => call<EngineSheet>(ENGINE_DOWNLOADS_IPC.sheet, area, id),
  start: (area, id) => call<void>(ENGINE_DOWNLOADS_IPC.start, area, id),
  cancel: (area, id) => call<void>(ENGINE_DOWNLOADS_IPC.cancel, area, id),
  remove: (id) => call<void>(ENGINE_DOWNLOADS_IPC.remove, id),
  update: (program) => call<void>(ENGINE_DOWNLOADS_IPC.update, program),
  onChanged: (listener) => listen(ENGINE_DOWNLOADS_IPC.changed, listener),
};
