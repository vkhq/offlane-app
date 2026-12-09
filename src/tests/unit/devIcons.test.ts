// SPDX-License-Identifier: GPL-3.0-or-later
// The grey icons of the app run from source, as committed: that the .icns
// is laid out as macOS reads it and holds every size, and that both it and
// the PNG are grey wherever they show, with the PNG keeping the shape of the
// real icon.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import sharp from 'sharp';

const brand = path.resolve(__dirname, '..', '..', '..', 'assets', 'brand');
const PNG_SIGNATURE = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');

/** Each .icns entry and the pixels its PNG must be, square. */
const ENTRIES: [string, number][] = [
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
];

/** A picture's RGBA pixels, whatever channels its file holds. */
async function rgba(file: Buffer) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  return { data, width: info.width, height: info.height };
}

/** How many pixels that show are not grey. */
function colouredPixels(data: Buffer) {
  let count = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] === 0) continue;
    if (data[at] !== data[at + 1] || data[at + 1] !== data[at + 2]) count += 1;
  }
  return count;
}

describe('the grey dev icons', () => {
  test('icon-dev.icns holds every size as a grey PNG', async () => {
    const file = readFileSync(path.join(brand, 'icon-dev.icns'));
    assert.equal(file.toString('latin1', 0, 4), 'icns');
    assert.equal(file.readUInt32BE(4), file.length);
    const found = new Map<string, Buffer>();
    for (let at = 8; at < file.length; ) {
      assert.ok(at + 8 <= file.length, 'an entry runs past the end');
      const type = file.toString('latin1', at, at + 4);
      const length = file.readUInt32BE(at + 4);
      assert.ok(length > 8 && at + length <= file.length, `${type} length`);
      found.set(type, file.subarray(at + 8, at + length));
      at += length;
    }
    for (const [type, size] of ENTRIES) {
      const png = found.get(type);
      assert.ok(png, `${type} is missing`);
      assert.deepEqual(png.subarray(0, 8), PNG_SIGNATURE, `${type} signature`);
      const { data, width, height } = await rgba(png);
      assert.deepEqual([width, height], [size, size], `${type} size`);
      assert.equal(colouredPixels(data), 0, `${type} is not grey`);
    }
  });

  test('icon-macos-dev.png is the real icon in grey', async () => {
    const grey = await rgba(
      readFileSync(path.join(brand, 'icon-macos-dev.png')),
    );
    const real = await rgba(readFileSync(path.join(brand, 'icon-macos.png')));
    assert.deepEqual([grey.width, grey.height], [1024, 1024]);
    assert.equal(colouredPixels(grey.data), 0);
    assert.ok(
      colouredPixels(real.data) > 0,
      'the real icon should have colour',
    );
    let alphaDiffers = 0;
    for (let at = 3; at < grey.data.length; at += 4) {
      if (grey.data[at] !== real.data[at]) alphaDiffers += 1;
    }
    assert.equal(alphaDiffers, 0);
  });
});
