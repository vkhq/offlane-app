// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of this Mac: the lists their
// language options offer and why a tool can't run, never the Mac's own
// answer. Only the main window's page may ask, checked by its URL; each
// request is answered with an IpcResult.
import {
  isSettingsAction,
  MAC_IPC,
  type MacView,
  macView,
  type NeedingTool,
} from '../../shared/helper/reasons';
import { fromOrigin } from '../launcher/ipc';
import { type MacCapabilities, SETTINGS_URLS } from './capabilities';
import type { SpeechLanguages } from './speechLanguages';

export function registerMacIpc(deps: {
  appOrigin: string;
  capabilities: MacCapabilities;
  /** The tools that need macOS, with their names. */
  tools: readonly NeedingTool[];
  /** Opens one of SETTINGS_URLS. */
  openExternal: (url: string) => Promise<void>;
  /** Downloads speech languages from Apple, when a person asks. */
  speechLanguages: SpeechLanguages;
}): void {
  const { handle } = fromOrigin(deps.appOrigin);
  handle(
    MAC_IPC.view,
    (): MacView => macView(deps.capabilities.current(), deps.tools),
  );
  handle(MAC_IPC.recheck, () => deps.capabilities.recheck());
  handle(MAC_IPC.openSettings, (action: unknown) => {
    // A name from the fixed list, never a URL from the page.
    if (!isSettingsAction(action)) throw new Error('Unknown settings.');
    return deps.openExternal(SETTINGS_URLS[action]);
  });
  // Checked against this Mac's own list before anything is fetched.
  handle(MAC_IPC.installSpeech, async (language: unknown) => {
    await deps.speechLanguages.install(language);
  });
}
