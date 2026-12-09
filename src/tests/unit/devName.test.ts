// SPDX-License-Identifier: GPL-3.0-or-later
// How `npm run dev` names its Electron app "Offlane Dev": that the plain
// names in Info.plist stay the folder's name, that the bundle says it has a
// localized name and each language folder gets the strings file, that it
// the bundle's icon becomes the grey dev icon, that it signs once and only
// after the writes, that it registers the bundle again last, and that a
// failure is one line and never stops the run. Before naming, the electron
// package is required so that it unpacks the app, and a failed download is
// one line too. Nothing here touches a real bundle or downloads Electron:
// plutil, codesign, lsregister, the files and the require are fakes.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  DEV_NAME,
  STRINGS,
  nameDevApp,
  prepareDevApp,
} from '../../../scripts/dev-name.mjs';

const BUNDLE = '/dev/app/node_modules/electron/dist/Electron.app';
const PLIST = `${BUNDLE}/Contents/Info.plist`;
const RESOURCES = `${BUNDLE}/Contents/Resources`;
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
const LPROJ = ['en.lproj', 'de.lproj', 'en_GB.lproj'];
const stringsPath = (folder: string) =>
  `${RESOURCES}/${folder}/InfoPlist.strings`;
const ICON = '/dev/app/assets/brand/icon-dev.icns';
const BUNDLE_ICON = `${RESOURCES}/electron.icns`;
const GREY = Buffer.from('icns grey');
const ELECTRON = Buffer.from('icns electron');

const STOCK = {
  CFBundleName: 'Electron',
  CFBundleDisplayName: 'Electron',
  CFBundleIconFile: 'electron.icns',
};

/** A fake plutil, codesign, lsregister and file system over a plist and
 *  files held in memory, recording each call in order, and failing what is
 *  named in `broken` (a program, or 'read', 'write', 'list', 'readBytes' or
 *  'copy'). The grey icon is there, and the bundle's is Electron's, unless
 *  `icons` says otherwise. */
function fakeBundle(
  keys: Record<string, string>,
  files: Record<string, string> = {},
  broken: string[] = [],
  icons: Record<string, Buffer> = { [ICON]: GREY, [BUNDLE_ICON]: ELECTRON },
) {
  const plist = { ...keys };
  const disk = { ...files };
  const bytes = { ...icons };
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
      assert.equal(args.at(-1), PLIST);
      if (args[2] === '-string') plist[args[1]] = args[3];
      else if (args[2] === '-bool' && args[3] === 'YES')
        plist[args[1]] = 'true';
      else throw new Error(`Unexpected plutil arguments ${args.join(' ')}`);
      return '';
    }
    if (command === 'codesign') return '';
    if (command === LSREGISTER) return '';
    throw new Error(`Unexpected program ${command}`);
  };
  const read = (file: string) => {
    if (broken.includes('read')) throw new Error('read failed');
    if (!(file in disk)) throw new Error('ENOENT');
    return disk[file];
  };
  const write = (file: string, text: string) => {
    calls.push(['write', file]);
    if (broken.includes('write')) throw new Error('write failed');
    disk[file] = text;
  };
  const readBytes = (file: string) => {
    if (broken.includes('readBytes')) throw new Error('read failed');
    if (!(file in bytes)) throw new Error('ENOENT');
    return bytes[file];
  };
  const copy = (from: string, to: string) => {
    calls.push(['copy', to]);
    if (broken.includes('copy')) throw new Error('copy failed');
    if (!(from in bytes)) throw new Error('ENOENT');
    bytes[to] = bytes[from];
  };
  const list = (dir: string) => {
    if (broken.includes('list')) throw new Error('list failed');
    assert.equal(dir, RESOURCES);
    return [...LPROJ, 'default_app.asar', 'electron.icns'];
  };
  const say = (line: string) => lines.push(line);
  return {
    plist,
    disk,
    bytes,
    calls,
    lines,
    run,
    read,
    write,
    list,
    readBytes,
    copy,
    say,
    icon: ICON,
  };
}

/** Everything named, with the bundle's icon as `icon`. */
const named = (icon = GREY) =>
  fakeBundle(
    { ...STOCK, LSHasLocalizedDisplayName: 'true' },
    Object.fromEntries(LPROJ.map((folder) => [stringsPath(folder), STRINGS])),
    [],
    { [ICON]: GREY, [BUNDLE_ICON]: icon },
  );

/** Every call but the plist reads, as program or 'write' and its target. */
const actions = (calls: string[][]) =>
  calls
    .filter((call) => !(call[0] === 'plutil' && call[1] === '-extract'))
    .map((call) =>
      call[0] === 'plutil' ? `plutil ${call[2]}` : `${call[0]} ${call.at(-1)}`,
    );

describe('naming the dev app', () => {
  test('the strings file names the app in both keys', () => {
    assert.equal(
      STRINGS,
      '"CFBundleDisplayName" = "Offlane Dev";\n"CFBundleName" = "Offlane Dev";\n',
    );
    assert.equal(DEV_NAME, 'Offlane Dev');
  });

  test('an app already named is not written, signed or registered', () => {
    const fake = named();
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'already');
    assert.deepEqual(actions(fake.calls), []);
    assert.deepEqual(fake.lines, []);
  });

  test('a stock app gets the key and the strings files, then is signed and registered', () => {
    const fake = fakeBundle(STOCK);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(fake.plist, {
      ...STOCK,
      LSHasLocalizedDisplayName: 'true',
    });
    assert.deepEqual(
      fake.disk,
      Object.fromEntries(LPROJ.map((folder) => [stringsPath(folder), STRINGS])),
    );
    assert.deepEqual(actions(fake.calls), [
      `plutil LSHasLocalizedDisplayName`,
      ...LPROJ.map((folder) => `write ${stringsPath(folder)}`),
      `copy ${BUNDLE_ICON}`,
      `codesign ${BUNDLE}`,
      `${LSREGISTER} ${BUNDLE}`,
    ]);
    assert.deepEqual(
      fake.calls.filter((call) => call[0] === 'codesign'),
      [['codesign', '--force', '--deep', '--sign', '-', BUNDLE]],
    );
    assert.deepEqual(fake.calls.at(-1), [LSREGISTER, '-f', BUNDLE]);
    assert.deepEqual(fake.lines, [`Named the dev app “${DEV_NAME}”.`]);
  });

  test('an app renamed by the earlier version gets its plain names back', () => {
    const fake = fakeBundle({
      ...STOCK,
      CFBundleName: DEV_NAME,
      CFBundleDisplayName: DEV_NAME,
    });
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(fake.plist, {
      ...STOCK,
      LSHasLocalizedDisplayName: 'true',
    });
    assert.deepEqual(actions(fake.calls).slice(0, 3), [
      'plutil CFBundleName',
      'plutil CFBundleDisplayName',
      'plutil LSHasLocalizedDisplayName',
    ]);
    assert.ok(
      fake.calls.some((call) =>
        ['-replace', 'CFBundleName', '-string', 'Electron', PLIST].every(
          (arg, i) => call[i + 1] === arg,
        ),
      ),
    );
  });

  test('only what differs is written', () => {
    const fake = named();
    fake.disk[stringsPath('de.lproj')] = '"CFBundleName" = "Other";\n';
    delete fake.disk[stringsPath('en_GB.lproj')];
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(actions(fake.calls), [
      `write ${stringsPath('de.lproj')}`,
      `write ${stringsPath('en_GB.lproj')}`,
      `codesign ${BUNDLE}`,
      `${LSREGISTER} ${BUNDLE}`,
    ]);
    assert.equal(fake.disk[stringsPath('de.lproj')], STRINGS);
  });

  test('a strings file that cannot be read is written again', () => {
    const fake = named();
    const result = nameDevApp({
      bundle: BUNDLE,
      platform: 'darwin',
      ...fake,
      read: () => {
        throw new Error('EACCES');
      },
    });
    assert.equal(result, 'named');
    assert.equal(
      actions(fake.calls).filter((action) => action.startsWith('write')).length,
      LPROJ.length,
    );
  });

  test('an Electron icon is replaced by the grey one before signing', () => {
    const fake = named(ELECTRON);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(fake.bytes[BUNDLE_ICON], GREY);
    assert.deepEqual(actions(fake.calls), [
      `copy ${BUNDLE_ICON}`,
      `codesign ${BUNDLE}`,
      `${LSREGISTER} ${BUNDLE}`,
    ]);
  });

  test('a missing bundle icon gets the grey one', () => {
    const fake = named();
    delete fake.bytes[BUNDLE_ICON];
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(fake.bytes[BUNDLE_ICON], GREY);
  });

  test('an icon named without its extension is found with .icns', () => {
    const fake = named(ELECTRON);
    fake.plist.CFBundleIconFile = 'electron';
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.deepEqual(actions(fake.calls)[0], `copy ${BUNDLE_ICON}`);
    assert.deepEqual(fake.bytes[BUNDLE_ICON], GREY);
  });

  test('a missing grey icon is one line, and nothing is changed', () => {
    const fake = named(ELECTRON);
    delete fake.bytes[ICON];
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'failed');
    assert.deepEqual(actions(fake.calls), []);
    assert.deepEqual(fake.bytes[BUNDLE_ICON], ELECTRON);
    assert.equal(fake.lines.length, 1);
    assert.match(fake.lines[0], /keeps the name Electron/);
  });

  test('a bundle that names no icon file is one line, and nothing is changed', () => {
    const fake = named(ELECTRON);
    delete fake.plist.CFBundleIconFile;
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'failed');
    assert.deepEqual(actions(fake.calls), []);
    assert.equal(fake.lines.length, 1);
  });

  for (const broken of [
    'plutil',
    'codesign',
    'write',
    'list',
    'readBytes',
    'copy',
  ]) {
    test(`a failing ${broken} is one line and does not throw`, () => {
      const fake = fakeBundle(STOCK, {}, [broken]);
      const result = nameDevApp({
        bundle: BUNDLE,
        platform: 'darwin',
        ...fake,
      });
      assert.equal(result, 'failed');
      assert.equal(
        fake.calls.filter((call) => call[0] === LSREGISTER).length,
        0,
      );
      if (broken !== 'codesign') {
        assert.equal(
          fake.calls.filter((call) => call[0] === 'codesign').length,
          0,
        );
      }
      assert.equal(fake.lines.length, 1);
      assert.match(fake.lines[0], /keeps the name Electron/);
    });
  }

  test('a failing lsregister still names the app, in one line', () => {
    const fake = fakeBundle(STOCK, {}, [LSREGISTER]);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'darwin', ...fake });
    assert.equal(result, 'named');
    assert.equal(fake.plist.LSHasLocalizedDisplayName, 'true');
    assert.equal(fake.calls.filter((call) => call[0] === 'codesign').length, 1);
    assert.equal(fake.calls.filter((call) => call[0] === LSREGISTER).length, 1);
    assert.equal(fake.lines.length, 1);
    assert.match(fake.lines[0], /Dock may show the old name/);
  });

  test('off macOS nothing is run', () => {
    const fake = fakeBundle(STOCK);
    const result = nameDevApp({ bundle: BUNDLE, platform: 'linux', ...fake });
    assert.equal(result, 'skipped');
    assert.deepEqual(fake.calls, []);
    assert.deepEqual(fake.lines, []);
  });
});

describe('installing the dev app before naming it', () => {
  const options = { bundle: BUNDLE, icon: ICON };

  test('the electron package is required before the app is named', () => {
    const calls: string[] = [];
    const lines: string[] = [];
    const result = prepareDevApp({
      ...options,
      load: () => calls.push('load'),
      name: (given) => {
        calls.push('name');
        assert.equal(given.bundle, BUNDLE);
        assert.equal(given.icon, ICON);
        assert.equal(typeof given.say, 'function');
        return 'named';
      },
      say: (line) => lines.push(line),
    });
    assert.equal(result, 'named');
    assert.deepEqual(calls, ['load', 'name']);
    assert.deepEqual(lines, []);
  });

  test('a failed install is one line, and the app is still named', () => {
    const calls: string[] = [];
    const lines: string[] = [];
    const result = prepareDevApp({
      ...options,
      load: () => {
        throw new Error('Electron failed to install correctly.');
      },
      name: () => {
        calls.push('name');
        return 'failed';
      },
      say: (line) => lines.push(line),
    });
    assert.equal(result, 'failed');
    assert.deepEqual(calls, ['name']);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /Electron Forge will try again/);
  });
});
