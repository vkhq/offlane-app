// SPDX-License-Identifier: GPL-3.0-or-later
// What Cut Silences' page asks of a file, exposed to the main window's
// page as `window.silences`: what would be cut, never the file's path.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  type PausesView,
  SILENCES_IPC,
  type SilencesApi,
} from '../shared/silences';

export const silences: SilencesApi = {
  pauses: async (ref, shortest, leave) => {
    const result = (await ipcRenderer.invoke(
      SILENCES_IPC.pauses,
      ref,
      shortest,
      leave,
    )) as IpcResult<PausesView>;
    if (result.ok) return result.value;
    throw new Error(result.error.message);
  },
};
