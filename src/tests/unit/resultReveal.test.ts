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
 * Time passed by hand: what was asked to run after a while runs once
 * `pass` has moved the time far enough, as setTimeout does.
 */
function clock() {
  let time = 0;
  let next = 1;
  const asked = new Map<number, { at: number; run: () => void }>();
  return {
    later: (run: () => void, ms: number) => {
      asked.set(next, { at: time + ms, run });
      return next++;
    },
    cancel: (id: number) => {
      asked.delete(id);
    },
    pass(ms: number) {
      time += ms;
      for (const [id, { at, run }] of [...asked]) {
        if (at > time) continue;
        asked.delete(id);
        run();
      }
    },
    get waiting() {
      return asked.size;
    },
  };
}

/** A group of results whose failed card grows, measured as the page
 *  measures it, moved by the canvas's camera as a reveal moves it. */
function growingGroup(bottom: number) {
  const state = { bottom, camera: 0, shifts: [] as number[] };
  const group = {
    getBoundingClientRect: () =>
      new Rect(857 + state.camera, state.bottom + state.camera),
    querySelector: () => ({
      getBoundingClientRect: () =>
        new Rect(881 + state.camera, 909 + state.camera),
    }),
  };
  const target = resultGroupOf({ querySelector: () => group });
  assert.ok(target);
  const reveal = () => {
    const { dy } = revealShift(
      view,
      target.getBoundingClientRect(),
      'nearest',
      margin,
    );
    state.shifts.push(dy);
    state.camera += dy;
  };
  return { state, target, reveal };
}

describe('keeping the results in view as they lay out', () => {
  test('reveals once they have kept their size for 300 ms, not before', () => {
    const time = clock();
    let reveals = 0;
    const follow = followResult({ reveal: () => (reveals += 1), ...time });
    follow.resized();
    time.pass(299);
    assert.equal(reveals, 0);
    time.pass(1);
    assert.equal(reveals, 1);
    // Nothing more, while nothing changes.
    time.pass(5000);
    assert.equal(reveals, 1);
    assert.equal(time.waiting, 0);
  });

  test('the status goes final first, then the failure’s help arrives: its button ends in view', () => {
    // As on a Mac, a scan alone to Word: the run is final with the card's
    // title, its Failed line and its message, the pill near the window's
    // bottom; the help and its Make Searchable PDF button come in a later
    // update, then the form above settles, each a few frames apart.
    const time = clock();
    const { state, target, reveal } = growingGroup(1033);
    const follow = followResult({ reveal, ...time });
    follow.resized();
    time.pass(16);
    // The help row, then its button.
    state.bottom = 1069;
    follow.resized();
    time.pass(32);
    state.bottom = 1105;
    follow.resized();
    time.pass(16);
    assert.deepEqual(state.shifts, []);
    time.pass(300);
    // One glide, to where its bottom (and the button) is in view, with
    // room below it, and its pill too.
    assert.equal(state.shifts.length, 1);
    const shown = target.getBoundingClientRect();
    assert.equal(shown.bottom, 800 - margin);
    assert.ok(shown.top >= margin);
  });

  test('help that arrives long after the run is still revealed once it settles', () => {
    const time = clock();
    const { state, target, reveal } = growingGroup(1033);
    const follow = followResult({ reveal, ...time });
    follow.resized();
    time.pass(300);
    assert.equal(target.getBoundingClientRect().bottom, 800 - margin);
    // The PDF's reading ends 12 s later: its help and button come in.
    time.pass(12_000);
    state.bottom += 72;
    follow.resized();
    time.pass(300);
    assert.equal(state.shifts.length, 2);
    assert.equal(target.getBoundingClientRect().bottom, 800 - margin);
  });

  test('a group grown taller than the window is shown from its pill', () => {
    const time = clock();
    const { state, target, reveal } = growingGroup(1033);
    const follow = followResult({ reveal, ...time });
    follow.resized();
    time.pass(100);
    state.bottom = 1800;
    follow.resized();
    time.pass(300);
    assert.equal(state.shifts.length, 1);
    // From the pill, not the line above it.
    const pillTop = 881 + state.camera;
    assert.equal(pillTop, margin);
    assert.equal(target.getBoundingClientRect().top, margin);
  });

  test('never pulls the canvas back once the person has moved it', () => {
    const time = clock();
    let reveals = 0;
    const follow = followResult({ reveal: () => (reveals += 1), ...time });
    follow.resized();
    time.pass(100);
    // Moved before it was revealed: nothing waits to be done.
    follow.stop();
    assert.equal(time.waiting, 0);
    follow.resized();
    time.pass(1000);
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
