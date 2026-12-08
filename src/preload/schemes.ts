// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher's colour schemes, exposed to the main window's page
// as `window.launcherSchemes`. The page names a scheme by its id and gives
// colours; files and the clipboard are main's.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import type { SchemesView } from 'offlane-core/shared/launcher/schemeList';
import { SCHEMES_IPC, type SchemesApi } from '../shared/launcher/schemeList';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const launcherSchemes: SchemesApi = {
  view: () => call(SCHEMES_IPC.view),
  choose: (id) => call(SCHEMES_IPC.choose, id),
  setAppearance: (appearance) => call(SCHEMES_IPC.appearance, appearance),
  add: (scheme) => call(SCHEMES_IPC.add, scheme),
  change: (id, scheme) => call(SCHEMES_IPC.change, id, scheme),
  remove: (id) => call(SCHEMES_IPC.remove, id),
  exportFile: (id) => call(SCHEMES_IPC.exportFile, id),
  importFile: () => call(SCHEMES_IPC.importFile),
  copyLink: (id) => call(SCHEMES_IPC.copyLink, id),
  onChanged: (cb) => {
    const listener = (_event: unknown, view: SchemesView) => cb(view);
    ipcRenderer.on(SCHEMES_IPC.changed, listener);
    return () => ipcRenderer.removeListener(SCHEMES_IPC.changed, listener);
  },
};
