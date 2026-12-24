// SPDX-License-Identifier: GPL-3.0-or-later
// A signature's picture is made small enough to be kept, however it was
// made, without a word to the person; only one that can't be is refused.
// The canvases are plain pixels, and their PNGs real ones.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, describe, test } from 'node:test';

import sharp from 'sharp';

import {
  AIM_PICTURE_BYTES,
  fitPicture,
  LEAST_PICTURE_SIDE,
  MOST_PICTURE_BYTES,
} from '../../../shared/pdf/signatureSize';

/** The same grain every time, with something in every channel. */
let seed = 7;
const random = () => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) & 255;
};
/** What drawing or typing leaves on a canvas: a clean shape, or grain that
 *  no PNG can make much smaller. */
let paint: 'clean' | 'grain' = 'clean';
/** Each canvas made into a PNG, in turn: its size, and the PNG's. */
const made: { width: number; height: number; bytes: number }[] = [];
/** Bytes added to every PNG, for a picture that can't be made to fit. */
let padding = 0;

class FakeCanvas {
  width = 300;
  height = 150;
  #pixels: Uint8ClampedArray | null = null;
  get pixels() {
    return (this.#pixels ??= new Uint8ClampedArray(
      this.width * this.height * 4,
    ));
  }
  getContext() {
    const inked = () => {
      const { pixels, width, height } = this;
      for (let y = 4; y < height - 4; y++) {
        for (let x = 4; x < width - 4; x++) {
          const at = (y * width + x) * 4;
          if (paint === 'grain') {
            for (let i = 0; i < 4; i++) pixels[at + i] = random();
          } else if ((x + y) % 40 < 6) pixels[at + 3] = 255;
        }
      }
    };
    return {
      fill: inked,
      fillText: inked,
      scale() {},
      measureText: () => ({ width: 3000 }),
      getImageData: () => ({ data: this.pixels }),
      putImageData: (image: { data: Uint8ClampedArray }) =>
        void this.pixels.set(image.data),
      drawImage: (
        from: FakeCanvas,
        x: number,
        y: number,
        w = from.width,
        h = from.height,
      ) => {
        for (let row = 0; row < this.height; row++) {
          for (let column = 0; column < this.width; column++) {
            const sx = Math.floor(((column - x) * from.width) / w);
            const sy = Math.floor(((row - y) * from.height) / h);
            const at = (sy * from.width + sx) * 4;
            this.pixels.set(
              from.pixels.subarray(at, at + 4),
              (row * this.width + column) * 4,
            );
          }
        }
      },
    };
  }
  toBlob(done: (blob: Blob) => void) {
    const { width, height, pixels } = this;
    void sharp(Buffer.from(pixels), { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer()
      .then((png) => {
        const bytes = Buffer.concat([png, Buffer.alloc(padding)]);
        made.push({ width, height, bytes: bytes.length });
        done(new Blob([bytes]));
      });
  }
}
Object.assign(globalThis, {
  window: globalThis,
  document: {
    createElement: () => new FakeCanvas(),
    fonts: { load: async () => [] },
  },
  Path2D: class {
    moveTo() {}
    lineTo() {}
    closePath() {}
  },
  ImageData: class {
    constructor(readonly data: Uint8ClampedArray) {}
  },
});

const require = createRequire(import.meta.filename);
require.extensions['.css'] = (module) => void (module.exports = {});
const { drawnPng } =
  require('../../../renderer/pdf/sign/Draw') as typeof import('../../../renderer/pdf/sign/Draw');
const { typedPng } =
  require('../../../renderer/pdf/sign/TypeIt') as typeof import('../../../renderer/pdf/sign/TypeIt');
const { picturePng } =
  require('../../../renderer/pdf/sign/FromPicture') as typeof import('../../../renderer/pdf/sign/FromPicture');

afterEach(() => {
  made.length = 0;
  padding = 0;
  paint = 'clean';
});

/** A photo 1,600 pixels wide, every pixel its own shade. */
function photo() {
  const [width, height] = [1600, 1000];
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < rgba.length; at += 4) {
    rgba.fill(random(), at, at + 3);
    rgba[at + 3] = 255;
  }
  return { rgba, width, height, level: 200 };
}
/** A line across the whole pad. */
const strokes = [
  Array.from({ length: 60 }, (_, index) => ({
    x: index * 20,
    y: 100 + 80 * Math.sin(index),
    t: index * 16,
  })),
];
const ways: [string, () => Promise<Uint8Array | null>][] = [
  ['a grainy photo', () => picturePng(photo(), 'black')],
  ['a drawn one', () => drawnPng(strokes, 'blue')],
  ['a typed one', () => typedPng('A Name', 'caveat', 'black')],
];

describe('one too large as it is', () => {
  for (const [name, make] of ways) {
    test(`${name} is made smaller, by steps, until it fits`, async () => {
      paint = 'grain';
      const png = await make();
      assert.ok(png && png.length <= AIM_PICTURE_BYTES);
      assert.ok(made.length > 1);
      const { width, height } = await sharp(png).metadata();
      const [whole, last] = [made[0]!, made.at(-1)!];
      assert.deepEqual([width, height], [last.width, last.height]);
      // No smaller than it had to be, and its shape kept.
      assert.ok(made.at(-2)!.bytes > AIM_PICTURE_BYTES);
      const shape = whole.width / whole.height;
      assert.ok(Math.abs(width / height / shape - 1) < 0.02);
      for (const [at, { width: now }] of made.slice(1).entries()) {
        assert.ok(Math.abs(now / made[at]!.width - 0.8) < 0.01);
      }
    });

    test(`${name} that can’t be made to fit says so`, async () => {
      paint = 'grain';
      padding = MOST_PICTURE_BYTES;
      await assert.rejects(make(), {
        message: 'This picture is too large to keep.',
      });
      const { width, height } = made.at(-1)!;
      assert.equal(Math.max(width, height), LEAST_PICTURE_SIDE);
    });
  }
});

test('one that fits is left as it is', async () => {
  for (const make of [ways[1]![1], ways[2]![1]]) {
    made.length = 0;
    const png = await make();
    assert.ok(png);
    assert.equal(made.length, 1);
  }
});

test('one still over the aim at its smallest is sent, within the limit', async () => {
  const sides: number[] = [];
  const png = await fitPicture(500, async (side) => {
    sides.push(side);
    return new Uint8Array(AIM_PICTURE_BYTES + 1);
  });
  assert.equal(png.length, AIM_PICTURE_BYTES + 1);
  assert.deepEqual(sides, [500, 400]);
  // One already small isn't made larger to try.
  sides.length = 0;
  await assert.rejects(
    fitPicture(300, async (side) => {
      sides.push(side);
      return new Uint8Array(MOST_PICTURE_BYTES + 1);
    }),
  );
  assert.deepEqual(sides, [300]);
});
