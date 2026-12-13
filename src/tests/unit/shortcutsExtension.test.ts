// SPDX-License-Identifier: GPL-3.0-or-later
// Packaging the extension for Shortcuts: which built extension is taken,
// the checks it must pass (its identifier, extension point, program and
// version), where it is put, what the packager's signer leaves alone, and
// how it is signed. Then that its Xcode project, entitlements and Swift
// agree with the app: the folders the project builds from, the one sandbox
// rule against the socket the app and core use, and the data folder's
// name. The bundles here are made by the test; nothing is built or signed.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { brand } from 'offlane-core/shared/brand';
import {
  APP_INTENTS_POINT,
  builtShortcutsExtension,
  checkShortcutsExtension,
  inShortcutsExtension,
  placeShortcutsExtension,
  type Run,
  SHORTCUTS_BUILT,
  SHORTCUTS_ENTITLEMENTS,
  SHORTCUTS_EXTENSION_NAME,
  SHORTCUTS_IN_CONTENTS,
  shortcutsIdOf,
  shortcutsSigningArgs,
  signShortcutsExtension,
} from '../../build/shortcutsExtension';
import { coreSocketPath } from '../../main/core/connect';

const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'shortcuts-pack-')));
after(() => rmSync(temp, { recursive: true, force: true }));

const APP_ID = 'app.offlane.desktop';
const VERSION = '1.4.0';

let made = 0;

/** A built extension, as xcodebuild leaves it, with parts changed. */
function builtAppex(
  change: {
    id?: string;
    point?: string;
    program?: string | null;
    version?: string;
  } = {},
): string {
  const folder = path.join(temp, `built-${(made += 1)}`);
  const appex = path.join(folder, SHORTCUTS_EXTENSION_NAME);
  mkdirSync(path.join(appex, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(path.join(appex, 'Contents', 'Resources', 'Metadata.appintents'), {
    recursive: true,
  });
  writeFileSync(
    path.join(appex, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>Offlane Shortcuts</string>
  <key>CFBundleIdentifier</key>
  <string>${change.id ?? `${APP_ID}.shortcuts`}</string>
  <key>CFBundleShortVersionString</key>
  <string>${change.version ?? VERSION}</string>
  <key>EXAppExtensionAttributes</key>
  <dict>
    <key>EXExtensionPointIdentifier</key>
    <string>${change.point ?? APP_INTENTS_POINT}</string>
  </dict>
</dict>
</plist>
`,
  );
  if (change.program !== null) {
    writeFileSync(
      path.join(
        appex,
        'Contents',
        'MacOS',
        change.program ?? 'Offlane Shortcuts',
      ),
      'program',
    );
  }
  return appex;
}

describe('which built extension is packaged', () => {
  test('the one named, or the one in the usual place', async () => {
    const appex = builtAppex();
    assert.equal(
      await builtShortcutsExtension({ OFFLANE_SHORTCUTS_APPEX: appex }),
      appex,
    );
    assert.equal(await builtShortcutsExtension({}, appex), appex);
  });

  test('none built: the app is packaged without it', async () => {
    assert.equal(
      await builtShortcutsExtension({}, path.join(temp, 'missing.appex')),
      null,
    );
    assert.equal(
      await builtShortcutsExtension(
        { OFFLANE_SHORTCUTS_APPEX: ' ' },
        path.join(temp, 'none'),
      ),
      null,
    );
  });

  test('one named that isn’t there, or isn’t the extension, stops packaging', async () => {
    await assert.rejects(
      builtShortcutsExtension({
        OFFLANE_SHORTCUTS_APPEX: path.join(temp, SHORTCUTS_EXTENSION_NAME),
      }),
      /doesn’t name a built/,
    );
    const other = path.join(temp, 'Other.appex');
    mkdirSync(other);
    await assert.rejects(
      builtShortcutsExtension({ OFFLANE_SHORTCUTS_APPEX: other }),
      /doesn’t name a built/,
    );
  });

  test('its usual place is where the build script leaves it', () => {
    const script = readFileSync('scripts/build-shortcuts.sh', 'utf8');
    assert.match(script, /out\/shortcuts/);
    assert.equal(
      SHORTCUTS_BUILT,
      path.join(
        'out',
        'shortcuts',
        'build',
        'Release',
        SHORTCUTS_EXTENSION_NAME,
      ),
    );
  });
});

describe('the built extension is checked', () => {
  test('Offlane’s, for this app and this version, passes', async () => {
    await checkShortcutsExtension(builtAppex(), APP_ID, VERSION);
  });

  const refusals: [string, Parameters<typeof builtAppex>[0], RegExp][] = [
    [
      'another identifier',
      { id: 'app.other.shortcuts' },
      /isn’t app\.offlane\.desktop\.shortcuts/,
    ],
    ['the app’s own identifier', { id: APP_ID }, /isn’t/],
    [
      'another extension point',
      { point: 'com.apple.widgetkit-extension' },
      /no actions/,
    ],
    ['no program', { program: null }, /doesn’t hold its program/],
    [
      'a program of another name',
      { program: 'Other' },
      /doesn’t hold its program/,
    ],
    ['another version', { version: '1.3.9' }, /built for 1\.3\.9, not 1\.4\.0/],
  ];
  for (const [what, change, words] of refusals) {
    test(`${what} is refused`, async () => {
      await assert.rejects(
        checkShortcutsExtension(builtAppex(change), APP_ID, VERSION),
        words,
      );
    });
  }

  test('one without an Info.plist is refused', async () => {
    const appex = builtAppex();
    rmSync(path.join(appex, 'Contents', 'Info.plist'));
    await assert.rejects(
      checkShortcutsExtension(appex, APP_ID, VERSION),
      /isn’t/,
    );
  });

  test('one holding a link is refused', async () => {
    const appex = builtAppex();
    symlinkSync('/etc', path.join(appex, 'Contents', 'Resources', 'outside'));
    await assert.rejects(
      checkShortcutsExtension(appex, APP_ID, VERSION),
      /holds a link \(outside\)/,
    );
  });
});

describe('placing it in the app', () => {
  test('it goes in Contents/Extensions, replacing one there before', async () => {
    const contents = path.join(temp, 'Offlane.app', 'Contents');
    const old = path.join(contents, 'Extensions', SHORTCUTS_EXTENSION_NAME);
    mkdirSync(path.join(old, 'Contents'), { recursive: true });
    writeFileSync(path.join(old, 'Contents', 'stale'), 'x');
    const placed = await placeShortcutsExtension({
      appex: builtAppex(),
      contents,
      appId: APP_ID,
      version: VERSION,
    });
    assert.equal(placed, path.join(contents, SHORTCUTS_IN_CONTENTS));
    assert.equal(placed, old);
    assert.ok(
      existsSync(path.join(placed, 'Contents', 'MacOS', 'Offlane Shortcuts')),
    );
    assert.ok(!existsSync(path.join(placed, 'Contents', 'stale')));
  });

  test('one that fails its checks is never put there', async () => {
    const contents = path.join(temp, 'Refused.app', 'Contents');
    await assert.rejects(
      placeShortcutsExtension({
        appex: builtAppex({ version: '0.0.0' }),
        contents,
        appId: APP_ID,
        version: VERSION,
      }),
    );
    assert.ok(!existsSync(path.join(contents, 'Extensions')));
  });
});

describe('signing it', () => {
  const appex = '/x/Offlane.app/Contents/Extensions/Offlane Shortcuts.appex';

  test('the packager’s signer leaves it and everything in it alone', () => {
    assert.ok(inShortcutsExtension(appex));
    assert.ok(
      inShortcutsExtension(`${appex}/Contents/MacOS/Offlane Shortcuts`),
    );
    assert.ok(!inShortcutsExtension('/x/Offlane.app/Contents/MacOS/Offlane'));
    assert.ok(
      !inShortcutsExtension('/x/Offlane.app/Contents/Extensions/Other.appex'),
    );
    assert.ok(!inShortcutsExtension(`${appex}-copy`));
  });

  test('it is signed whole, as the app, with the requirement the core names', async () => {
    const ran: [string, readonly string[]][] = [];
    const run: Run = async (program, args) => {
      ran.push([program, args]);
    };
    await signShortcutsExtension(
      {
        appex,
        identity: 'Developer ID Application: Someone (ABCDE12345)',
        team: 'ABCDE12345',
        appId: APP_ID,
      },
      run,
    );
    assert.deepEqual(ran, [
      [
        '/usr/bin/codesign',
        [
          '--force',
          '--sign',
          'Developer ID Application: Someone (ABCDE12345)',
          '--options',
          'runtime',
          '--timestamp',
          '--entitlements',
          SHORTCUTS_ENTITLEMENTS,
          '-r=designated => identifier "app.offlane.desktop.shortcuts" and anchor apple generic and certificate leaf[subject.OU] = "ABCDE12345"',
          appex,
        ],
      ],
    ]);
  });

  test('a signing that fails stops packaging', async () => {
    await assert.rejects(
      signShortcutsExtension(
        { appex, identity: 'x', team: 'ABCDE12345', appId: APP_ID },
        async () => {
          throw new Error('codesign failed');
        },
      ),
      /codesign failed/,
    );
  });

  test('its identifier is the app’s with .shortcuts after it', () => {
    assert.equal(
      shortcutsIdOf(brand.appBundleId),
      `${brand.appBundleId}.shortcuts`,
    );
    assert.ok(
      shortcutsSigningArgs({
        appex,
        identity: 'x',
        team: 'T',
        appId: brand.appBundleId,
      }).some((arg) =>
        arg.includes(`identifier "${brand.appBundleId}.shortcuts"`),
      ),
    );
  });
});

/** Reads an old-style (OpenStep) property list, as Xcode writes its
 *  project files: enough of it to look the project over. */
function readOpenStep(text: string): unknown {
  let at = 0;
  const skip = () => {
    for (;;) {
      while (at < text.length && /\s/.test(text[at])) at += 1;
      if (text.startsWith('//', at)) {
        at = text.indexOf('\n', at);
        if (at < 0) at = text.length;
      } else if (text.startsWith('/*', at)) {
        const end = text.indexOf('*/', at + 2);
        assert.ok(end >= 0, 'an unclosed comment');
        at = end + 2;
      } else return;
    }
  };
  const value = (): unknown => {
    skip();
    const c = text[at];
    if (c === '{') {
      at += 1;
      const dict: Record<string, unknown> = {};
      for (;;) {
        skip();
        if (text[at] === '}') {
          at += 1;
          return dict;
        }
        const key = value();
        assert.equal(typeof key, 'string', `a key at ${at}`);
        skip();
        assert.equal(text[at], '=', `= expected at ${at}`);
        at += 1;
        dict[key as string] = value();
        skip();
        assert.equal(text[at], ';', `; expected at ${at}`);
        at += 1;
      }
    }
    if (c === '(') {
      at += 1;
      const list: unknown[] = [];
      for (;;) {
        skip();
        if (text[at] === ')') {
          at += 1;
          return list;
        }
        list.push(value());
        skip();
        if (text[at] === ',') at += 1;
        else assert.equal(text[at], ')', `, or ) expected at ${at}`);
      }
    }
    if (c === '"') {
      let out = '';
      at += 1;
      while (text[at] !== '"') {
        assert.ok(at < text.length, 'an unclosed string');
        if (text[at] === '\\') at += 1;
        out += text[at];
        at += 1;
      }
      at += 1;
      return out;
    }
    const word = /^[A-Za-z0-9_$./:-]+/.exec(text.slice(at))?.[0];
    assert.ok(word, `a value expected at ${at}`);
    at += word.length;
    return word;
  };
  const parsed = value();
  skip();
  assert.equal(at, text.length, 'nothing after the project');
  return parsed;
}

describe('the extension’s project, entitlements and Swift agree with the app', () => {
  const root = path.join('native', 'shortcuts');
  type Objects = Record<string, Record<string, unknown>>;
  const project = readOpenStep(
    readFileSync(
      path.join(root, 'OfflaneShortcuts.xcodeproj', 'project.pbxproj'),
      'utf8',
    ),
  ) as { objects: Objects; rootObject: string };
  const { objects } = project;
  const ofType = (isa: string) =>
    Object.entries(objects).filter(([, object]) => object.isa === isa);

  test('every object the project names is in it', () => {
    const ids = new Set(Object.keys(objects));
    const named: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === 'string' && /^[0-9A-F]{24}$/.test(value))
        named.push(value);
      else if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object')
        Object.values(value).forEach(walk);
    };
    walk(objects);
    walk(project.rootObject);
    for (const id of named)
      assert.ok(ids.has(id), `${id} is named but not there`);
  });

  test('its one target makes the extension from Kit and Extension', () => {
    const targets = ofType('PBXNativeTarget');
    assert.equal(targets.length, 1);
    const [, target] = targets[0];
    assert.equal(
      target.productType,
      'com.apple.product-type.extensionkit-extension',
    );
    assert.equal(target.name, 'Offlane Shortcuts');
    const folders = (target.fileSystemSynchronizedGroups as string[]).map(
      (id) => objects[id].path,
    );
    assert.deepEqual(folders, ['Kit', 'Extension']);
    for (const folder of folders) {
      assert.ok(
        existsSync(path.join(root, folder as string)),
        `${folder} is there`,
      );
    }
  });

  test('its settings name the files that are there and sign it ad hoc', () => {
    const [[, release]] = ofType('XCBuildConfiguration').filter(
      ([, config]) =>
        (config.buildSettings as Record<string, unknown>).PRODUCT_NAME !==
        undefined,
    );
    const settings = release.buildSettings as Record<string, unknown>;
    assert.equal(settings.PRODUCT_NAME, 'Offlane Shortcuts');
    assert.equal(
      settings.PRODUCT_BUNDLE_IDENTIFIER,
      `${brand.appBundleId}.shortcuts`,
    );
    assert.equal(settings.CODE_SIGN_IDENTITY, '-');
    assert.equal(settings.ENABLE_HARDENED_RUNTIME, 'YES');
    assert.ok(existsSync(path.join(root, settings.INFOPLIST_FILE as string)));
    assert.equal(
      path.normalize(
        path.join(root, settings.CODE_SIGN_ENTITLEMENTS as string),
      ),
      path.normalize(SHORTCUTS_ENTITLEMENTS),
    );
  });

  test('its Info.plist names the extension point Shortcuts reads', () => {
    const plist = readFileSync(
      path.join(root, 'Support', 'Info.plist'),
      'utf8',
    );
    assert.match(
      plist,
      new RegExp(
        `<key>EXExtensionPointIdentifier</key>\\s*<string>${APP_INTENTS_POINT.replaceAll('.', '\\.')}</string>`,
      ),
    );
  });

  const entitlements = readFileSync(SHORTCUTS_ENTITLEMENTS, 'utf8');
  const rule =
    /<key>com\.apple\.security\.temporary-exception\.sbpl<\/key>\s*<string>([^<]*)<\/string>/.exec(
      entitlements,
    )?.[1];

  test('it is sandboxed, with one rule and no other exception', () => {
    assert.match(
      entitlements,
      /<key>com\.apple\.security\.app-sandbox<\/key>\s*<true\/>/,
    );
    const keys = [...entitlements.matchAll(/<key>([^<]+)<\/key>/g)].map(
      (m) => m[1],
    );
    assert.deepEqual(keys, [
      'com.apple.security.app-sandbox',
      'com.apple.security.temporary-exception.sbpl',
    ]);
    assert.ok(rule);
    assert.equal(rule.match(/\(allow /g)?.length, 1, 'one rule');
    assert.match(
      rule,
      /^\(allow network-outbound \(remote unix-socket \(path-regex #"[^"]+"\)\)\)$/,
    );
  });

  test('its rule reaches the socket the app and core use, and nothing else', () => {
    const pattern = new RegExp(/#"([^"]+)"/.exec(rule ?? '')?.[1] ?? '$^');
    const userData = path.join(
      '/Users/sam/Library/Application Support',
      brand.productName,
    );
    const socket = coreSocketPath(userData, '/var/folders/x/T', 501);
    assert.ok(socket);
    assert.ok(pattern.test(socket), socket);
    for (const other of [
      `${socket}.other`,
      '/Users/sam/Library/Application Support/Other/run/core.sock',
      `${userData}/run/other.sock`,
      `${userData}/core.sock`,
      'Library/Application Support/Offlane/run/core.sock',
    ]) {
      assert.ok(!pattern.test(other), other);
    }
  });

  test('the Swift looks for the socket in the app’s data folder', () => {
    const place = readFileSync(
      path.join(root, 'Kit', 'SocketPlace.swift'),
      'utf8',
    );
    assert.match(
      place,
      new RegExp(`public let dataFolderName = "${brand.productName}"`),
    );
    assert.match(place, /public let maxSocketPathBytes = 103\b/);
  });
});
