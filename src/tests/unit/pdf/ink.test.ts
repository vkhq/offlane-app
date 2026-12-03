// Making a signature, as far as it is pure: lines smoothed into shapes of
// ink, thinner where the hand was fast; Undo and Clear; paper taken out of
// a picture; and what typed words may be.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import sharp from 'sharp';

import {
  INK,
  type InkPoint,
  NIB,
  PAPER_LEAST,
  PAPER_MOST,
  type Shape,
  addStroke,
  brightness,
  cleanTyped,
  clearInk,
  dot,
  emptyInk,
  fitWithin,
  hasInk,
  inkWidths,
  inkedBox,
  labelFor,
  paperLevel,
  pictureSize,
  readableSize,
  removePaper,
  shapesBox,
  smoothPoints,
  strokeShapes,
  thinPoints,
  turning,
  undoInk,
  withMargin,
} from '../../../renderer/pdf/sign/ink';
import { MAX_LABEL } from 'offlane-core/shared/pdf/signatures';

/** A line along `path`, a point every `step` ms. */
function line(path: [number, number][], step = 8): InkPoint[] {
  return path.map(([x, y], i) => ({ x, y, t: i * step }));
}

/** Whether a point is inside a shape that turns either way. */
function inside(shape: Shape, x: number, y: number): boolean {
  let within = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [xi, yi] = shape[i];
    const [xj, yj] = shape[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      within = !within;
  }
  return within;
}

describe('a drawn line', () => {
  test('keeps its last point, and leaves out ones too close or not numbers', () => {
    const points = thinPoints([
      { x: 0, y: 0, t: 0 },
      { x: 0.1, y: 0.1, t: 1 },
      { x: Number.NaN, y: 3, t: 2 },
      { x: 5, y: 0, t: 3 },
      { x: 5.2, y: 0, t: 4 },
    ]);
    assert.deepEqual(
      points.map((p) => p.x),
      [0, 5, 5.2],
    );
  });

  test('is smoothed without moving its ends', () => {
    const zigzag = line([
      [0, 0],
      [10, 10],
      [20, 0],
      [30, 10],
      [40, 0],
    ]);
    const smooth = smoothPoints(zigzag);
    assert.deepEqual(smooth[0], zigzag[0]);
    assert.deepEqual(smooth.at(-1), zigzag.at(-1));
    // The jitter in between is smaller than it was.
    const swing = (points: InkPoint[]) =>
      Math.max(...points.slice(1, -1).map((p) => p.y)) -
      Math.min(...points.slice(1, -1).map((p) => p.y));
    assert.ok(swing(smooth) < swing(zigzag));
  });

  test('is thinner where the hand moved fast, and never past the nib', () => {
    const slow = line(
      Array.from({ length: 30 }, (_, i) => [i, 0] as [number, number]),
      20,
    );
    const fast = line(
      Array.from({ length: 30 }, (_, i) => [i * 20, 0] as [number, number]),
      4,
    );
    const slowWidth = inkWidths(slow).at(-1)!;
    const fastWidth = inkWidths(fast).at(-1)!;
    assert.ok(fastWidth < slowWidth);
    for (const width of [...inkWidths(slow), ...inkWidths(fast)]) {
      assert.ok(width >= NIB.thin && width <= NIB.thick);
    }
  });

  test('changes width gently, even when the speed jumps', () => {
    const points = line([
      [0, 0],
      [1, 0],
      [2, 0],
      [200, 0],
      [201, 0],
    ]);
    const widths = inkWidths(points);
    for (let i = 1; i < widths.length; i++) {
      assert.ok(
        Math.abs(widths[i] - widths[i - 1]) < (NIB.thick - NIB.thin) / 2,
      );
    }
  });

  test('copes with points that share a time, as coalesced events can', () => {
    const points = [
      { x: 0, y: 0, t: 5 },
      { x: 4, y: 0, t: 5 },
      { x: 8, y: 0, t: 5 },
    ];
    for (const width of inkWidths(points)) assert.ok(Number.isFinite(width));
  });

  test('becomes shapes that all turn one way and cover every point', () => {
    const points = line([
      [10, 10],
      [30, 40],
      [10, 40],
      [30, 10],
      [50, 30],
    ]);
    const shapes = strokeShapes(points);
    assert.ok(shapes.length > 0);
    for (const shape of shapes) assert.ok(turning(shape) > 0);
    for (const point of smoothPoints(thinPoints(points))) {
      assert.ok(
        shapes.some((shape) => inside(shape, point.x, point.y)),
        `(${point.x}, ${point.y}) is inked`,
      );
    }
  });

  test('has no gap between its points, even where it turns sharply', () => {
    const points = line([
      [0, 0],
      [40, 0],
      [0, 1],
    ]);
    const shapes = strokeShapes(points);
    const smooth = smoothPoints(thinPoints(points));
    for (let i = 1; i < smooth.length; i++) {
      for (let k = 0; k <= 10; k++) {
        const x = smooth[i - 1].x + ((smooth[i].x - smooth[i - 1].x) * k) / 10;
        const y = smooth[i - 1].y + ((smooth[i].y - smooth[i - 1].y) * k) / 10;
        assert.ok(shapes.some((shape) => inside(shape, x, y)));
      }
    }
  });

  test('of one point, a click, is a round dot', () => {
    const shapes = strokeShapes([{ x: 20, y: 30, t: 0 }]);
    assert.equal(shapes.length, 1);
    const box = shapesBox(shapes)!;
    assert.ok(Math.abs(box.x + box.width / 2 - 20) < 0.01);
    assert.ok(Math.abs(box.y + box.height / 2 - 30) < 0.01);
    assert.ok(box.width > NIB.thin && box.width < NIB.thick * 1.01);
  });

  test('of nothing is no shapes, and no box', () => {
    assert.deepEqual(strokeShapes([]), []);
    assert.equal(shapesBox([]), null);
  });

  test('is boxed by the ink round it, not only its points', () => {
    const box = shapesBox(
      strokeShapes(
        line([
          [10, 20],
          [110, 20],
        ]),
      ),
    )!;
    assert.ok(box.x < 10 && box.x > 10 - NIB.thick);
    assert.ok(box.x + box.width > 110 && box.x + box.width < 110 + NIB.thick);
    assert.ok(box.height > 0 && box.height <= NIB.thick + 0.01);
  });

  test('a dot turns the same way as the pieces between points', () => {
    assert.ok(turning(dot(0, 0, 3)) > 0);
  });
});

describe('the pad’s Undo and Clear', () => {
  const a = line([
    [0, 0],
    [10, 0],
  ]);
  const b = line([
    [0, 10],
    [10, 10],
  ]);

  test('Undo takes back the last line, then the one before', () => {
    const two = addStroke(addStroke(emptyInk, a), b);
    assert.equal(two.strokes.length, 2);
    const one = undoInk(two);
    assert.equal(one.strokes.length, 1);
    assert.equal(undoInk(one).strokes.length, 0);
    assert.equal(undoInk(emptyInk), emptyInk);
  });

  test('Undo after Clear brings every line back', () => {
    const two = addStroke(addStroke(emptyInk, a), b);
    const cleared = clearInk(two);
    assert.equal(hasInk(cleared), false);
    assert.deepEqual(undoInk(cleared).strokes, two.strokes);
  });

  test('clearing an empty pad, or adding a line of nothing, changes nothing', () => {
    assert.equal(clearInk(emptyInk), emptyInk);
    assert.equal(addStroke(emptyInk, []), emptyInk);
    assert.equal(
      addStroke(emptyInk, [{ x: Number.NaN, y: 0, t: 0 }]),
      emptyInk,
    );
  });

  test('a click alone is a line, and counts as ink', () => {
    assert.ok(hasInk(addStroke(emptyInk, [{ x: 1, y: 1, t: 0 }])));
  });

  test('remembers a hundred steps, no more', () => {
    let state = emptyInk;
    for (let i = 0; i < 150; i++) state = addStroke(state, a);
    assert.equal(state.past.length, 100);
    for (let i = 0; i < 100; i++) state = undoInk(state);
    assert.equal(state.strokes.length, 50);
    assert.equal(undoInk(state), state);
  });
});

/** A picture of `width` × `height` filled by `colour(x, y)`. */
function picture(
  width: number,
  height: number,
  colour: (x: number, y: number) => [number, number, number, number?],
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = colour(x, y);
      rgba.set([r, g, b, a], (y * width + x) * 4);
    }
  return rgba;
}

describe('a signature from a picture', () => {
  // Grey-white paper with some shading, and a dark pen line across it.
  const paper = picture(40, 20, (x, y) =>
    y >= 9 && y <= 11 && x >= 5 && x < 35
      ? [40, 40, 60]
      : [215 + (x % 5), 212 + (y % 4), 205],
  );

  test('finds where paper stops and ink starts', () => {
    const level = paperLevel(paper);
    assert.ok(level > 60 && level < 205, `level ${level}`);
  });

  test('takes out the paper and keeps the ink, in the colour chosen', () => {
    const level = paperLevel(paper);
    const out = removePaper(paper, level, INK.blue.rgb);
    const at = (x: number, y: number) =>
      out.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4);
    assert.equal(at(2, 2)[3], 0);
    assert.deepEqual([...at(20, 10)], [...INK.blue.rgb, 255]);
    // The picture given is left as it was.
    assert.equal(paper[3], 255);
    assert.equal(paper[0], 215);
  });

  test('keeps a pale line softly rather than not at all', () => {
    const out = removePaper(
      picture(1, 1, () => [150, 150, 150]),
      180,
      INK.black.rgb,
    );
    assert.ok(out[3] > 0 && out[3] < 255);
  });

  test('takes see-through pixels as paper', () => {
    assert.equal(brightness(0, 0, 0, 0), 255);
    const out = removePaper(
      picture(1, 1, () => [0, 0, 0, 0]),
      200,
      INK.black.rgb,
    );
    assert.equal(out[3], 0);
  });

  test('a picture of one brightness, or none, has a level all the same', () => {
    for (const blank of [
      picture(4, 4, () => [255, 255, 255]),
      picture(4, 4, () => [0, 0, 0]),
      new Uint8ClampedArray(0),
    ]) {
      const level = paperLevel(blank);
      assert.ok(Number.isFinite(level));
    }
  });

  test('the level found is always one the slider can show', () => {
    for (const sample of [
      paper,
      picture(10, 10, (x) => (x < 5 ? [0, 0, 0] : [255, 255, 255])),
      picture(10, 10, (x) => (x < 1 ? [250, 250, 250] : [252, 252, 252])),
    ]) {
      const level = paperLevel(sample);
      assert.ok(level >= PAPER_LEAST && level <= PAPER_MOST);
    }
  });

  test('is cut to its ink, and a picture with none has no box', () => {
    const out = removePaper(paper, paperLevel(paper), INK.black.rgb);
    assert.deepEqual(inkedBox(out, 40, 20), {
      x: 5,
      y: 9,
      width: 30,
      height: 3,
    });
    assert.equal(inkedBox(new Uint8ClampedArray(40 * 20 * 4), 40, 20), null);
  });

  test('a margin stays inside the picture', () => {
    assert.deepEqual(withMargin({ x: 1, y: 2, width: 5, height: 5 }, 3, 8, 8), {
      x: 0,
      y: 0,
      width: 8,
      height: 8,
    });
    assert.deepEqual(
      withMargin({ x: 4, y: 4, width: 2, height: 2 }, 1, 20, 20),
      {
        x: 3,
        y: 3,
        width: 4,
        height: 4,
      },
    );
  });

  test('a large picture is made smaller, its shape kept; a small one isn’t grown', () => {
    assert.deepEqual(fitWithin(4000, 3000, 1600), {
      width: 1600,
      height: 1200,
    });
    assert.deepEqual(fitWithin(300, 100, 1600), { width: 300, height: 100 });
    assert.deepEqual(fitWithin(100000, 1, 1600), { width: 1600, height: 1 });
  });
});

describe('a typed signature', () => {
  test('is one line of plain text, cut to the longest a label may be', () => {
    assert.equal(cleanTyped('  Ada\nLovelace‮ '), 'Ada Lovelace ');
    assert.equal([...cleanTyped('é'.repeat(100))].length, MAX_LABEL);
    assert.equal(cleanTyped('\u0000\u0007'), '');
  });

  test('cuts by letters, never through one', () => {
    const typed = cleanTyped('😀'.repeat(60));
    assert.equal([...typed].length, MAX_LABEL);
    assert.ok(typed.isWellFormed());
  });

  test('is named by the label given, else by its words', () => {
    assert.equal(labelFor(' Work ', 'Ada'), 'Work');
    assert.equal(labelFor('', ' Ada  L. '), 'Ada L.');
    assert.equal(labelFor('', null), '');
  });
});

describe('a picture’s size, read from its header', () => {
  /** A picture of 37 × 23 in each kind the page reads. */
  const kinds = ['png', 'jpeg', 'gif', 'webp'] as const;
  const plain = () =>
    sharp({
      create: { width: 37, height: 23, channels: 3, background: '#fff' },
    });

  for (const kind of kinds) {
    test(`is found in a ${kind.toUpperCase()}`, async () => {
      const bytes = await plain().toFormat(kind).toBuffer();
      assert.deepEqual(pictureSize(new Uint8Array(bytes)), {
        width: 37,
        height: 23,
      });
    });
  }

  test('is found in a lossless WebP and one with transparency', async () => {
    const lossless = await plain().webp({ lossless: true }).toBuffer();
    assert.deepEqual(pictureSize(new Uint8Array(lossless)), {
      width: 37,
      height: 23,
    });
    const clear = await sharp({
      create: {
        width: 37,
        height: 23,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0.5 },
      },
    })
      .webp()
      .toBuffer();
    assert.deepEqual(pictureSize(new Uint8Array(clear)), {
      width: 37,
      height: 23,
    });
  });

  test('is found in a JPEG past a large block of camera data', async () => {
    const bytes = await plain()
      .jpeg()
      .withExif({ IFD0: { ImageDescription: 'x'.repeat(30_000) } })
      .toBuffer();
    assert.deepEqual(pictureSize(new Uint8Array(bytes)), {
      width: 37,
      height: 23,
    });
  });

  test('is found in a BMP, rows stored either way up', () => {
    for (const height of [23, -23]) {
      const bytes = new Uint8Array(54);
      const view = new DataView(bytes.buffer);
      bytes.set([0x42, 0x4d]);
      view.setInt32(18, 37, true);
      view.setInt32(22, height, true);
      assert.deepEqual(pictureSize(bytes), { width: 37, height: 23 });
    }
  });

  test('a small file claiming a vast picture is refused before decoding', async () => {
    const bytes = new Uint8Array(await plain().png().toBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    view.setUint32(16, 100_000);
    view.setUint32(20, 100_000);
    const claimed = pictureSize(bytes)!;
    assert.deepEqual(claimed, { width: 100_000, height: 100_000 });
    assert.equal(readableSize(claimed), false);
    assert.equal(readableSize({ width: 8064, height: 6048 }), true);
    assert.equal(readableSize({ width: 16_000, height: 16_000 }), false);
  });

  test('is null for what isn’t a picture, or is cut short', async () => {
    const jpeg = new Uint8Array(await plain().jpeg().toBuffer());
    for (const bytes of [
      new Uint8Array(0),
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      new TextEncoder().encode('%PDF-1.7'),
      jpeg.subarray(0, 20),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    ]) {
      assert.equal(pictureSize(bytes), null);
    }
  });

  test('of nought pixels is no size', () => {
    const bytes = new Uint8Array(10);
    bytes.set(new TextEncoder().encode('GIF89a'));
    assert.equal(pictureSize(bytes), null);
  });
});
