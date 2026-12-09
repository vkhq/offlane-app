// SPDX-License-Identifier: GPL-3.0-or-later
// Makes the app icons from assets/brand/logo.png and writes them beside it:
//
//   icon.icns  macOS. The logo sits at 824px in a 1024px canvas, as in
//              Apple's icon template, so it matches other apps in the Dock.
//   icon.ico   Windows, 16 to 256px, full size.
//   icon.png   Linux, 512px, full size.
//   icon-macos.png  the padded macOS icon as a PNG, from which the grey
//              icons of the app run from source are made.
//   trayTemplate.png, trayTemplate@2x.png  the logo's white mark in black on
//              transparent, 16pt, for the macOS menu bar.
//   icon-macos-dev.png, icon-dev.icns  icon-macos.png in grey, for the app
//              run from source, so it stands apart from an installed one.
//              Made last, by make-dev-icons.mjs, so they follow the new icon.
//
//   npm run icons
//
// Runs on macOS only: it uses the system's sips and iconutil.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const brand = path.resolve('assets/brand');
const logo = path.join(brand, 'logo.png');
const work = mkdtempSync(path.join(tmpdir(), 'offlane-icons-'));

if (process.platform !== 'darwin') {
  console.error('npm run icons needs macOS (sips and iconutil).');
  process.exit(1);
}

const sips = (...args) => execFileSync('sips', args, { stdio: 'ignore' });

/** The logo scaled to `size` px square, written to `out`. */
const resized = (size, out) => {
  sips(
    '-s',
    'format',
    'png',
    '-z',
    String(size),
    String(size),
    logo,
    '--out',
    out,
  );
  return out;
};

// macOS: the 824px logo centred on a transparent 1024px canvas, then every
// size iconutil expects, made from that.
const body = resized(824, path.join(work, 'body.png'));
const canvas = path.join(work, 'canvas.png');
sips('-p', '1024', '1024', body, '--out', canvas);
copyFileSync(canvas, path.join(brand, 'icon-macos.png'));
const iconset = path.join(work, 'icon.iconset');
execFileSync('mkdir', [iconset]);
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`;
    const out = path.join(iconset, name);
    sips(
      '-z',
      String(size * scale),
      String(size * scale),
      canvas,
      '--out',
      out,
    );
  }
}
execFileSync('iconutil', [
  '-c',
  'icns',
  iconset,
  '-o',
  path.join(brand, 'icon.icns'),
]);

// Windows: an .ico holding PNG images, which Windows Vista and later read.
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map((size) =>
  readFileSync(resized(size, path.join(work, `ico-${size}.png`))),
);
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
const entries = Buffer.alloc(16 * images.length);
let offset = header.length + entries.length;
images.forEach((image, at) => {
  const size = sizes[at];
  const entry = at * 16;
  // 256 is written as 0, as the format requires.
  entries.writeUInt8(size === 256 ? 0 : size, entry);
  entries.writeUInt8(size === 256 ? 0 : size, entry + 1);
  entries.writeUInt8(0, entry + 2);
  entries.writeUInt8(0, entry + 3);
  entries.writeUInt16LE(1, entry + 4);
  entries.writeUInt16LE(32, entry + 6);
  entries.writeUInt32LE(image.length, entry + 8);
  entries.writeUInt32LE(offset, entry + 12);
  offset += image.length;
});
writeFileSync(
  path.join(brand, 'icon.ico'),
  Buffer.concat([header, entries, ...images]),
);

// Linux.
resized(512, path.join(brand, 'icon.png'));

// The menu bar's. The mark is white on the brand colour, whose blue is low,
// so how blue a pixel is says how much of it the mark covers.
const bitmap = path.join(work, 'logo.bmp');
sips('-s', 'format', 'bmp', logo, '--out', bitmap);
const bmp = readFileSync(bitmap);
const pixels = bmp.readUInt32LE(10);
const width = bmp.readInt32LE(18);
const height = Math.abs(bmp.readInt32LE(22));
const bottomUp = bmp.readInt32LE(22) > 0;
const bytes = bmp.readUInt16LE(28) / 8;
const stride = Math.ceil((width * bytes) / 4) * 4;
const blueAt = (x, y) =>
  bmp[pixels + (bottomUp ? height - 1 - y : y) * stride + x * bytes];
// Read just inside the middle of the top edge, clear of the mark.
const ground = blueAt(width >> 1, Math.round(height / 20));
const cover = (x, y) =>
  Math.min(1, Math.max(0, (blueAt(x, y) - ground) / (255 - ground)));
// The mark, without the icon's rounded corners.
const inset = Math.round(width * 0.1);
const box = { left: width, top: height, right: 0, bottom: 0 };
for (let y = inset; y < height - inset; y += 1) {
  for (let x = inset; x < width - inset; x += 1) {
    if (cover(x, y) < 0.5) continue;
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x + 1);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y + 1);
  }
}

/** A PNG chunk: its length, name, data and checksum. */
const chunk = (name, data) => {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
  const ends = Buffer.alloc(8);
  ends.writeUInt32BE(data.length, 0);
  ends.writeUInt32BE(crc32(body), 4);
  return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
};

/** The mark centred in `size` px square, as wide as it goes. */
const trayIcon = (size) => {
  const scale = Math.max(box.right - box.left, box.bottom - box.top) / size;
  const left = (box.left + box.right - size * scale) / 2;
  const top = (box.top + box.bottom - size * scale) / 2;
  // Each row starts with its filter, 0; each pixel is grey 0 and an alpha.
  const rows = Buffer.alloc(size * (1 + size * 2));
  const steps = Math.ceil(scale);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let sum = 0;
      for (let i = 0; i < steps; i += 1) {
        for (let j = 0; j < steps; j += 1) {
          const x = Math.floor(left + (column + (j + 0.5) / steps) * scale);
          const y = Math.floor(top + (row + (i + 0.5) / steps) * scale);
          const inside =
            x >= box.left && x < box.right && y >= box.top && y < box.bottom;
          if (inside) sum += cover(x, y);
        }
      }
      const at = row * (1 + size * 2) + 1 + column * 2;
      rows[at + 1] = Math.round((sum / steps ** 2) * 255);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 4, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};
writeFileSync(path.join(brand, 'trayTemplate.png'), trayIcon(16));
writeFileSync(path.join(brand, 'trayTemplate@2x.png'), trayIcon(32));

rmSync(work, { recursive: true, force: true });
console.log(
  'Wrote assets/brand/icon.icns, icon.ico, icon.png, icon-macos.png and trayTemplate.png.',
);

// The grey icons of the app run from source, from the icon-macos.png just
// written.
execFileSync(
  process.execPath,
  [
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      'make-dev-icons.mjs',
    ),
  ],
  { stdio: 'inherit' },
);
