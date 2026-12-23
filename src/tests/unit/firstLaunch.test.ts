// SPDX-License-Identifier: GPL-3.0-or-later
// The app's first launch reads nothing in the folders macOS guards (the
// Desktop, Documents, Downloads, iCloud Drive and removable volumes), so
// macOS asks the person for none of them before they use what needs it.
// What main does under the home folder as it starts is run here against a
// fake home, whose guarded folders fail any read.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';

import { turnOffWindowRestore } from '../../main/windowRestore';

const HOME = '/Users/someone';

/** The folders macOS asks the person for before an app may read them. */
const GUARDED = [
  path.join(HOME, 'Desktop'),
  path.join(HOME, 'Documents'),
  path.join(HOME, 'Downloads'),
  path.join(HOME, 'Library', 'Mobile Documents'),
  '/Volumes',
];

/** Whether a path is in one of the guarded folders, or is one. */
const isGuarded = (file: string): boolean => {
  const at = path.resolve(file);
  return GUARDED.some(
    (folder) => at === folder || at.startsWith(folder + path.sep),
  );
};

/** A fake disk under the fake home: every path asked of it is kept, and one
 *  in a guarded folder fails the test where it was asked. */
function fakeDisk() {
  const asked: string[] = [];
  const touch = (file: string) => {
    asked.push(file);
    assert.ok(!isGuarded(file), `read in a guarded folder at start: ${file}`);
  };
  return { asked, touch };
}

describe('the fake home', () => {
  test('knows the guarded folders, and nothing beside them', () => {
    for (const file of [
      `${HOME}/Desktop`,
      `${HOME}/Desktop/a.pdf`,
      `${HOME}/Documents/Work/b.txt`,
      `${HOME}/Downloads/c.zip`,
      `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/d.key`,
      '/Volumes/Stick/e.mov',
      `${HOME}/Desktop/../Downloads/f`,
    ]) {
      assert.equal(isGuarded(file), true, file);
    }
    for (const file of [
      HOME,
      `${HOME}/DesktopPictures/a.png`,
      `${HOME}/Library/Application Support/Offlane`,
      `${HOME}/Library/Saved Application State/app.savedState`,
      `${HOME}/Movies/g.mov`,
      '/Applications/Offlane.app',
    ]) {
      assert.equal(isGuarded(file), false, file);
    }
  });
});

describe('as the app starts', () => {
  test('turning window restoration off reads only under ~/Library', () => {
    const disk = fakeDisk();
    turnOffWindowRestore({
      platform: 'darwin',
      packaged: true,
      home: HOME,
      bundleId: 'app.offlane.desktop',
      defaults: { read: () => '', write: () => {} },
      exists: (file) => {
        disk.touch(file);
        return true;
      },
      remove: (folder) => disk.touch(folder),
      log: () => {},
    });
    assert.ok(disk.asked.length > 0);
    for (const file of disk.asked) {
      assert.ok(file.startsWith(path.join(HOME, 'Library') + path.sep), file);
    }
  });
});
