// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window reads of the settings each tool was last run with,
// to start a new page from: only the main window's page may ask, checked by
// its URL, and it is answered with an IpcResult.
import {
  type RememberedSettings,
  TOOL_SETTINGS_IPC,
} from '../shared/toolSettings';
import { fromOrigin } from './launcher/ipc';

export function registerToolSettingsIpc(deps: {
  appOrigin: string;
  all: () => RememberedSettings;
}): void {
  const { handle } = fromOrigin(deps.appOrigin);
  handle(TOOL_SETTINGS_IPC.all, () => deps.all());
}
