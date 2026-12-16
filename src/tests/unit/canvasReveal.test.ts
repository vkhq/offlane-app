import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { revealShift } from '../../renderer/toolkit/canvasReveal';

const box = (top: number, height: number, left = 200, width = 400) => ({
  top,
  bottom: top + height,
  left,
  right: left + width,
  width,
  height,
});

describe('bringing something on the canvas into view', () => {
  const view = box(0, 600, 0, 800);

  test('moves only as far as it must for the whole of it', () => {
    // A card below the window comes up to sit above its bottom edge.
    assert.deepEqual(revealShift(view, box(900, 200), 'nearest', 48), {
      dx: 0,
      dy: -548,
    });
    // One already in view stays where it is.
    assert.deepEqual(revealShift(view, box(100, 200), 'nearest', 48), {
      dx: 0,
      dy: 0,
    });
  });

  test('shows the top of what is taller than the window', () => {
    assert.equal(revealShift(view, box(900, 700), 'nearest', 48).dy, -852);
  });

  test('a reveal during a glide goes no further than one after it', () => {
    // A button in the card was revealed first, and the glide to it has
    // barely begun: the card is still drawn where it was, with 400 px of
    // the glide still to go.
    const during = revealShift(view, box(900, 200), 'nearest', 48, {
      x: 0,
      y: -400,
    });
    // Once there, the card would be at 500, and only 148 px from whole.
    const after = revealShift(view, box(500, 200), 'nearest', 48);
    assert.deepEqual(during, after);
    assert.equal(after.dy, -148);
  });
});
