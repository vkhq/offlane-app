// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's page is told of this Mac, exposed as `window.mac`:
// the languages its tools' options may offer and why a tool can't run.
import { ipcRenderer, type IpcRendererEvent } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  MAC_IPC,
  type MacApi,
  type MacView,
} from 'offlane-core/shared/helper/reasons';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const mac: MacApi = {
  view: () => call<MacView>(MAC_IPC.view),
  recheck: () => call<void>(MAC_IPC.recheck),
  openSettings: (action) => call<void>(MAC_IPC.openSettings, action),
  installSpeechLanguage: (language) =>
    call<void>(MAC_IPC.installSpeech, language),
  onChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, view: MacView) => listener(view);
    ipcRenderer.on(MAC_IPC.changed, handler);
    return () => ipcRenderer.removeListener(MAC_IPC.changed, handler);
  },
};
