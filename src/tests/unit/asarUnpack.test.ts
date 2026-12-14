// SPDX-License-Identifier: GPL-3.0-or-later
// What the packaged app keeps outside its archive. A small tree shaped like
// the packager's build folder is packed with the @electron/asar the packager
// uses, and the pattern Forge gives it once AutoUnpackNativesPlugin has added
// its own, so that an update of asar or of the matching under it can't
// quietly pack sharp, the PDF engine or a native part into the archive,
// where they can't be loaded from. The files are empty: only their names
// are matched.
import assert from 'node:assert/strict';
import {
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

import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
// Not one of the app's own dependencies: the packager's, which it packs
// with. Taking the same copy is the point of the test.
import { createPackageWithOptions, getRawHeader } from '@electron/asar';

import { ASAR_UNPACK } from '../../build/asarUnpack';

const root = path.resolve(__dirname, '..', '..', '..');
const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'asar-unpack-')));
after(() => rmSync(temp, { recursive: true, force: true }));

/** Files that must load from disk in the packaged app. */
const UNPACKED = [
  '.webpack/main/native_modules/quick_look.node',
  '.webpack/main/native_modules/window_appearance.node',
  '.webpack/core/mupdf/mupdf.js',
  '.webpack/core/mupdf/mupdf-wasm.wasm',
  '.webpack/core/fonts/noto-sans-latin-wght-normal.woff2',
  '.webpack/core/native/file_index.node',
  '.webpack/core/native/offlane-helper',
  'node_modules/sharp/package.json',
  'node_modules/sharp/dist/index.cjs',
  'node_modules/@img/colour/index.cjs',
  'node_modules/@img/sharp-darwin-arm64/package.json',
  'node_modules/@img/sharp-darwin-arm64/lib/sharp-darwin-arm64.node',
  'node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.8.17.3.dylib',
  // Any native part, wherever a package keeps it.
  'node_modules/other/build/Release/addon.node',
  // Names that look like glob syntax are still only names.
  '.webpack/core/fonts/a(b)/face.ttf',
  '.webpack/core/fonts/+(x)/face.ttf',
  '.webpack/core/mupdf/!(y)/part.wasm',
];

/** Files that belong in the archive, among them names that only begin like
 *  one of the unpacked folders. */
const PACKED = [
  'package.json',
  '.webpack/main/index.cjs',
  '.webpack/renderer/main_window/index.html',
  '.webpack/renderer/main_window/index.js',
  '.webpack/core/core.js',
  '.webpack/core/pdf-worker.cjs',
  '.webpack/core/characters/en-AU.json',
  '.webpack/core/mupdfx/index.js',
  '.webpack/corex/mupdf/index.js',
  'node_modules/sharpx/index.js',
  'node_modules/@imgx/index.js',
  'node_modules/other/lib/thing.node/index.js',
  'a/b/x',
];

/** The pattern the packager gets, as Forge resolves its config. */
const resolvedPattern = async () => {
  // Only the part of the config the plugin reads.
  const given = {
    packagerConfig: { asar: { unpack: ASAR_UNPACK } },
  } as Parameters<AutoUnpackNativesPlugin['resolveForgeConfig']>[0];
  const config =
    (await new AutoUnpackNativesPlugin({}).resolveForgeConfig(given, given)) ??
    given;
  const asar = config.packagerConfig.asar;
  assert.ok(asar && typeof asar === 'object' && asar.unpack);
  return asar.unpack;
};

type Entry = {
  files?: Record<string, Entry>;
  link?: string;
  unpacked?: boolean;
};

/** Every file and link in the archive's header, with whether it was left
 *  outside. */
const entriesOf = (archive: string) => {
  const found = new Map<string, boolean>();
  const walk = (node: Entry, at: string) => {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const rel = at ? `${at}/${name}` : name;
      if (child.files) walk(child, rel);
      else found.set(rel, child.unpacked === true);
    }
  };
  walk(getRawHeader(archive).header as Entry, '');
  return found;
};

/** Packs the tree as the packager does, from a folder with a space and
 *  parentheses in its path, as a person's own might have. */
const pack = async () => {
  const app = path.join(temp, 'Offlane (build)', 'Contents', 'Resources');
  const src = path.join(app, 'app');
  for (const file of [...UNPACKED, ...PACKED]) {
    mkdirSync(path.dirname(path.join(src, file)), { recursive: true });
    writeFileSync(path.join(src, file), '');
  }
  // libvips is reached through a link, which must be left beside it.
  symlinkSync(
    'libvips-cpp.8.17.3.dylib',
    path.join(
      src,
      'node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.dylib',
    ),
  );
  const archive = path.join(app, 'app.asar');
  await createPackageWithOptions(src, archive, {
    unpack: await resolvedPattern(),
  });
  return archive;
};

describe('what the archive leaves outside', () => {
  test('Forge adds every native part to the pattern given here', async () => {
    assert.equal(
      await resolvedPattern(),
      `{${ASAR_UNPACK},**/{.**,**}/**/*.node}`,
    );
  });

  test('Forge packages with this pattern', () => {
    const forge = readFileSync(path.join(root, 'forge.config.mts'), 'utf8');
    assert.match(forge, /asar: \{ unpack: ASAR_UNPACK \}/);
    assert.match(forge, /new AutoUnpackNativesPlugin\(\{\}\)/);
  });

  test('sharp, the PDF engine, fonts and native parts stay on disk', async () => {
    const archive = await pack();
    const entries = entriesOf(archive);
    const libvips =
      'node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.dylib';
    assert.equal(entries.get(libvips), true, libvips);
    for (const file of UNPACKED) {
      assert.equal(entries.get(file), true, file);
      // Beside the archive, where they are loaded from.
      assert.equal(
        readFileSync(path.join(`${archive}.unpacked`, file), 'utf8'),
        '',
      );
    }
    for (const file of PACKED) assert.equal(entries.get(file), false, file);
    assert.equal(entries.size, UNPACKED.length + PACKED.length + 1);
  });
});
