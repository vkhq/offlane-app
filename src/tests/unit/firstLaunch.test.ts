// SPDX-License-Identifier: GPL-3.0-or-later
// The app's first launch reads nothing in the folders macOS guards (the
// Desktop, Documents, Downloads, iCloud Drive and removable volumes), so
// macOS asks the person for none of them before they use what needs it.
// What main does under the home folder as it starts is run here against a
// fake home, whose guarded folders fail any read.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  EdgeTray,
  type EdgeTrayWindow,
} from '../../main/launcher/screen/edgeTray';
import { turnOffWindowRestore } from '../../main/windowRestore';
import type {
  EdgeTrayState,
  TrayDisplay,
} from '../../shared/launcher/edgeTray';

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

  /** What the core says the tray holds as the app starts: files the person
   *  left in it last time, in every guarded folder. */
  const HELD: EdgeTrayState = {
    on: true,
    items: [
      { id: 'a', name: 'a.pdf', path: `${HOME}/Desktop/a.pdf` },
      { id: 'b', name: 'b.txt', path: `${HOME}/Documents/b.txt` },
      { id: 'c', name: 'c.zip', path: `${HOME}/Downloads/c.zip` },
      {
        id: 'd',
        name: 'd.key',
        path: `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/d.key`,
      },
      { id: 'e', name: 'e.mov', path: '/Volumes/Stick/e.mov' },
    ],
  };

  const DISPLAY: TrayDisplay = {
    bounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea: { x: 0, y: 38, width: 1512, height: 944 },
  };

  /** A tray with a fake window, display, drag and clock, whose icons are
   *  read from the given disk. */
  function trayOn(icon: (file: string) => void) {
    const window: EdgeTrayWindow = {
      pageId: 1,
      setBounds: () => {},
      show: () => {},
      hide: () => {},
      send: () => {},
      destroy: () => {},
      dragOut: () => {},
      menu: () => {},
      share: () => {},
    };
    return new EdgeTray({
      make: () => window,
      pointer: () => ({ x: 700, y: 500 }),
      display: () => DISPLAY,
      dragState: () => ({ buttons: 0, dragCount: 0 }),
      icon: async (file) => {
        icon(file);
        return null;
      },
      open: () => {},
      reveal: () => {},
      dropped: () => {},
      remove: () => {},
      clear: () => {},
      send: () => {},
      later: () => () => {},
      now: () => 0,
    });
  }

  test('the Top-Edge Tray reads none of what it holds until it shows', () => {
    const disk = fakeDisk();
    const tray = trayOn(disk.touch);
    tray.setState(HELD);
    // The core says so again, as it does when anything changes.
    tray.setState({ ...HELD, items: HELD.items.slice(1) });
    tray.setState(HELD);
    assert.deepEqual(disk.asked, []);
    tray.off();
    assert.deepEqual(disk.asked, []);
  });

  test('shown, it finds the icons of what it holds', () => {
    const asked: string[] = [];
    const tray = trayOn((file) => void asked.push(file));
    tray.setState(HELD);
    tray.show();
    assert.deepEqual(asked.sort(), HELD.items.map((item) => item.path).sort());
  });

  test('turned off, it reads nothing when the core says it holds files', () => {
    const disk = fakeDisk();
    const tray = trayOn(disk.touch);
    tray.setState({ ...HELD, on: false });
    tray.show();
    assert.deepEqual(disk.asked, []);
  });
});
