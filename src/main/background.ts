// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Background, for the main window's page: Offlane's background
// part (the core), what it is doing, Stop and Restart, and Start at Login.
// What it is doing and Restart ask the core's own `core.*` methods as the
// app, on the app's own connection, and hand the page only what Settings
// shows. Stop is Quit Offlane, which main asks and carries out as it does
// from a menu. Start at Login is macOS's to keep, so the app asks it
// itself.
//
// With the core in this process there is no background part: the page is
// told so, and Stop and Restart are refused. A Restart asked while jobs run
// is refused by the core until the person, told which, asks again.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import type { OpenAtLogin } from 'offlane-core/shared/launcher/types';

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

/** Start at Login, as this run of the app has it. */
export interface StartAtLogin {
  /** How it stands; null in development, where it can't be turned on. */
  now(): OpenAtLogin | null;
  /** Turns it on or off; throws, saying why, when macOS won't. */
  set(on: boolean): void;
  /** Opens System Settings › General › Login Items. */
  openSettings(): Promise<void>;
}

export type BackgroundIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  /** The core in its own process; null while it runs in this one. */
  core: () => BackgroundCore | null;
  /** Quit Offlane: asks first while work is under way, then the core, the
   *  launcher and the app go. True once they are going; false when the
   *  person chose Cancel. */
  quit: () => Promise<boolean>;
  login: StartAtLogin;
};

/** Words for a Stop or Restart asked where there is no background part. */
export const NO_BACKGROUND =
  'In this build, Offlane’s background part runs inside the app.';

/** A yes or no from the page (Stop's `force`, Start at Login's `on`): a
 *  boolean, exactly. Anything else is refused, rather than taken as no. */
export function flagOf(raw: unknown): boolean {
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

/** Asks the core to restart, as Settings › Background does. */
export async function askCore(
  core: BackgroundCore | null,
  method: 'core.restart',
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
  handle(BACKGROUND_IPC.stop, () => {
    if (!deps.core()) throw new Error(NO_BACKGROUND);
    return deps.quit();
  });
  handle(BACKGROUND_IPC.restart, (force: unknown) =>
    askCore(deps.core(), 'core.restart', flagOf(force)),
  );
  handle(BACKGROUND_IPC.startAtLogin, () => deps.login.now());
  handle(BACKGROUND_IPC.setStartAtLogin, (on: unknown) => {
    deps.login.set(flagOf(on));
    return deps.login.now();
  });
  handle(BACKGROUND_IPC.openLoginItems, () => deps.login.openSettings());
}
