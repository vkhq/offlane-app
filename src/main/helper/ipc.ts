// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of this Mac: the lists their
// language options offer and why a tool can't run, never the Mac's own
// answer. Each channel names its method, answered for the app's page only
// (see ipc/adapter.ts and methods/mac.ts); opening System Settings shows a
// window, so it is done here, from a fixed list.
import { isSettingsAction, MAC_IPC } from '../../shared/helper/reasons';
import type { Registry } from '../api/registry';
import type { ipcAdapter } from '../ipc/adapter';
import { type ChannelIpc, fromOrigin } from '../launcher/ipc';
import { addMacMethods, type MacMethodsDeps } from '../methods/mac';
import { SETTINGS_URLS } from './capabilities';

export function registerMacIpc(
  deps: MacMethodsDeps & {
    registry: Registry;
    ipcHandle: ReturnType<typeof ipcAdapter>;
    appOrigin: string;
    /** Registers the page's messages (Electron's ipcMain, or a fake). */
    ipcMain: ChannelIpc;
    /** Opens one of SETTINGS_URLS. */
    openExternal: (url: string) => Promise<void>;
  },
): void {
  const { ipcHandle } = deps;
  addMacMethods(deps.registry, deps);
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
