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

describe('a run’s results brought into view', () => {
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
    assert.deepEqual(asked, ['[data-result-group]', '[data-flow-pill]']);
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

describe('keeping the results in view as they lay out', () => {
  test('reveals at once, then again each time they change size', () => {
    let time = 0;
    let reveals = 0;
    const follow = followResult(
      () => (reveals += 1),
      () => time,
      2500,
    );
    assert.equal(reveals, 1);
    time = 400;
    follow.resized();
    assert.equal(reveals, 2);
  });

  test('stops once they have settled', () => {
    let time = 0;
    let reveals = 0;
    const follow = followResult(
      () => (reveals += 1),
      () => time,
      2500,
    );
    time = 2600;
    follow.resized();
    assert.equal(reveals, 1);
  });

  test('never pulls the canvas back once the person has moved it', () => {
    let reveals = 0;
    const follow = followResult(
      () => (reveals += 1),
      () => 0,
      2500,
    );
    follow.stop();
    follow.resized();
    assert.equal(reveals, 1);
  });
});
