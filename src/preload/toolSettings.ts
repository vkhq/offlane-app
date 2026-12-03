// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window reads of the settings each tool was last run with,
// exposed to its page as `window.toolSettings`.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  type RememberedSettings,
  TOOL_SETTINGS_IPC,
  type ToolSettingsApi,
} from 'offlane-core/shared/toolSettings';

export const toolSettings: ToolSettingsApi = {
  all: async () => {
    const result = (await ipcRenderer.invoke(
      TOOL_SETTINGS_IPC.all,
    )) as IpcResult<RememberedSettings>;
    if (result.ok) return result.value;
    throw new Error(result.error.message);
  },
};
