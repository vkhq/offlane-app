// SPDX-License-Identifier: GPL-3.0-or-later
// Packaging the native launcher: the pin in package.json, a zip whose
// SHA-256 doesn't match refused (fetched or cached), the bundle put at
// Contents/Library/LoginItems/Offlane Launcher.app and nothing else, and how
// it is signed. The zips here are tiny ones made by the test, never the
// real release.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  checkPinned,
  type Extract,
  fetchNativeLauncher,
  inNativeLauncher,
  nativeLauncherOverride,
  nativeLauncherPinOf,
  nativeLauncherSigning,
  type NativeLauncherPin,
  placeNativeLauncher,
  sha256Of,
  teamOf,
  zipNameOf,
  zipUrlOf,
} from '../../build/nativeLauncher';
import { nativeLauncherIn } from '../../main/launcher/screen/nativeLauncher';

const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'launcher-pack-')));
after(() => rmSync(temp, { recursive: true, force: true }));

const hasZip = (() => {
  try {
    execFileSync('zip', ['-v'], { stdio: 'ignore' });
    execFileSync('unzip', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** Unpacks with unzip, which both Linux and macOS have; the packaging
 *  itself uses ditto, which only macOS has. */
const unzipExtract: Extract = (zip, into) =>
  new Promise((resolve, reject) => {
    execFile('unzip', ['-q', zip, '-d', into], (error) =>
      error ? reject(error) : resolve(),
    );
  });

const PLIST = (
  id: string,
  executable = 'Offlane Launcher',
) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${executable}</string>
  <key>CFBundleIdentifier</key><string>${id}</string>
</dict>
</plist>
`;

let made = 0;
/** A zip holding a small bundle, as the release is laid out; the folder
 *  may be changed before it is zipped. */
function makeZip(
  shape: (root: string) => void = () => {},
  id = 'app.offlane.launcher',
): { zip: string; pin: NativeLauncherPin } {
  made += 1;
  const root = path.join(temp, `src-${made}`);
  const contents = path.join(root, 'Offlane Launcher.app', 'Contents');
  mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  writeFileSync(path.join(contents, 'Info.plist'), PLIST(id));
  writeFileSync(path.join(contents, 'MacOS', 'Offlane Launcher'), 'program');
  shape(root);
  const zip = path.join(temp, `launcher-${made}.zip`);
  execFileSync('zip', ['-q', '-r', '-y', zip, '.'], { cwd: root });
  return {
    zip,
    pin: { version: '0.1.0', sha256: sha256Of(readFileSync(zip)) },
  };
}

/** An app being packaged: its Contents folder. */
function appContents(): string {
  made += 1;
  const contents = path.join(temp, `Offlane-${made}.app`, 'Contents');
  mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  return contents;
}

const PIN = { version: '0.1.0', sha256: 'a'.repeat(64) };

describe('the pin', () => {
  test('package.json’s, read', () => {
    const manifest = JSON.parse(
      readFileSync(
        path.join(__dirname, '..', '..', '..', 'package.json'),
        'utf8',
      ),
    );
    const pin = nativeLauncherPinOf(manifest);
    // Whichever release is pinned: its version names the tag and the zip.
    assert.match(pin.version, /^\d+\.\d+\.\d+$/);
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
    assert.equal(
      zipUrlOf(pin),
      `https://github.com/vkhq/offlane-launcher-native-macos/releases/download/v${pin.version}/Offlane-Launcher-${pin.version}.zip`,
    );
  });

  test('one that isn’t whole is refused', () => {
    for (const manifest of [
      null,
      {},
      { nativeLauncher: 'v0.1.0' },
      { nativeLauncher: { version: '0.1.0' } },
      { nativeLauncher: { version: 'latest', sha256: 'a'.repeat(64) } },
      { nativeLauncher: { version: '0.1.0/../x', sha256: 'a'.repeat(64) } },
      { nativeLauncher: { version: '0.1.0', sha256: 'A'.repeat(64) } },
      { nativeLauncher: { version: '0.1.0', sha256: 'a'.repeat(63) } },
    ]) {
      assert.throws(() => nativeLauncherPinOf(manifest), /package\.json/);
    }
  });

  test('bytes that aren’t the pinned zip are refused', () => {
    const bytes = new TextEncoder().encode('zip');
    assert.throws(() => checkPinned(bytes, PIN), /SHA-256 doesn’t match/);
    checkPinned(bytes, { ...PIN, sha256: sha256Of(bytes) });
  });
});

describe('fetching the release', () => {
  const bytes = new TextEncoder().encode('the release');
  const pin = { version: '0.1.0', sha256: sha256Of(bytes) };
  const serving = (body: Uint8Array, status = 200) => {
    const asked: string[] = [];
    const fetchFn = async (url: string) => {
      asked.push(url);
      return {
        ok: status === 200,
        status,
        arrayBuffer: async () => body.slice().buffer as ArrayBuffer,
      };
    };
    return { asked, fetchFn };
  };

  test('fetched once, then taken from the cache', async () => {
    const cache = path.join(temp, 'cache-1');
    const { asked, fetchFn } = serving(bytes);
    const file = await fetchNativeLauncher(pin, cache, fetchFn);
    assert.equal(file, path.join(cache, zipNameOf(pin)));
    assert.deepEqual(readFileSync(file), Buffer.from(bytes));
    await fetchNativeLauncher(pin, cache, fetchFn);
    assert.deepEqual(asked, [zipUrlOf(pin)]);
  });

  test('a download that doesn’t match is refused, and nothing is kept', async () => {
    const cache = path.join(temp, 'cache-2');
    const { fetchFn } = serving(new TextEncoder().encode('swapped'));
    await assert.rejects(
      fetchNativeLauncher(pin, cache, fetchFn),
      /SHA-256 doesn’t match/,
    );
    assert.equal(existsSync(path.join(cache, zipNameOf(pin))), false);
  });

  test('a cached zip that doesn’t match is fetched again', async () => {
    const cache = path.join(temp, 'cache-3');
    mkdirSync(cache);
    writeFileSync(path.join(cache, zipNameOf(pin)), 'tampered');
    const { asked, fetchFn } = serving(bytes);
    const file = await fetchNativeLauncher(pin, cache, fetchFn);
    assert.equal(asked.length, 1);
    assert.deepEqual(readFileSync(file), Buffer.from(bytes));
  });

  test('a release that can’t be fetched stops packaging', async () => {
    const { fetchFn } = serving(bytes, 404);
    await assert.rejects(
      fetchNativeLauncher(pin, path.join(temp, 'cache-4'), fetchFn),
      /couldn’t be fetched \(404\)/,
    );
  });
});

describe(
  'the packaged layout',
  { skip: !hasZip && 'zip and unzip are needed' },
  () => {
    test('the launcher is at Contents/Library/LoginItems/Offlane Launcher.app', async () => {
      const { zip, pin } = makeZip();
      const contents = appContents();
      const placed = await placeNativeLauncher({
        zip,
        pin,
        contents,
        extract: unzipExtract,
      });
      assert.equal(
        placed,
        path.join(contents, 'Library', 'LoginItems', 'Offlane Launcher.app'),
      );
      assert.equal(
        readFileSync(
          path.join(placed, 'Contents', 'MacOS', 'Offlane Launcher'),
          'utf8',
        ),
        'program',
      );
      // Nothing else is left in LoginItems: no half-unpacked folder.
      assert.deepEqual(readdirSync(path.dirname(placed)), [
        'Offlane Launcher.app',
      ]);
      // Where the packaged app finds it again.
      assert.equal(
        nativeLauncherIn(path.join(contents, 'MacOS', 'Offlane'), existsSync),
        placed,
      );
    });

    test('packaging again replaces the one there', async () => {
      const { zip, pin } = makeZip();
      const contents = appContents();
      await placeNativeLauncher({ zip, pin, contents, extract: unzipExtract });
      const placed = await placeNativeLauncher({
        zip,
        pin,
        contents,
        extract: unzipExtract,
      });
      assert.ok(existsSync(path.join(placed, 'Contents', 'Info.plist')));
    });

    test('a zip whose SHA-256 doesn’t match is refused before it is opened', async () => {
      const { zip } = makeZip();
      const contents = appContents();
      let opened = false;
      await assert.rejects(
        placeNativeLauncher({
          zip,
          pin: PIN,
          contents,
          extract: async () => {
            opened = true;
          },
        }),
        /SHA-256 doesn’t match/,
      );
      assert.equal(opened, false);
      assert.equal(existsSync(path.join(contents, 'Library')), false);
    });

    test('a zip holding anything else, another app, or a link is refused', async () => {
      const cases: {
        zip: { zip: string; pin: NativeLauncherPin };
        error: RegExp;
      }[] = [
        {
          zip: makeZip((root) => writeFileSync(path.join(root, 'extra'), 'x')),
          error: /alone/,
        },
        {
          zip: makeZip(undefined, 'com.example.other'),
          error: /doesn’t hold app\.offlane\.launcher/,
        },
        {
          zip: makeZip((root) =>
            rmSync(
              path.join(root, 'Offlane Launcher.app', 'Contents', 'MacOS'),
              {
                recursive: true,
              },
            ),
          ),
          error: /its program/,
        },
        {
          zip: makeZip((root) =>
            // A link inside the bundle: no unzip turns that one into a file.
            symlinkSync(
              'MacOS',
              path.join(root, 'Offlane Launcher.app', 'Contents', 'Resources'),
            ),
          ),
          error: /holds a link/,
        },
      ];
      for (const { zip, error } of cases) {
        const contents = appContents();
        await assert.rejects(
          placeNativeLauncher({ ...zip, contents, extract: unzipExtract }),
          error,
        );
        const loginItems = path.join(contents, 'Library', 'LoginItems');
        // Nothing of it is left to be sealed into the app.
        assert.deepEqual(readdirSync(loginItems), []);
      }
    });
  },
);

describe('signing it', () => {
  const contents = '/out/Offlane-darwin-arm64/Offlane.app/Contents';
  const bundle = `${contents}/Library/LoginItems/Offlane Launcher.app`;

  test('the bundle and its program as the native launcher, for the team', () => {
    for (const file of [bundle, `${bundle}/Contents/MacOS/Offlane Launcher`]) {
      assert.ok(inNativeLauncher(file), file);
      assert.deepEqual(nativeLauncherSigning(file, 'ABCDE12345'), {
        hardenedRuntime: true,
        entitlements: 'build/entitlements.launcher.plist',
        requirements:
          '=designated => identifier "app.offlane.launcher" and anchor apple generic and certificate leaf[subject.OU] = "ABCDE12345"',
      });
    }
  });

  test('nothing else is signed as it', () => {
    for (const file of [
      '/out/Offlane-darwin-arm64/Offlane.app',
      `${contents}/MacOS/Offlane`,
      `${contents}/Frameworks/Offlane Helper.app`,
      `${contents}/Resources/offlane-helper`,
      `${contents}/Library/LoginItems/Offlane Launcher.app2`,
      `${contents}/Library/LoginItems/Other.app`,
      '/elsewhere/Offlane Launcher.app',
    ]) {
      assert.equal(inNativeLauncher(file), false, file);
      assert.equal(nativeLauncherSigning(file, 'ABCDE12345'), null, file);
    }
  });

  test('its entitlements relax nothing', () => {
    const plist = readFileSync(
      path.join(
        __dirname,
        '..',
        '..',
        '..',
        'build',
        'entitlements.launcher.plist',
      ),
      'utf8',
    );
    assert.match(plist, /<dict>\s*<\/dict>/);
  });

  test('the team: given, or from the identity’s name; else packaging stops', () => {
    assert.equal(
      teamOf('Developer ID Application: A B (ABCDE12345)'),
      'ABCDE12345',
    );
    assert.equal(teamOf('0123456789ABCDEF', 'ABCDE12345'), 'ABCDE12345');
    assert.throws(() => teamOf('0123456789ABCDEF'), /APPLE_TEAM_ID/);
    assert.throws(() => teamOf('x', 'not a team'), /APPLE_TEAM_ID/);
  });
});

describe('a native launcher built from a branch', () => {
  const sha256 = 'a'.repeat(64);

  test('none is given unless the build workflow says so', () => {
    assert.equal(nativeLauncherOverride({}), null);
  });

  test('its zip and SHA-256 stand in for the pin', () => {
    assert.deepEqual(
      nativeLauncherOverride({
        OFFLANE_NATIVE_LAUNCHER_ZIP: '/tmp/x/Offlane-Launcher-0.1.3.zip',
        OFFLANE_NATIVE_LAUNCHER_SHA256: sha256.toUpperCase(),
      }),
      {
        zip: '/tmp/x/Offlane-Launcher-0.1.3.zip',
        pin: { version: '0.1.3', sha256 },
      },
    );
  });

  test('half of one, or a zip not named as released, stops packaging', () => {
    assert.throws(() =>
      nativeLauncherOverride({ OFFLANE_NATIVE_LAUNCHER_ZIP: '/tmp/a.zip' }),
    );
    assert.throws(() =>
      nativeLauncherOverride({ OFFLANE_NATIVE_LAUNCHER_SHA256: sha256 }),
    );
    assert.throws(() =>
      nativeLauncherOverride({
        OFFLANE_NATIVE_LAUNCHER_ZIP: '/tmp/launcher.zip',
        OFFLANE_NATIVE_LAUNCHER_SHA256: sha256,
      }),
    );
  });
});
