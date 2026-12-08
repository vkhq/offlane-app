// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Support, exposed to the main window's page as
// `window.support`: Send Diagnostics and Send Feedback. The page is told
// the diagnostics file's name only, never where it is.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import { SUPPORT_IPC, type SupportApi } from '../shared/support';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const support: SupportApi = {
  sendDiagnostics: () => call(SUPPORT_IPC.diagnostics),
  // Only the form's three values go on, whatever else the page passed.
  sendFeedback: ({ text, email, diagnostics }) =>
    call(SUPPORT_IPC.feedback, { text, email, diagnostics }),
};
