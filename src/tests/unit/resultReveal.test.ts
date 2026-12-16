// What is brought into view once a run ends: its whole group of results,
// measured again as it lays out, on the canvas alone.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type ScreenBox,
  revealShift,
} from '../../renderer/toolkit/canvasReveal';
import {
  RESULT_GROUP,
  RESULT_PILL,
  followResult,
  groupBox,
  resultGroupOf,
} from '../../renderer/toolkit/resultReveal';

const box = (top: number, bottom: number): ScreenBox => ({
  top,
  bottom,
  left: 300,
  right: 828,
  width: 528,
  height: bottom - top,
});
/** A window 800 high, its canvas kept 48 clear of its edges. */
const view = box(0, 800);
const margin = 48;

/**
 * A box as the page measures it: a DOMRect keeps its sides on its
 * prototype, not on itself, so they are left behind when it is spread.
 */
class Rect {
  constructor(
    private readonly y: number,
    private readonly to: number,
  ) {}
  get top() {
    return this.y;
  }
  get bottom() {
    return this.to;
  }
  get left() {
    return 300;
  }
  get right() {
    return 828;
  }
  get width() {
    return 528;
  }
  get height() {
    return this.to - this.y;
  }
}

describe('a run’s results brought into view', () => {
  test('keep every side of a box measured on the page', () => {
    const measured = groupBox(new Rect(519, 951), new Rect(543, 571));
    assert.deepEqual(measured, {
      top: 543,
      bottom: 951,
      left: 300,
      right: 828,
      width: 528,
      height: 408,
    });
  });

  test('a group measured on the page below the window comes up into view', () => {
    // As on a Mac: the scan's failed card ends at 1069, below a window that
    // ends at 800, its pill at 881. Measured as the page measures it.
    let camera = 0;
    const group = {
      getBoundingClientRect: () => new Rect(857 + camera, 1069 + camera),
      querySelector: () => ({
        getBoundingClientRect: () => new Rect(881 + camera, 909 + camera),
      }),
    };
    const target = resultGroupOf({ querySelector: () => group });
    assert.ok(target);
    const { dy } = revealShift(
      view,
      target.getBoundingClientRect(),
      'nearest',
      margin,
    );
    camera += dy;
    assert.equal(target.getBoundingClientRect().bottom, 800 - margin);
    assert.ok(target.getBoundingClientRect().top >= margin);
  });

  test('are measured from the pill’s top to the last card’s bottom', () => {
    // The link line above the pill isn't part of it.
    const measured = groupBox(box(519, 951), box(543, 571));
    assert.equal(measured.top, 543);
    assert.equal(measured.bottom, 951);
    assert.equal(measured.height, 408);
  });

  test('two cards, one failed with its button: all of them come into view', () => {
    // As on a Mac: the pill at 543 and the failed card's button ending at
    // 859, below a window ending at 800.
    const group = groupBox(box(519, 859), box(543, 571));
    const { dy } = revealShift(view, group, 'nearest', margin);
    assert.equal(859 + dy, 800 - margin);
    assert.ok(543 + dy >= margin);
  });

  test('a group taller than the window shows from its pill down', () => {
    const group = groupBox(box(519, 1700), box(543, 571));
    const { dy } = revealShift(view, group, 'nearest', margin);
    assert.equal(543 + dy, margin);
  });

  test('is found on the page, the group and not its pill alone', () => {
    const asked: string[] = [];
    const pill = { getBoundingClientRect: () => box(543, 571) };
    const group = {
      getBoundingClientRect: () => box(519, 859),
      querySelector: (selector: string) => {
        asked.push(selector);
        return selector === RESULT_PILL ? pill : null;
      },
    };
    const page = {
      querySelector: (selector: string) => {
        asked.push(selector);
        return selector === RESULT_GROUP ? group : null;
      },
    };
    const target = resultGroupOf(page);
    assert.ok(target);
    assert.deepEqual(
      target.getBoundingClientRect(),
      groupBox(box(519, 859), box(543, 571)),
    );
    // Found, then found again when measured, as it can be drawn anew.
    assert.deepEqual(asked, [
      '[data-result-group]',
      '[data-result-group]',
      '[data-flow-pill]',
    ]);
    assert.equal(resultGroupOf({ querySelector: () => null }), null);
    assert.equal(resultGroupOf(null), null);
  });

  test('is measured afresh each time, as its cards lay out', () => {
    // A failed card's button arrives after the first measure.
    let bottom = 760;
    const group = {
      getBoundingClientRect: () => box(519, bottom),
      querySelector: () => null,
    };
    const target = resultGroupOf({ querySelector: () => group });
    assert.equal(target?.getBoundingClientRect().bottom, 760);
    bottom = 859;
    assert.equal(target?.getBoundingClientRect().bottom, 859);
  });
});

/**
 * Frames drawn by hand: what was asked for before the next frame runs when
 * `draw` is called, as requestAnimationFrame does.
 */
function frames() {
  let next = 1;
  let asked = new Map<number, () => void>();
  return {
    frame: (run: () => void) => {
      asked.set(next, run);
      return next++;
    },
    cancelFrame: (id: number) => {
      asked.delete(id);
    },
    draw() {
      const now = asked;
      asked = new Map();
      for (const run of now.values()) run();
    },
    get waiting() {
      return asked.size;
    },
  };
}

describe('keeping the results in view as they lay out', () => {
  test('reveals once they have kept their size for a frame, not before', () => {
    const clock = frames();
    let reveals = 0;
    const follow = followResult({
      reveal: () => (reveals += 1),
      now: () => 0,
      ...clock,
    });
    follow.resized();
    assert.equal(reveals, 0);
    clock.draw();
    assert.equal(reveals, 0);
    clock.draw();
    assert.equal(reveals, 1);
    // Nothing more, while nothing changes.
    clock.draw();
    assert.equal(reveals, 1);
    assert.equal(clock.waiting, 0);
  });

  test('a group that grows after the first measure is revealed whole, once', () => {
    // As on a Mac: the pill and a good card in view, then the failed card
    // gets its message, help and button after the run's final state, its
    // bottom ending at 1004, below a window ending at 800.
    const clock = frames();
    let bottom = 640;
    let camera = 0;
    const shifts: number[] = [];
    const group = {
      getBoundingClientRect: () => box(543 + camera, bottom + camera),
      querySelector: () => null,
    };
    const target = resultGroupOf({ querySelector: () => group });
    assert.ok(target);
    const follow = followResult({
      reveal: () => {
        const { dy } = revealShift(
          view,
          target.getBoundingClientRect(),
          'nearest',
          margin,
        );
        shifts.push(dy);
        camera += dy;
      },
      now: () => 0,
      ...clock,
    });
    follow.resized();
    clock.draw();
    // The failed card grows, one part a frame.
    bottom = 760;
    follow.resized();
    clock.draw();
    bottom = 900;
    follow.resized();
    clock.draw();
    bottom = 1004;
    follow.resized();
    assert.deepEqual(shifts, []);
    clock.draw();
    clock.draw();
    clock.draw();
    // One glide, to where its bottom is in view, its top too.
    assert.equal(shifts.length, 1);
    const shown = target.getBoundingClientRect();
    assert.equal(shown.bottom, 800 - margin);
    assert.ok(shown.top >= margin);
  });

  test('a group grown taller than the window is shown from its pill', () => {
    const clock = frames();
    let bottom = 700;
    let camera = 0;
    const group = {
      getBoundingClientRect: () => box(543 + camera, bottom + camera),
      querySelector: () => null,
    };
    const target = resultGroupOf({ querySelector: () => group });
    assert.ok(target);
    const follow = followResult({
      reveal: () => {
        camera += revealShift(
          view,
          target.getBoundingClientRect(),
          'nearest',
          margin,
        ).dy;
      },
      now: () => 0,
      ...clock,
    });
    follow.resized();
    clock.draw();
    bottom = 1500;
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(target.getBoundingClientRect().top, margin);
  });

  test('a later change is revealed again, once it has settled', () => {
    const clock = frames();
    let time = 0;
    let reveals = 0;
    const follow = followResult({
      reveal: () => (reveals += 1),
      now: () => time,
      settleMs: 10_000,
      ...clock,
    });
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(reveals, 1);
    time = 4000;
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(reveals, 2);
  });

  test('stops watching once they have had time to settle', () => {
    const clock = frames();
    let time = 0;
    let reveals = 0;
    const follow = followResult({
      reveal: () => (reveals += 1),
      now: () => time,
      settleMs: 10_000,
      ...clock,
    });
    follow.resized();
    clock.draw();
    clock.draw();
    time = 10_001;
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(reveals, 1);
  });

  test('a change in time is still revealed when the next comes too late', () => {
    const clock = frames();
    let time = 0;
    let reveals = 0;
    const follow = followResult({
      reveal: () => (reveals += 1),
      now: () => time,
      settleMs: 10_000,
      ...clock,
    });
    // It grows just in time, and again just after: what it grew to in
    // time is still shown, though the later change isn't waited for.
    time = 9_999;
    follow.resized();
    clock.draw();
    time = 10_001;
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(reveals, 1);
    // Nothing more is watched for.
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(reveals, 1);
  });

  test('never pulls the canvas back once the person has moved it', () => {
    const clock = frames();
    let reveals = 0;
    const follow = followResult({
      reveal: () => (reveals += 1),
      now: () => 0,
      ...clock,
    });
    follow.resized();
    clock.draw();
    // Moved before it was revealed: nothing waits to be drawn.
    follow.stop();
    assert.equal(clock.waiting, 0);
    clock.draw();
    follow.resized();
    clock.draw();
    clock.draw();
    assert.equal(reveals, 0);
  });

  test('a group drawn anew is measured where it is now', () => {
    let group = {
      getBoundingClientRect: () => box(519, 760),
      querySelector: () => null,
    };
    const target = resultGroupOf({ querySelector: () => group });
    group = {
      getBoundingClientRect: () => box(519, 1004),
      querySelector: () => null,
    };
    assert.equal(target?.getBoundingClientRect().bottom, 1004);
  });
});
