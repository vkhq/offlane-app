// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Background, for the main window's page: Offlane's background
// part (the core), what it is doing, and Stop and Restart. Every channel
// asks the core's own `core.*` methods as the app, on the app's own
// connection, and hands the page only what Settings shows.
//
// With the core in this process there is no background part: the page is
// told so, and Stop and Restart are refused. Stop stops the core and then
// the app, as the app can do nothing without it; a Stop or Restart asked
// while jobs run is refused by the core until the person, told which, asks
// again.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import {
  BACKGROUND_IPC,
  type BackgroundAnswer,
  backgroundAnswerOf,
  type BackgroundView,
  backgroundViewOf,
} from '../shared/background';
import { screenHandlers } from './ipc/adapter';

/** The core as Settings › Background reaches it: its own process. */
export interface BackgroundCore {
  /** Calls one of the core's methods as the app. */
  call(method: string, params?: unknown): Promise<unknown>;
  /** The toolkit and engine downloads under way, a line each. */
  installs(): string[];
}

export type BackgroundIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  /** The core in its own process; null while it runs in this one. */
  core: () => BackgroundCore | null;
  /** The core said it is stopping: the app goes too. */
  stopped: () => void;
};

/** Words for a Stop or Restart asked where there is no background part. */
export const NO_BACKGROUND =
  'In this build, Offlane’s background part runs inside the app.';

/** The page's `force`: true only when it is exactly true. Anything else
 *  is refused, rather than taken as "don't force". */
export function forceOf(raw: unknown): boolean {
  if (typeof raw !== 'boolean') throw new Error('Invalid request');
  return raw;
}

/** What Settings › Background shows now. */
export async function backgroundStatus(
  core: BackgroundCore | null,
): Promise<BackgroundView> {
  if (!core) return { where: 'in-app' };
  let status: unknown;
  try {
    status = await core.call('core.status');
  } catch {
    return { where: 'away' };
  }
  return backgroundViewOf(status, core.installs());
}

/** Asks the core to stop or restart, as Settings › Background does. */
export async function askCore(
  core: BackgroundCore | null,
  method: 'core.stop' | 'core.restart',
  force: boolean,
): Promise<BackgroundAnswer> {
  if (!core) throw new Error(NO_BACKGROUND);
  return backgroundAnswerOf(await core.call(method, { force }));
}

export function registerBackgroundIpc(deps: BackgroundIpcDeps): void {
  const { handle } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  handle(BACKGROUND_IPC.status, () => backgroundStatus(deps.core()));
  handle(BACKGROUND_IPC.stop, async (force: unknown) => {
    const answer = await askCore(deps.core(), 'core.stop', forceOf(force));
    if (answer.done) deps.stopped();
    return answer;
  });
  handle(BACKGROUND_IPC.restart, (force: unknown) =>
    askCore(deps.core(), 'core.restart', forceOf(force)),
  );
}
