// SPDX-License-Identifier: GPL-3.0-or-later
// Names the Electron app that `npm run dev` starts "Offlane Dev", so macOS
// shows that name in the menu bar, the Dock, ⌘Tab, Finder and Activity
// Monitor instead of "Electron".
//
// The Dock and Finder show a bundle's display name, which macOS takes from
// the folder's name (Electron.app) unless the bundle has a localized name.
// macOS uses the localized name only while the plain CFBundleName and
// CFBundleDisplayName in Info.plist still match the folder's name: when they
// differ, it takes the app for one renamed by hand and shows the folder's
// name. So the plain names stay "Electron" (and are set back to it where an
// earlier version of this script changed them), Info.plist says the bundle
// has a localized name, and each language folder in Contents/Resources gets
// an InfoPlist.strings naming the app "Offlane Dev".
//
// The bundle's icon file, which Finder and the Dock show before the app sets
// its own, is made a copy of the grey dev icon, so the app run from source
// is easy to tell apart from an installed Offlane.
//
// Changing Info.plist or the icon breaks the bundle's signature, so the
// bundle is signed again ad hoc. macOS's app registry keeps the bundle's old
// name cached, so the bundle is then registered again for the Dock to show
// the new name. The bundle keeps its path, and the helper apps inside it
// keep their names.
//
// It never stops a dev run: when plutil, codesign, a file write or the grey
// icon fails, it says the app keeps the name Electron and returns. When only
// the registry fails, the rename stands and it says the Dock may lag behind.
// Runs with Node alone: it imports nothing outside Node.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export const DEV_NAME = 'Offlane Dev';
const KEYS = ['CFBundleName', 'CFBundleDisplayName'];
const LOCALIZED_KEY = 'LSHasLocalizedDisplayName';
const ICON_KEY = 'CFBundleIconFile';
const STRINGS_FILE = 'InfoPlist.strings';
export const STRINGS = `"CFBundleDisplayName" = "${DEV_NAME}";\n"CFBundleName" = "${DEV_NAME}";\n`;
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

/** Runs a program with its arguments, never through a shell, and gives
 *  back what it printed. */
const runProgram = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const readText = (file) => readFileSync(file, 'utf8');
const writeText = (file, text) => writeFileSync(file, text, 'utf8');
const listDir = (dir) => readdirSync(dir);
const readFileBytes = (file) => readFileSync(file);
const copyFile = (from, to) => copyFileSync(from, to);
// The electron package's value is its executable's path. Requiring it
// downloads and unpacks Electron.app first when the app isn't there yet.
const loadElectron = () => createRequire(import.meta.url)('electron');

/**
 * Makes sure Electron's app is unpacked, then names it as nameDevApp does.
 *
 * The electron package no longer unpacks Electron.app when it is installed:
 * it does so the first time something requires it and the app is missing.
 * Electron Forge requires it only after the dev app has been named, so on a
 * fresh install the bundle wouldn't be there to name yet. A failed download
 * is one line and the run goes on, as Electron Forge tries again.
 *
 * @param {object} options What nameDevApp takes, and also:
 * @param {() => unknown} [options.load] Requires the electron package.
 * @param {typeof nameDevApp} [options.name] Names the bundle.
 * @param {(line: string) => void} options.say Prints one `[dev]` line.
 * @returns {ReturnType<typeof nameDevApp>}
 */
export function prepareDevApp({
  load = loadElectron,
  name = nameDevApp,
  say,
  ...options
}) {
  try {
    load();
  } catch {
    say('Couldn’t install Electron’s app yet: Electron Forge will try again.');
  }
  return name({ ...options, say });
}

/**
 * Gives the dev bundle the localized name "Offlane Dev" and the grey icon,
 * unless it already has both.
 *
 * @param {object} options
 * @param {string} options.bundle The Electron.app to name.
 * @param {string} options.icon The grey .icns to put in the bundle.
 * @param {string} [options.platform] process.platform, or another to test.
 * @param {(command: string, args: string[]) => string} [options.run]
 * @param {(file: string) => string} [options.read] Reads a file as UTF-8;
 *   throws when it is missing.
 * @param {(file: string, text: string) => void} [options.write] Writes a
 *   file as UTF-8, replacing what was there.
 * @param {(dir: string) => string[]} [options.list] Names a folder's entries.
 * @param {(file: string) => Uint8Array} [options.readBytes] Reads a file's
 *   bytes; throws when it is missing.
 * @param {(from: string, to: string) => void} [options.copy] Copies a file,
 *   replacing what was there.
 * @param {(line: string) => void} options.say Prints one `[dev]` line.
 * @returns {'named' | 'already' | 'failed' | 'skipped'}
 */
export function nameDevApp({
  bundle,
  icon,
  platform = process.platform,
  run = runProgram,
  read = readText,
  write = writeText,
  list = listDir,
  readBytes = readFileBytes,
  copy = copyFile,
  say,
}) {
  if (platform !== 'darwin') return 'skipped';
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  const resources = path.join(bundle, 'Contents', 'Resources');
  const folderName = path.basename(bundle, '.app');
  // A key the bundle lacks reads as empty; -replace adds it below.
  const readKey = (key) => {
    try {
      return run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).trim();
    } catch {
      return '';
    }
  };
  // A strings file that is missing or can't be read counts as not written.
  const hasStrings = (file) => {
    try {
      return read(file) === STRINGS;
    } catch {
      return false;
    }
  };
  // A bundle icon that is missing or can't be read counts as not copied.
  const hasIcon = (file, grey) => {
    try {
      return Buffer.from(readBytes(file)).equals(grey);
    } catch {
      return false;
    }
  };
  try {
    // The grey icon must be there: a missing one fails like a failed write.
    const grey = Buffer.from(readBytes(icon));
    // Info.plist names the icon file, with or without its extension.
    const iconName = readKey(ICON_KEY);
    if (!iconName) throw new Error(`Info.plist has no ${ICON_KEY}.`);
    const iconFile = path.join(
      resources,
      path.extname(iconName) ? iconName : `${iconName}.icns`,
    );
    const iconCopied = hasIcon(iconFile, grey);
    const plainNames = KEYS.filter((key) => readKey(key) !== folderName);
    const localized = readKey(LOCALIZED_KEY) === 'true';
    const stringsFiles = list(resources)
      .filter((name) => name.endsWith('.lproj'))
      .map((name) => path.join(resources, name, STRINGS_FILE))
      .filter((file) => !hasStrings(file));
    if (
      plainNames.length === 0 &&
      localized &&
      stringsFiles.length === 0 &&
      iconCopied
    ) {
      return 'already';
    }
    for (const key of plainNames) {
      run('plutil', ['-replace', key, '-string', folderName, plist]);
    }
    if (!localized) {
      run('plutil', ['-replace', LOCALIZED_KEY, '-bool', 'YES', plist]);
    }
    // Electron ships no InfoPlist.strings, so one found with other content
    // is a stale copy and is replaced whole.
    for (const file of stringsFiles) write(file, STRINGS);
    if (!iconCopied) copy(icon, iconFile);
    run('codesign', ['--force', '--deep', '--sign', '-', bundle]);
  } catch {
    say('Couldn’t rename the dev app: it keeps the name Electron.');
    return 'failed';
  }
  // The new name is already in the bundle, so a registry that can't be
  // updated only delays the Dock until the next start.
  try {
    run(LSREGISTER, ['-f', bundle]);
  } catch {
    say(
      `Named the dev app “${DEV_NAME}”, but the Dock may show the old name until the next start.`,
    );
    return 'named';
  }
  say(`Named the dev app “${DEV_NAME}”.`);
  return 'named';
}
