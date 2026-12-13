// SPDX-License-Identifier: GPL-3.0-or-later
// Folder rules, exposed to the main window's page as `window.rules`. A rule
// names its folders by the tokens main gave the page for them; the page
// itself never learns where a folder is.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import { RULES_IPC, type RulesApi } from '../shared/rules/ipc';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const rules: RulesApi = {
  list: () => call(RULES_IPC.list),
  save: (rule) => call(RULES_IPC.save, rule),
  remove: (id) => call(RULES_IPC.remove, id),
  pause: (paused) => call(RULES_IPC.pause, paused),
  dryRun: (rule) => call(RULES_IPC.dryRun, rule),
  runHere: (id, names) => call(RULES_IPC.runHere, id, [...names]),
  log: (before) => call(RULES_IPC.log, before),
  undo: (action) => call(RULES_IPC.undo, action),
  chooseFolder: () => call(RULES_IPC.chooseFolder),
  // A ping: nothing in it is passed on.
  onChanged: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(RULES_IPC.changed, handler);
    return () => void ipcRenderer.removeListener(RULES_IPC.changed, handler);
  },
};
