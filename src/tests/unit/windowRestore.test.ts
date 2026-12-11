import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  NO_RESTORE,
  restoreWrites,
  savedStateFolder,
  turnOffWindowRestore,
  type WindowRestoreDeps,
} from '../../main/windowRestore';

const BUNDLE_ID = 'app.offlane.desktop';

/**
 * A stand-in for macOS's user defaults: booleans read back as "1" or "0",
 * and empty when unset, as macOS reads them as text. What is written is
 * kept, in order.
 */
const fakeDefaults = (
  start: Record<string, boolean> = {},
  { failWrite = false, failRead = false } = {},
) => {
  const values = new Map(Object.entries(start));
  const written: [string, boolean][] = [];
  return {
    written,
    values,
    read: (key: string) => {
      if (failRead) throw new Error('unreadable');
      const value = values.get(key);
      return value === undefined ? '' : value ? '1' : '0';
    },
    write: (key: string, value: boolean) => {
      if (failWrite) throw new Error('not allowed');
      values.set(key, value);
      written.push([key, value]);
    },
  };
};

/** A home folder of its own, reached as macOS reaches temporary folders. */
const tempHome = () =>
  realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-restore-')));

const depsWith = (
  defaults: ReturnType<typeof fakeDefaults>,
  home: string,
  more: Partial<WindowRestoreDeps> = {},
) => {
  const lines: string[] = [];
  const deps: WindowRestoreDeps = {
    platform: 'darwin',
    packaged: true,
    home,
    bundleId: BUNDLE_ID,
    defaults,
    exists: existsSync,
    remove: (folder) => rmSync(folder, { recursive: true }),
    log: (line) => lines.push(line),
    ...more,
  };
  return { deps, lines };
};

test('both defaults are written when neither is set', () => {
  const defaults = fakeDefaults();
  assert.deepEqual(restoreWrites('darwin', true, defaults.read), NO_RESTORE);
});

test('a default set the wrong way is written', () => {
  const defaults = fakeDefaults({
    ApplePersistenceIgnoreState: false,
    NSQuitAlwaysKeepsWindows: false,
  });
  assert.deepEqual(restoreWrites('darwin', true, defaults.read), [
    { key: 'ApplePersistenceIgnoreState', value: true },
  ]);
  const keeps = fakeDefaults({
    ApplePersistenceIgnoreState: true,
    NSQuitAlwaysKeepsWindows: true,
  });
  assert.deepEqual(restoreWrites('darwin', true, keeps.read), [
    { key: 'NSQuitAlwaysKeepsWindows', value: false },
  ]);
});

test('text other than "1" or "0" counts as not so', () => {
  const read = (key: string) =>
    key === 'ApplePersistenceIgnoreState' ? 'YES' : '0';
  assert.deepEqual(restoreWrites('darwin', true, read), [
    { key: 'ApplePersistenceIgnoreState', value: true },
  ]);
});

test('nothing is written when both are already so', () => {
  const defaults = fakeDefaults({
    ApplePersistenceIgnoreState: true,
    NSQuitAlwaysKeepsWindows: false,
  });
  assert.deepEqual(restoreWrites('darwin', true, defaults.read), []);
});

test('nothing is written on another system or in development', () => {
  const defaults = fakeDefaults();
  for (const platform of ['linux', 'win32']) {
    assert.deepEqual(restoreWrites(platform, true, defaults.read), []);
  }
  assert.deepEqual(restoreWrites('darwin', false, defaults.read), []);
});

test('the saved state folder is the one named for the bundle', () => {
  assert.equal(
    savedStateFolder('/Users/someone', BUNDLE_ID),
    '/Users/someone/Library/Saved Application State/app.offlane.desktop.savedState',
  );
});

test('a start writes the defaults once, and the next writes nothing', () => {
  const home = tempHome();
  try {
    const defaults = fakeDefaults();
    turnOffWindowRestore(depsWith(defaults, home).deps);
    assert.deepEqual(defaults.written, [
      ['ApplePersistenceIgnoreState', true],
      ['NSQuitAlwaysKeepsWindows', false],
    ]);
    const next = depsWith(defaults, home);
    turnOffWindowRestore(next.deps);
    assert.equal(defaults.written.length, 2);
    assert.deepEqual(next.lines, []);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('the saved state folder is removed when present', () => {
  const home = tempHome();
  try {
    const folder = savedStateFolder(home, BUNDLE_ID);
    mkdirSync(path.join(folder, 'windows'), { recursive: true });
    // Another app's state is not Offlane's to remove.
    const other = savedStateFolder(home, 'com.example.other');
    mkdirSync(other, { recursive: true });
    const { deps, lines } = depsWith(fakeDefaults(), home);
    turnOffWindowRestore(deps);
    assert.equal(existsSync(folder), false);
    assert.equal(existsSync(other), true);
    assert.ok(lines.some((line) => line.startsWith('Removed')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('nothing is removed when there is no saved state', () => {
  const home = tempHome();
  try {
    const removed: string[] = [];
    const { deps } = depsWith(fakeDefaults(), home, {
      remove: (folder) => removed.push(folder),
    });
    turnOffWindowRestore(deps);
    assert.deepEqual(removed, []);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('nothing is written or removed on another system or in development', () => {
  const home = tempHome();
  try {
    const folder = savedStateFolder(home, BUNDLE_ID);
    for (const more of [{ platform: 'linux' }, { packaged: false }]) {
      mkdirSync(folder, { recursive: true });
      const defaults = fakeDefaults();
      turnOffWindowRestore(depsWith(defaults, home, more).deps);
      assert.deepEqual(defaults.written, []);
      assert.equal(existsSync(folder), true);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('a failure to write or remove is written down and doesn’t stop the start', () => {
  const home = tempHome();
  try {
    const folder = savedStateFolder(home, BUNDLE_ID);
    mkdirSync(folder, { recursive: true });
    const { deps, lines } = depsWith(
      fakeDefaults({}, { failWrite: true }),
      home,
      {
        remove: () => {
          throw new Error('busy');
        },
      },
    );
    assert.doesNotThrow(() => turnOffWindowRestore(deps));
    assert.equal(
      lines.filter((line) => line.includes("couldn't set")).length,
      2,
    );
    assert.ok(lines.some((line) => line.includes("couldn't remove")));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('a failure to read still removes the saved state', () => {
  const home = tempHome();
  try {
    const folder = savedStateFolder(home, BUNDLE_ID);
    mkdirSync(folder, { recursive: true });
    const defaults = fakeDefaults({}, { failRead: true });
    const { deps, lines } = depsWith(defaults, home);
    assert.doesNotThrow(() => turnOffWindowRestore(deps));
    assert.deepEqual(defaults.written, []);
    assert.equal(existsSync(folder), false);
    assert.ok(lines.some((line) => line.includes("couldn't read")));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
