// SPDX-License-Identifier: GPL-3.0-or-later
// Each launcher window, and each window that is light only, is given an
// appearance of its own, so the app's native look can follow macOS. A
// native part built before that could be done can only make a window dark:
// then the app stays light, and a light window is left to it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  canSetAppearance,
  setWindowAppearance,
  type WindowAppearance,
  type WindowLook,
} from '../../../main/launcher/screen/appearance';

const handle = Buffer.alloc(8);
const window = { getNativeWindowHandle: () => handle };
const mainDir = path.join(import.meta.dirname, '../../../main');

describe('a window’s own appearance', () => {
  test('is set through the native part, light or dark', () => {
    const calls: [Buffer, WindowLook][] = [];
    const native: WindowAppearance = {
      setDark: () => assert.fail('the old way isn’t used'),
      setAppearance: (given, look) => {
        calls.push([given, look]);
        return true;
      },
    };
    assert.equal(canSetAppearance(native), true);
    assert.equal(setWindowAppearance(window, 'light', native), true);
    assert.equal(setWindowAppearance(window, 'dark', native), true);
    assert.deepEqual(calls, [
      [handle, 'light'],
      [handle, 'dark'],
    ]);
  });

  test('falls back to making a window dark with a native part built before it', () => {
    let darkened = 0;
    const older: WindowAppearance = {
      setDark: () => {
        darkened++;
        return true;
      },
    };
    assert.equal(canSetAppearance(older), false);
    assert.equal(setWindowAppearance(window, 'dark', older), true);
    // Light is the app's own then, as the app stays light.
    assert.equal(setWindowAppearance(window, 'light', older), false);
    assert.equal(darkened, 1);
  });

  test('does nothing, and doesn’t throw, without the native part or when it fails', () => {
    assert.equal(canSetAppearance(null), false);
    assert.equal(setWindowAppearance(window, 'dark', null), false);
    const refusing: WindowAppearance = {
      setDark: () => false,
      setAppearance: () => false,
    };
    assert.equal(setWindowAppearance(window, 'light', refusing), false);
    const throwing: WindowAppearance = {
      setDark: () => true,
      setAppearance: () => {
        throw new Error('gone');
      },
    };
    assert.equal(setWindowAppearance(window, 'dark', throwing), false);
  });
});

describe('the app’s native look', () => {
  const index = readFileSync(path.join(mainDir, 'index.ts'), 'utf8');

  test('follows macOS only where each window can have its own', () => {
    assert.match(
      index,
      /const nativeFollowsMac = canSetAppearance\(\);\s*nativeTheme\.themeSource = nativeFollowsMac \? 'system' : 'light';/,
    );
    // The main window's page is told whether its material follows.
    assert.match(index, /materialArg\(nativeFollowsMac\)/);
    // The look asked for at load is told only to the main window's own page.
    assert.match(
      index,
      /ipcMain\.on\(APP_LOOK_IPC\.now, \(event\) => \{\s*event\.returnValue = isUnder\(event\.senderFrame\?\.url \?\? '', pageOrigin\)/,
    );
  });

  test('every launcher window, and every light-only one, is given its look', () => {
    const files = readdirSync(mainDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => ({
        file,
        text: readFileSync(path.join(mainDir, file), 'utf8'),
      }))
      .filter(({ text }) => text.includes('new BrowserWindow('));
    assert.ok(files.length >= 8);
    for (const { file, text } of files) {
      // The main window follows the app's look, which follows macOS.
      if (file === 'index.ts') continue;
      const made = text.split('new BrowserWindow(').length - 1;
      // By itself, or by the launcher's glass, which keeps it to the set
      // in use (see glass.ts).
      const given =
        text.split('setWindowAppearance(').length -
        1 +
        (text.split(/\bdress\(/).length - 1);
      assert.ok(given >= made, `${file}: ${given} of ${made} windows`);
    }
    // No window is only ever made dark, the old way.
    for (const { file, text } of files) {
      assert.doesNotMatch(text, /setDarkAppearance/, file);
    }
  });

  test('the native part offers a window light, dark or the app’s look', () => {
    const source = readFileSync(
      path.join(mainDir, 'launcher/native_modules/window_appearance.mm'),
      'utf8',
    );
    assert.match(source, /"setAppearance"/);
    assert.match(source, /NSAppearanceNameAqua/);
    assert.match(source, /NSAppearanceNameDarkAqua/);
    assert.match(source, /isEqualToString:@"system"/);
  });
});
