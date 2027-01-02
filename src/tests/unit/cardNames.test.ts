// SPDX-License-Identifier: GPL-3.0-or-later
// Whether the name on a Home card reads over its picture: on every banner
// there is, at every size a card can be.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import sharp from 'sharp';

describe('a card’s name', () => {
  const screen = readFileSync(
    path.join(import.meta.dirname, '../../renderer/components/HomePage.tsx'),
    'utf8',
  );
  /** The shade behind the words, by the least card width it is for. */
  const shades = [
    ...screen.matchAll(/(?:@min-\[(\d+)px\]:)?\[--words-shade:([\d.]+)\]/g),
  ].map(([, from, strength]) => ({
    from: Number(from ?? 0),
    strength: Number(strength),
  }));
  const light = (value: number) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  };
  // Up from the card's bottom: 20px, three lines of description with 4px
  // over them, then the name's line.
  const nameFrom = 20 + 49.5 + 4;
  const nameTo = nameFrom + 17.5;

  // The narrowest card, at the smallest window, the widest, and each side of
  // where the shade changes.
  const widths = [
    113,
    206,
    ...shades.flatMap(({ from }) => (from ? [from - 1, from] : [])),
  ];
  for (const width of widths) {
    test(`reads at 4.5:1 on every banner, ${width}px wide`, async () => {
      assert.ok(shades.length > 0);
      const { strength } = shades.findLast(({ from }) => from <= width)!;
      const banners = globSync(
        path.join(import.meta.dirname, '../../tools/*/*/banner.webp'),
      );
      assert.ok(banners.length > 0);
      for (const file of banners) {
        const pixels = await sharp(file)
          .resize(width, width)
          .removeAlpha()
          .raw()
          .toBuffer();
        let most = 0;
        const top = Math.floor(width - nameTo);
        const bottom = Math.ceil(width - nameFrom);
        for (let y = top; y < bottom; y++) {
          for (let x = 20; x < width - 20; x++) {
            const at = (y * width + x) * 3;
            const [red, green, blue] = [0, 1, 2].map((part) =>
              light(pixels[at + part]! * (1 - strength)),
            );
            most = Math.max(
              most,
              0.2126 * red! + 0.7152 * green! + 0.0722 * blue!,
            );
          }
        }
        const contrast = 1.05 / (most + 0.05);
        assert.ok(contrast >= 4.5, `${file}: ${contrast.toFixed(2)}:1`);
      }
    });
  }
});
