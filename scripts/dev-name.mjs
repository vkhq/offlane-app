// SPDX-License-Identifier: GPL-3.0-or-later
// Names the Electron app that `npm run dev` starts "Offlane Dev", so macOS
// shows that name in the menu bar, the Dock, ⌘Tab and Activity Monitor
// instead of "Electron". macOS takes the name from the bundle's Info.plist,
// so both name keys are changed there and the bundle is signed again ad hoc,
// as changing Info.plist breaks its signature. macOS's app registry keeps
// the bundle's old name cached, so the bundle is then registered again for
// the Dock to show the new name. The bundle keeps its path, and the helper
// apps inside it keep their names.
//
// It never stops a dev run: when plutil or codesign is missing or fails,
// it says the app keeps the name Electron and returns. When only the
// registry fails, the rename stands and it says the Dock may lag behind.
// Runs with Node alone: it imports nothing outside Node.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export const DEV_NAME = 'Offlane Dev';
const KEYS = ['CFBundleName', 'CFBundleDisplayName'];
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

/** Runs a program with its arguments, never through a shell, and gives
 *  back what it printed. */
const runProgram = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/**
 * Gives the dev bundle the name "Offlane Dev", unless it already has it.
 *
 * @param {object} options
 * @param {string} options.bundle The Electron.app to name.
 * @param {string} [options.platform] process.platform, or another to test.
 * @param {(command: string, args: string[]) => string} [options.run]
 * @param {(line: string) => void} options.say Prints one `[dev]` line.
 * @returns {'named' | 'already' | 'failed' | 'skipped'}
 */
export function nameDevApp({
  bundle,
  platform = process.platform,
  run = runProgram,
  say,
}) {
  if (platform !== 'darwin') return 'skipped';
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  // A key the bundle lacks reads as no name; -replace adds it below.
  const read = (key) => {
    try {
      return run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).trim();
    } catch {
      return '';
    }
  };
  try {
    if (KEYS.every((key) => read(key) === DEV_NAME)) return 'already';
    for (const key of KEYS) {
      run('plutil', ['-replace', key, '-string', DEV_NAME, plist]);
    }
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
