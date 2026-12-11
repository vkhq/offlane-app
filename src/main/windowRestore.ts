// SPDX-License-Identifier: GPL-3.0-or-later
// macOS's window restoration, turned off for Offlane for good.
//
// Offlane makes its own windows, so macOS has none of them to give back.
// What restoration does bring is an alert: when the app was ended while it
// was starting (as an update ends every Offlane process), macOS asks at the
// next open whether to reopen its windows, in a modal alert run before
// Electron is ready. Started in the background, the app shows no window, so
// the alert stays hidden and the app never gets as far as reaching its core.
//
// Two of the app's own user defaults keep macOS from saving or restoring
// its windows, and the folder where macOS kept them is removed. They are
// written only when they aren't already so, so a start writes nothing once
// they are. This runs before anything else of the app, as the alert comes
// before Electron is ready.
//
// No Electron import, so unit tests can load it: the user defaults and the
// file system are passed in.
import path from 'node:path';

/** One user default as Offlane wants it, and the value that is written. */
export type RestoreDefault = { key: string; value: boolean };

/**
 * The user defaults that keep macOS from restoring Offlane's windows:
 * ignore any saved window state, and keep no windows on quitting.
 */
export const NO_RESTORE: readonly RestoreDefault[] = [
  { key: 'ApplePersistenceIgnoreState', value: true },
  { key: 'NSQuitAlwaysKeepsWindows', value: false },
];

/**
 * A boolean user default as macOS reads one back as text: "1" or "0", and
 * empty when it isn't set. Empty and anything else count as not so.
 */
const asRead = (value: boolean): string => (value ? '1' : '0');

/**
 * Which of the user defaults need writing, given how each reads now (as
 * text, see asRead). None on any system but macOS, and none in
 * development, where the defaults are Electron's own, shared with every app
 * run from it.
 */
export function restoreWrites(
  platform: string,
  packaged: boolean,
  read: (key: string) => string,
): RestoreDefault[] {
  if (platform !== 'darwin' || !packaged) return [];
  return NO_RESTORE.filter(({ key, value }) => read(key) !== asRead(value));
}

/** The folder where macOS keeps the windows it would restore for an app. */
export const savedStateFolder = (home: string, bundleId: string): string =>
  path.join(
    home,
    'Library',
    'Saved Application State',
    `${bundleId}.savedState`,
  );

/** What turning window restoration off is given to work with. */
export type WindowRestoreDeps = {
  platform: string;
  packaged: boolean;
  home: string;
  bundleId: string;
  defaults: {
    /** A user default as text: "1" or "0" for a boolean, empty if unset. */
    read: (key: string) => string;
    write: (key: string, value: boolean) => void;
  };
  exists: (file: string) => boolean;
  /** Removes a folder and what is in it. */
  remove: (folder: string) => void;
  log: (line: string) => void;
};

/**
 * Turns macOS's window restoration off for Offlane: writes the user
 * defaults that aren't already so, and removes the saved window state if
 * there is any. Nothing here may stop the app from starting, so a failure
 * is only written down.
 */
export function turnOffWindowRestore(deps: WindowRestoreDeps): void {
  const { platform, packaged, defaults, log } = deps;
  let writes: RestoreDefault[] = [];
  try {
    writes = restoreWrites(platform, packaged, defaults.read);
  } catch (error) {
    log(
      `Offlane couldn't read how macOS restores its windows: ${String(error)}`,
    );
  }
  for (const { key, value } of writes) {
    try {
      defaults.write(key, value);
      log(`Set ${key} to ${String(value)}, so macOS restores no windows.`);
    } catch (error) {
      log(`Offlane couldn't set ${key}: ${String(error)}`);
    }
  }
  // Only where the defaults were looked at, as the folder is named for the
  // packaged app.
  if (platform !== 'darwin' || !packaged) return;
  const folder = savedStateFolder(deps.home, deps.bundleId);
  try {
    if (!deps.exists(folder)) return;
    deps.remove(folder);
    log('Removed the window state macOS had saved for Offlane.');
  } catch (error) {
    log(
      `Offlane couldn't remove the window state macOS saved: ${String(error)}`,
    );
  }
}
