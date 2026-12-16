// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder, exposed to the main window's page as
// `window.offlaneFolder`. The page never names a folder: one is picked in
// the dialog main shows, or is the one suggested, and the page only says to
// go ahead with what main asked. A password goes to main and is not kept.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  OFFLANE_FOLDER_IPC,
  type OfflaneFolderApi,
} from '../shared/offlaneFolder';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const offlaneFolder: OfflaneFolderApi = {
  state: () => call(OFFLANE_FOLDER_IPC.state),
  size: () => call(OFFLANE_FOLDER_IPC.size),
  chooseSuggested: () => call(OFFLANE_FOLDER_IPC.chooseSuggested),
  choose: () => call(OFFLANE_FOLDER_IPC.choose),
  confirmChoose: () => call(OFFLANE_FOLDER_IPC.confirmChoose),
  move: () => call(OFFLANE_FOLDER_IPC.move),
  confirmMove: () => call(OFFLANE_FOLDER_IPC.confirmMove),
  useHere: () => call(OFFLANE_FOLDER_IPC.useHere),
  setPassword: (password) => call(OFFLANE_FOLDER_IPC.setPassword, password),
  unlock: (password) => call(OFFLANE_FOLDER_IPC.unlock, password),
  check: () => call(OFFLANE_FOLDER_IPC.check),
  stop: () => call(OFFLANE_FOLDER_IPC.stop),
  reveal: () => call(OFFLANE_FOLDER_IPC.reveal),
  resultsHere: () => call(OFFLANE_FOLDER_IPC.resultsHere),
};
