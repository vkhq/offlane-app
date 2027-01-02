// SPDX-License-Identifier: GPL-3.0-or-later
// Whether the name and the description on a Home card read over its picture:
// on every banner there is, at every size a card can be.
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
  const css = readFileSync(
    path.join(import.meta.dirname, '../../renderer/index.css'),
    'utf8',
  ).split('@utility words-shade')[1]!;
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
  /** How much of the shade's strength there is at each height, in px up from
   *  the card's bottom, as far as the top of the name. */
  const stops = [
    ...css.matchAll(
      /calc\(var\(--words-shade\) \* ([\d.]+)\)\) ([\d.]+)px[,\s]/g,
    ),
  ].map(([, share, up]) => ({ share: Number(share), up: Number(up) }));
  const shareAt = (up: number) => {
    const next = stops.findIndex((stop) => stop.up >= up);
    if (next <= 0) return stops.at(next)!.share;
    const [from, to] = [stops[next - 1]!, stops[next]!];
    const along = (up - from.up) / (to.up - from.up);
    return from.share + (to.share - from.share) * along;
  };
  // Up from the card's bottom: 20px, three lines of description with 4px
  // over them, then the name's line. The description is white at 90%.
  const words = [
    { what: 'description', from: 20, to: 69.5, white: 0.9 },
    { what: 'name', from: 73.5, to: 91, white: 1 },
  ];

  /** The light of a colour, as contrast counts it. */
  const luminance = (colour: number[]) =>
    0.2126 * light(colour[0]!) +
    0.7152 * light(colour[1]!) +
    0.0722 * light(colour[2]!);

  test('has its shade strongest at its top, and a long fade above', () => {
    assert.deepEqual(stops.at(-1), { share: 1, up: 91 });
    const height = /height: min\((\d+)px, 100cqw\)/.exec(css)?.[1];
    assert.ok(Number(height) - 91 >= 48, 'an edge would show');
  });

  // The narrowest card, at the smallest window, the widest, and each side of
  // where the shade changes.
  const widths = [
    113,
    206,
    ...shades.flatMap(({ from }) => (from ? [from - 1, from] : [])),
  ];
  for (const width of widths) {
    test(`reads at 4.5:1 on every banner, ${width}px wide, as its description does`, async () => {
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
        for (const { what, from, to, white } of words) {
          let least = Infinity;
          for (let y = Math.floor(width - to); y < width - from; y++) {
            const shade = strength * shareAt(Math.min(width - y - 0.5, to));
            for (let x = 20; x < width - 20; x++) {
              const at = (y * width + x) * 3;
              const behind = [0, 1, 2].map(
                (part) => pixels[at + part]! * (1 - shade),
              );
              const ink = behind.map(
                (part) => 255 * white + part * (1 - white),
              );
              least = Math.min(
                least,
                (luminance(ink) + 0.05) / (luminance(behind) + 0.05),
              );
            }
          }
          assert.ok(
            least >= 4.5,
            `${file}, its ${what}: ${least.toFixed(2)}:1`,
          );
        }
      }
    });
  }
});
