// The box an SVG path covers, worked out from its data as a browser's
// getBBox would: exact for lines, curves and arcs, with no stroke.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pathBounds } from '../../../shared/launcher/pathBounds';

/** The bounds, rounded off, so sums that land a hair away still match. */
const near = (d: string) =>
  pathBounds(d)?.map((value) => Math.round(value * 1000) / 1000);

describe('a path’s bounds', () => {
  test('are its corners for straight lines, absolute or relative', () => {
    assert.deepEqual(near('M2 3L10 7'), [2, 3, 10, 7]);
    assert.deepEqual(near('M2 3h5v-2H1V9z'), [1, 1, 7, 9]);
    // Numbers run together, and a move's further pairs are lines.
    assert.deepEqual(near('M1.5-2.5.5.5 4 4'), [0.5, -2.5, 4, 4]);
    assert.deepEqual(near('m1 1 2 2m1 1 1 1'), [1, 1, 5, 5]);
  });

  test('take in where a curve turns, not its control points', () => {
    // Its peak is three quarters of the way to the control points' height.
    assert.deepEqual(near('M0 0C0 4 4 4 4 0'), [0, 0, 4, 3]);
    // A quadratic's peak is half way to its control point's.
    assert.deepEqual(near('M0 0Q2 4 4 0'), [0, 0, 4, 2]);
    // A smooth curve reflects the control point before it.
    assert.deepEqual(near('M0 0Q2 4 4 0T8 0'), [0, -2, 8, 2]);
    assert.deepEqual(near('M0 0C0 4 4 4 4 0S8 -4 8 0'), [0, -3, 8, 3]);
  });

  test('take in an arc’s furthest points', () => {
    // A circle drawn as two half circles, as the pictures draw them.
    assert.deepEqual(
      near('M4 11a7 7 0 1 0 14 0a7 7 0 1 0 -14 0Z'),
      [4, 4, 18, 18],
    );
    // A quarter arc reaches no further than its ends.
    assert.deepEqual(near('M0 5A5 5 0 0 1 5 0'), [0, 0, 5, 5]);
    // The flags may be written together with what follows.
    assert.deepEqual(near('M0 5a5 5 0 0 1 5-5'), [0, 0, 5, 5]);
    // A radius too small to reach is grown until it does.
    assert.deepEqual(near('M0 0A1 1 0 0 1 4 0'), [0, -2, 4, 0]);
  });

  test('count a dot, and nothing for a move alone', () => {
    assert.deepEqual(near('M11 16.25h.01'), [11, 16.25, 11.01, 16.25]);
    assert.equal(pathBounds('M3 3'), null);
    assert.equal(pathBounds(''), null);
  });

  test('refuse what isn’t path data', () => {
    assert.throws(() => pathBounds('M0 0X4 4'));
    assert.throws(() => pathBounds('M0 0L4'));
    assert.throws(() => pathBounds('M0 0A1 1 0 2 0 4 4'));
  });
});
