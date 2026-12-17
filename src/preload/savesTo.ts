// SPDX-License-Identifier: GPL-3.0-or-later
// Where a tool's results will be saved, asked before its run, exposed to the
// main window's page as `window.savesTo`. A file dropped or picked goes by
// its path, which only the preload can see; a saved one by its token. The
// answer says where each goes, never the folder or the file.
import { ipcRenderer, webUtils } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  type PageSaveTargets,
  SAVES_TO_IPC,
  type SavesToApi,
} from '../shared/savesTo';

export const savesTo: SavesToApi = {
  tools: async (toolId, { files, links, outputs = [] }) => {
    const result = (await ipcRenderer.invoke(SAVES_TO_IPC.tools, toolId, {
      files: files.map((file) =>
        file instanceof File
          ? webUtils.getPathForFile(file)
          : { token: file.token },
      ),
      links,
      outputs,
    })) as IpcResult<PageSaveTargets>;
    if (result.ok) return result.value;
    throw new Error(result.error.message);
  },
};
