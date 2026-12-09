// SPDX-License-Identifier: GPL-3.0-or-later
// Makes the grey icons of the app run from source, so it is easy to tell
// apart from an installed Offlane in the Dock, and writes them beside the
// others in assets/brand:
//
//   icon-macos-dev.png  icon-macos.png in grey, for the Dock while the dev
//                       app runs (src/main/index.ts sets it).
//   icon-dev.icns       the same grey icon at every size, which `npm run dev`
//                       puts in the Electron bundle it starts, for Finder and
//                       the Dock before the app sets its icon.
//
//   npm run icons:dev   (npm run icons runs it too, at its end)
//
// Runs on any platform: sharp reads and writes the pictures, and the .icns
// is put together here rather than by iconutil.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const brand = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'assets',
  'brand',
);
const source = path.join(brand, 'icon-macos.png');
const greyPng = path.join(brand, 'icon-macos-dev.png');
const greyIcns = path.join(brand, 'icon-dev.icns');

/** The .icns entries written, each a PNG of this many pixels square. */
const ICNS_ENTRIES = [
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
];

/** An sRGB value from 0 to 255 in linear light, from 0 to 1. */
const toLinear = (value) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** A linear light value from 0 to 1 as an sRGB value from 0 to 255. */
const toSrgb = (value) => {
  const v =
    value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};

// Each sRGB value's share of luminance, looked up rather than worked out
// for each of the million pixels.
const linear = Array.from({ length: 256 }, (_, value) => toLinear(value));

/** The icon's RGBA pixels with each colour turned to its luminance (sRGB's
 *  weights, in linear light), and its alpha left as it is. */
async function greyPixels(file) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let at = 0; at < data.length; at += 4) {
    const grey = toSrgb(
      0.2126 * linear[data[at]] +
        0.7152 * linear[data[at + 1]] +
        0.0722 * linear[data[at + 2]],
    );
    data[at] = grey;
    data[at + 1] = grey;
    data[at + 2] = grey;
  }
  return { data, width: info.width, height: info.height };
}

/** An .icns file: its type and whole length, then each entry's type, length
 *  (with its own eight bytes) and PNG, all lengths big-endian. */
function icns(entries) {
  const parts = entries.map(([type, png]) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'latin1');
  head.writeUInt32BE(8 + parts.reduce((sum, part) => sum + part.length, 0), 4);
  return Buffer.concat([head, ...parts]);
}

const { data, width, height } = await greyPixels(readFileSync(source));
const raw = { raw: { width, height, channels: 4 } };
const png = await sharp(data, raw).png({ compressionLevel: 9 }).toBuffer();
writeFileSync(greyPng, png);

// Every size is made from the full grey icon; resizing treats the three
// equal channels alike, so each stays grey.
const sized = await Promise.all(
  ICNS_ENTRIES.map(async ([type, size]) => [
    type,
    size === width
      ? png
      : await sharp(data, raw)
          .resize(size, size, { kernel: 'lanczos3' })
          .png({ compressionLevel: 9 })
          .toBuffer(),
  ]),
);
writeFileSync(greyIcns, icns(sized));

console.log('Wrote assets/brand/icon-macos-dev.png and icon-dev.icns.');
