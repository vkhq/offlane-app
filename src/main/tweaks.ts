// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Tweaks, for the main window's page: the list of tweaks, one
// turned on or off or its settings changed, and System Settings opened
// where a permission is allowed, and an app chosen for a setting that lists
// apps. The tweaks are the core's to keep, start
// and stop (`tweaks.list`, `tweaks.set`); main asks it as the app, on the
// app's own connection. macOS is asked for a permission only by the core,
// as the person turns a tweak on.
//
// What the page sends is checked here, before the core is asked, which
// checks it again. The page names a permission, never a link: the link is
// made here from the core's own table. An app is chosen in a dialog shown
// here, and only its bundle id and name reach the page, never its path.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';
import { basename } from 'node:path';

import { readTweakChange } from 'offlane-core/shared/tweaks/decide';
import { needSettingsUrl } from 'offlane-core/shared/tweaks/permissions';
import {
  TWEAK_NEEDS,
  type TweakNeed,
  type TweakRow,
} from 'offlane-core/shared/tweaks/types';

import { type ChosenApp, isAppId, TWEAKS_IPC } from '../shared/tweaks';
import { screenHandlers } from './ipc/adapter';

export type TweaksIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  /** Calls one of the core's methods as the app. */
  call: (method: string, params?: unknown) => Promise<unknown>;
  /** Opens a link in the app macOS gives it to: System Settings. */
  openExternal: (url: string) => Promise<void>;
  /** Asks the person for an app, over the page that asked; its path, or
   *  null if none was chosen. */
  chooseApp: (page: WebContents) => Promise<string | null>;
  /** Runs a program, never through a shell: its exit code and what it
   *  wrote. */
  run: (file: string, args: string[]) => Promise<AppRun>;
};

/** What running a program gave; no code if it was stopped. */
export type AppRun = { code: number | null; stdout: string };

/** macOS's own tool for reading a property list, binary or text. */
export const PLUTIL = '/usr/bin/plutil';

/** Words for an app whose bundle id couldn't be read. */
export const NO_BUNDLE_ID =
  'That app’s bundle id couldn’t be read. Choose an app from Applications.';

/** Words for a list the core didn't give. */
export const NO_TWEAKS = 'The tweaks couldn’t be read. Try again in a moment.';

/** Words for a change the core didn't say it made. */
export const NO_CHANGE = 'That couldn’t be changed. Try again in a moment.';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether `value` is one of the permissions a tweak can need. */
export const isTweakNeed = (value: unknown): value is TweakNeed =>
  (TWEAK_NEEDS as readonly unknown[]).includes(value);

/** A row as the core answered it, if it is one the pane can draw. */
function rowOf(value: unknown): TweakRow | null {
  if (!isRecord(value)) return null;
  const { id, title, detail, on, needs, missing, values, options } = value;
  if (typeof id !== 'string' || typeof title !== 'string') return null;
  if (typeof detail !== 'string') return null;
  if (options !== undefined && !Array.isArray(options)) return null;
  if (typeof on !== 'boolean' || typeof value.running !== 'boolean') {
    return null;
  }
  if (!Array.isArray(needs) || !Array.isArray(missing) || !isRecord(values)) {
    return null;
  }
  return value as unknown as TweakRow;
}

/** Every tweak as the core lists it. A row the pane couldn't draw is left
 *  out, so one bad row never hides the rest. */
export async function listTweaks(
  call: TweaksIpcDeps['call'],
): Promise<TweakRow[]> {
  const answer = await call('tweaks.list');
  if (!isRecord(answer) || !Array.isArray(answer.tweaks)) {
    throw new Error(NO_TWEAKS);
  }
  return answer.tweaks.flatMap((raw) => rowOf(raw) ?? []);
}

/**
 * Turns a tweak on or off, or changes its settings, answering the tweak as
 * it now is. `raw` is the page's, so untrusted: anything but a tweak's
 * name, on or off, and settings that are each text or a switch is refused
 * before the core is asked.
 */
export async function setTweak(
  call: TweaksIpcDeps['call'],
  raw: unknown,
): Promise<TweakRow> {
  const change = readTweakChange(raw);
  const row = rowOf(await call('tweaks.set', change));
  if (!row) throw new Error(NO_CHANGE);
  return row;
}

/** Opens System Settings where `raw` is allowed; anything but a permission
 *  a tweak can need is refused. */
export async function openNeedSettings(
  openExternal: TweaksIpcDeps['openExternal'],
  raw: unknown,
): Promise<void> {
  if (!isTweakNeed(raw)) throw new Error('Invalid request');
  await openExternal(needSettingsUrl(raw));
}

/**
 * Asks the person for an app and answers its bundle id and name, read from
 * the app's own Info.plist; null if none was chosen. Anything that isn't an
 * app, or has no bundle id as macOS names apps, is refused.
 */
export async function chooseApp(
  deps: Pick<TweaksIpcDeps, 'chooseApp' | 'run'>,
  page: WebContents,
): Promise<ChosenApp | null> {
  const path = await deps.chooseApp(page);
  if (path === null) return null;
  const app = path.replace(/\/+$/, '');
  if (!app.endsWith('.app')) throw new Error(NO_BUNDLE_ID);
  const read = await deps.run(PLUTIL, [
    '-extract',
    'CFBundleIdentifier',
    'raw',
    '-o',
    '-',
    `${app}/Contents/Info.plist`,
  ]);
  const bundleId = read.stdout.trim();
  if (read.code !== 0 || !isAppId(bundleId)) throw new Error(NO_BUNDLE_ID);
  return { bundleId, name: basename(app, '.app') };
}

export function registerTweaksIpc(deps: TweaksIpcDeps): void {
  const { handle, handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  handle(TWEAKS_IPC.list, () => listTweaks(deps.call));
  handle(TWEAKS_IPC.set, (raw: unknown) => setTweak(deps.call, raw));
  handle(TWEAKS_IPC.openSettings, (need: unknown) =>
    openNeedSettings(deps.openExternal, need),
  );
  handleFrom(TWEAKS_IPC.chooseApp, (page) => chooseApp(deps, page));
}
