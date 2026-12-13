// Where things are on Mark Up Image's page: picking a mark, its frame and
// handles, resizing and moving it, the marks a drag or a key makes, and
// the zoom a picture first shows at.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Mark, Measure } from 'offlane-core/shared/images/markup';
import {
  LARGEST_TEXT,
  readMarkUp,
  SMALLEST_STEP,
} from 'offlane-core/shared/images/markup';
import {
  addPoint,
  boxOfDrag,
  dragSides,
  fitZoom,
  frameOf,
  handlesOf,
  keptMove,
  markAt,
  markAtPoint,
  markOfDrag,
  movedOn,
  resizeMark,
  scaledStroke,
  scrollKept,
  SMALLEST_BOX,
  snapAngle,
  touches,
  zoomStep,
} from '../../../shared/markup/geometry';
import { lookFor } from '../../../shared/markup/look';

/** Text measured as the core measures it without its letters. */
const measure: Measure = { ascent: 1.069, descent: 0.293, advance: () => 0.6 };
const look = lookFor(1000, 800);
const red = '#e5383b';

const arrow: Mark = {
  kind: 'arrow',
  from: [100, 100],
  to: [300, 100],
  colour: red,
  width: 6,
};
const box: Mark = {
  kind: 'box',
  box: [400, 400, 200, 100],
  colour: red,
  width: 4,
};
const text: Mark = {
  kind: 'text',
  at: [50, 600],
  text: 'Hello',
  colour: red,
  size: 40,
};
const step: Mark = {
  kind: 'step',
  at: [700, 200],
  number: 1,
  colour: red,
  size: 40,
};

describe('picking', () => {
  test('a line is picked along its length, not beside it', () => {
    assert.ok(touches(arrow, [200, 102], measure, 2));
    assert.ok(!touches(arrow, [200, 120], measure, 2));
  });

  test('a box is picked by its edge, so what is inside it can be picked', () => {
    assert.ok(touches(box, [401, 450], measure, 2));
    assert.ok(!touches(box, [500, 450], measure, 2));
  });

  test('an oval by its line, text and steps anywhere in them', () => {
    const oval: Mark = { ...box, kind: 'oval' } as Mark;
    assert.ok(touches(oval, [500, 401], measure, 2));
    assert.ok(!touches(oval, [500, 450], measure, 2));
    assert.ok(touches(text, [60, 610], measure, 0));
    assert.ok(touches(step, [700, 200], measure, 0));
  });

  test('the mark on top wins, and nothing is picked off every mark', () => {
    const marks = [
      { id: 1, mark: step },
      { id: 2, mark: { ...step, colour: '#000000' } as Mark },
    ];
    assert.equal(markAt(marks, [700, 200], measure, 0), 2);
    assert.equal(markAt(marks, [5, 5], measure, 0), null);
  });
});

describe('frames and handles', () => {
  test('lines have ends, text and steps corners, the rest all sides', () => {
    assert.deepEqual(handlesOf('arrow'), ['from', 'to']);
    assert.equal(handlesOf('text').length, 4);
    assert.equal(handlesOf('box').length, 8);
    assert.equal(handlesOf('pen').length, 8);
  });

  test('a box’s frame is its own box, under the middle of its line', () => {
    assert.deepEqual(frameOf(box, measure), [400, 400, 200, 100]);
  });

  test('a side dragged past the one opposite stops short of it', () => {
    const [, , w] = dragSides([0, 0, 100, 100], 'e', -500, 0);
    assert.equal(w, SMALLEST_BOX);
    assert.deepEqual(
      dragSides([0, 0, 100, 100], 'nw', 10, 20),
      [10, 20, 90, 80],
    );
  });
});

describe('resizing', () => {
  test('a line’s handle moves only its own end', () => {
    const made = resizeMark(arrow, 'to', 10, 20, measure);
    assert.deepEqual(made.kind === 'arrow' && made.to, [310, 120]);
    assert.deepEqual(made.kind === 'arrow' && made.from, [100, 100]);
  });

  test('text grows from a corner, the opposite corner staying put', () => {
    const before = frameOf(text, measure);
    const made = resizeMark(text, 'se', 0, before[3], measure);
    assert.equal(made.kind === 'text' && made.size, 80);
    const after = frameOf(made, measure);
    assert.deepEqual(after.slice(0, 2), before.slice(0, 2));
    const fromTop = resizeMark(text, 'nw', 0, -before[3], measure);
    const moved = frameOf(fromTop, measure);
    assert.ok(Math.abs(moved[0] + moved[2] - (before[0] + before[2])) < 1e-6);
    assert.ok(Math.abs(moved[1] + moved[3] - (before[1] + before[3])) < 1e-6);
  });

  test('sizes stay within what a save takes', () => {
    const huge = resizeMark(text, 'se', 0, 1e6, measure);
    assert.equal(huge.kind === 'text' && huge.size, LARGEST_TEXT);
    const tiny = resizeMark(step, 'se', -1e6, -1e6, measure);
    assert.equal(tiny.kind === 'step' && tiny.size, SMALLEST_STEP);
    const thick = scaledStroke(arrow, 1e6);
    assert.ok(thick.kind === 'arrow' && thick.width <= 200);
  });

  test('a line drawn by hand stretches with its frame', () => {
    const pen: Mark = {
      kind: 'pen',
      points: [
        [0, 0],
        [10, 10],
      ],
      colour: red,
      width: 2,
    };
    const made = resizeMark(pen, 'se', 10, 10, measure);
    assert.deepEqual(made.kind === 'pen' && made.points, [
      [0, 0],
      [20, 20],
    ]);
  });
});

describe('moving', () => {
  test('a mark goes no further than its middle at the picture’s edge', () => {
    assert.deepEqual(keptMove(box, -5000, 0, 1000, 800, measure), [-500, 0]);
    const far = movedOn(arrow, 1e6, 1e6, 1000, 800, measure);
    // What is left is still work the core takes.
    assert.ok(
      readMarkUp({ width: 1000, height: 800, marks: [far], crop: null }),
    );
  });
});

describe('making marks', () => {
  test('a drag makes a mark from corner to corner, a square with Shift', () => {
    assert.deepEqual(boxOfDrag([10, 10], [0, 30], false), [0, 10, 10, 20]);
    assert.deepEqual(boxOfDrag([10, 10], [20, 40], true), [10, 10, 30, 30]);
    const made = markOfDrag('cover', [0, 0], [10, 10], look, false);
    assert.deepEqual(made, {
      kind: 'cover',
      box: [0, 0, 10, 10],
      colour: '#000000',
    });
    assert.equal(markOfDrag('box', [0, 0], [0, 10], look, false), null);
  });

  test('Shift keeps a line to an eighth of a turn', () => {
    const [x, y] = snapAngle([0, 0], [10, 1]);
    assert.ok(Math.abs(y) < 1e-9 && Math.abs(x - Math.hypot(10, 1)) < 1e-9);
  });

  test('Return makes each kind but text in the middle, sized to the view', () => {
    for (const kind of [
      'arrow',
      'line',
      'box',
      'oval',
      'pen',
      'highlighter',
      'step',
      'blur',
      'cover',
    ] as const) {
      const made = markAtPoint(kind, [500, 400], look, 3, 200);
      assert.ok(made, kind);
      assert.ok(
        readMarkUp({ width: 1000, height: 800, marks: [made], crop: null }),
        kind,
      );
    }
    assert.equal(markAtPoint('text', [0, 0], look, 1, 100), null);
  });

  test('a hand’s points are kept apart, and only so many', () => {
    assert.equal(addPoint([[0, 0]], [0.5, 0], 1, 10), null);
    assert.deepEqual(addPoint([[0, 0]], [2, 0], 1, 10), [
      [0, 0],
      [2, 0],
    ]);
    assert.equal(addPoint([[0, 0]], [20, 0], 1, 1), null);
  });
});

describe('zoom', () => {
  test('a picture shows whole, never larger than itself', () => {
    assert.equal(fitZoom(400, 300, 800, 600), 1);
    assert.equal(fitZoom(1600, 1200, 800, 600), 0.5);
  });

  test('a long page fills the width instead, to be scrolled', () => {
    assert.equal(fitZoom(1440, 12000, 720, 600), 0.5);
  });

  test('steps in and out, and the point under the pointer stays', () => {
    assert.equal(zoomStep(1, 1), 1.25);
    assert.equal(zoomStep(1, -1), 0.8);
    // 100 px into the view at the top: twice as far down at twice the zoom.
    assert.equal(scrollKept(0, 100, 1, 2), 100);
  });
});
