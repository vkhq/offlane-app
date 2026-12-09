// SPDX-License-Identifier: GPL-3.0-or-later
// How `npm run dev` names its Electron app "Offlane Dev": what it reads and
// writes with plutil, that it signs once and only after the writes, that it
// registers the bundle again last, and that a failure is one line and never
// stops the run. Nothing here touches a real bundle: plutil, codesign and
// lsregister are fakes.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DEV_NAME, nameDevApp } from '../../../scripts/dev-name.mjs';

const BUNDLE = '/dev/app/node_modules/electron/dist/Electron.app';
const PLIST = `${BUNDLE}/Contents/Info.plist`;
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

/** A fake plutil, codesign and lsregister over a plist held in memory,
 *  recording each call, and failing the programs named in `broken`. */
function fakeBundle(keys: Record<string, string>, broken: string[] = []) {
  const plist = { ...keys };
  const calls: string[][] = [];
  const lines: string[] = [];
  const run = (command: string, args: string[]) => {
    calls.push([command, ...args]);
    if (broken.includes(command)) throw new Error(`${command} failed`);
    if (command === 'plutil' && args[0] === '-extract') {
      assert.equal(args.at(-1), PLIST);
      if (!(args[1] in plist)) throw new Error('No value at that key path.');
      return `${plist[args[1]]}\n`;
    }
    if (command === 'plutil' && args[0] === '-replace') {
      assert.deepEqual(args.slice(2), ['-string', DEV_NAME, PLIST]);
      plist[args[1]] = args[3];
      return '';
    }
    if (command === 'codesign') return '';
    if (command === LSREGISTER) return '';
    throw new Error(`Unexpected program ${command}`);
  };
  const say = (line: string) => lines.push(line);
  return { plist, calls, lines, run, say };
}

const writes = (calls: string[][]) =>
  calls.filter((call) => call[0] === 'plutil' && call[1] === '-replace');
const signs = (calls: string[][]) =>
  calls.filter((call) => call[0] === 'codesign');
const registers = (calls: string[][]) =>
  calls.filter((call) => call[0] === LSREGISTER);

describe('naming the dev app', () => {
  test('an app already named is not written, signed or registered', () => {
    const fake = fakeBundle({
      CFBundleName: DEV_NAME,
      CFBundleDisplayName: DEV_NAME,
    });
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'already');
    assert.deepEqual(writes(fake.calls), []);
    assert.deepEqual(signs(fake.calls), []);
    assert.deepEqual(registers(fake.calls), []);
    assert.deepEqual(fake.lines, []);
  });

  test('a stock app gets both keys, is signed once, then registered', () => {
    const fake = fakeBundle({
      CFBundleName: 'Electron',
      CFBundleDisplayName: 'Electron',
    });
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(fake.plist, {
      CFBundleName: DEV_NAME,
      CFBundleDisplayName: DEV_NAME,
    });
    assert.deepEqual(signs(fake.calls), [
      ['codesign', '--force', '--deep', '--sign', '-', BUNDLE],
    ]);
    // The writes come first, then the signature, then the registry.
    const after = fake.calls.filter(
      (call) => !(call[0] === 'plutil' && call[1] === '-extract'),
    );
    assert.deepEqual(
      after.map((call) => call[0]),
      ['plutil', 'plutil', 'codesign', LSREGISTER],
    );
    assert.deepEqual(registers(fake.calls), [[LSREGISTER, '-f', BUNDLE]]);
    assert.equal(fake.calls.at(-1)?.[0], LSREGISTER);
    assert.equal(writes(fake.calls).length, 2);
    assert.equal(fake.lines.length, 1);
    assert.match(fake.lines[0], /Offlane Dev/);
  });

  test('a key the app lacks is added', () => {
    const fake = fakeBundle({ CFBundleName: DEV_NAME });
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.equal(fake.plist.CFBundleDisplayName, DEV_NAME);
    assert.equal(signs(fake.calls).length, 1);
  });

  test('a failing plutil is one line and does not throw', () => {
    const fake = fakeBundle({ CFBundleName: 'Electron' }, ['plutil']);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'failed');
    assert.deepEqual(signs(fake.calls), []);
    assert.equal(fake.lines.length, 1);
    assert.match(fake.lines[0], /keeps the name Electron/);
  });

  test('a failing codesign is one line and does not throw', () => {
    const fake = fakeBundle({ CFBundleName: 'Electron' }, ['codesign']);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'failed');
    assert.deepEqual(registers(fake.calls), []);
    assert.equal(fake.lines.length, 1);
    assert.match(fake.lines[0], /keeps the name Electron/);
  });

  test('a failing lsregister still names the app, in one line', () => {
    const fake = fakeBundle({ CFBundleName: 'Electron' }, [LSREGISTER]);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.equal(fake.plist.CFBundleName, DEV_NAME);
    assert.equal(signs(fake.calls).length, 1);
    assert.equal(registers(fake.calls).length, 1);
    assert.equal(fake.lines.length, 1);
    assert.match(fake.lines[0], /Dock may show the old name/);
  });

  test('off macOS nothing is run', () => {
    const fake = fakeBundle({ CFBundleName: 'Electron' });
    const result = nameDevApp({ bundle: BUNDLE, platform: 'linux', ...fake });
    assert.equal(result, 'skipped');
    assert.deepEqual(fake.calls, []);
    assert.deepEqual(fake.lines, []);
  });
});
