// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of this Mac: the lists their
// language options offer and why a tool can't run, never the Mac's own
// answer. Each channel names its method, answered for the app's page only
// (see ipc/adapter.ts; the core registers the methods);
// opening System Settings shows a window, so it is done here, from a fixed
// list.
import {
  isSettingsAction,
  MAC_IPC,
  type SettingsAction,
} from 'offlane-core/shared/helper/reasons';
import type { ipcAdapter } from '../ipc/adapter';
import { type ChannelIpc, fromOrigin } from '../launcher/ipc';

/** The panes of System Settings a page may ask for, by name. */
export const SETTINGS_URLS = {
  'software-update':
    'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
  'intelligence-settings':
    'x-apple.systempreferences:com.apple.Siri-Settings.extension',
  'translation-settings':
    'x-apple.systempreferences:com.apple.Localization-Settings.extension',
} as const satisfies Record<SettingsAction, string>;

export function registerMacIpc(deps: {
  ipcHandle: ReturnType<typeof ipcAdapter>;
  appOrigin: string;
  /** Registers the page's messages (Electron's ipcMain, or a fake). */
  ipcMain: ChannelIpc;
  /** Opens one of SETTINGS_URLS. */
  openExternal: (url: string) => Promise<void>;
}): void {
  const { ipcHandle } = deps;
  ipcHandle(MAC_IPC.view, 'mac.view');
  ipcHandle(MAC_IPC.recheck, 'mac.refresh');
  // Checked against this Mac's own list before anything is fetched.
  ipcHandle(MAC_IPC.installSpeech, 'mac.installSpeech', (language) => ({
    language,
  }));
  fromOrigin(deps.appOrigin, deps.ipcMain).handle(
    MAC_IPC.openSettings,
    (action: unknown) => {
      // A name from the fixed list, never a URL from the page.
      if (!isSettingsAction(action)) throw new Error('Unknown settings.');
      return deps.openExternal(SETTINGS_URLS[action]);
    },
  );
}
