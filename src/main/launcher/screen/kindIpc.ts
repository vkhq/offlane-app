// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher's choice between the app's own launcher and the
// native one, for the main window's page only. The page names one of the
// two; main does the rest (see nativeLauncher.ts). No core method is
// reached: which face draws the launcher is the app's to decide.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import {
  LAUNCHER_KIND_IPC,
  type LauncherKind,
  type LauncherKindView,
  launcherKindOf,
} from '../../../shared/launcherKind';
import { screenHandlers } from '../../ipc/adapter';

export type LauncherKindIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  /** How the choice stands now. */
  view: () => LauncherKindView;
  /** Switches to `kind`; throws, saying why, when it can't. */
  choose: (kind: LauncherKind) => Promise<void>;
};

export function registerLauncherKindIpc(deps: LauncherKindIpcDeps): void {
  const { handle } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  // One switch at a time: a second while one is under way is refused, so
  // two can't interleave their quitting and opening.
  let switching = false;
  handle(LAUNCHER_KIND_IPC.get, () => deps.view());
  handle(LAUNCHER_KIND_IPC.set, async (raw: unknown) => {
    const kind = launcherKindOf(raw);
    if (switching) throw new Error('The launcher is being switched already.');
    switching = true;
    try {
      await deps.choose(kind);
    } finally {
      switching = false;
    }
    return deps.view();
  });
}
