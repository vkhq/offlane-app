import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  hideDelay,
  LaterHide,
  NOTE_THEN_HIDE_MS,
  SLOW_NOTE_THEN_HIDE_MS,
} from '../../shared/launcher/laterHide';
import { SLOW_NOTE_LEAST_MS } from '../../shared/launcher/footerNote';

/** Timers run by hand: `fire()` runs the one due. */
function setup() {
  const hidden: number[] = [];
  let due: { fn: () => void; ms: number } | null = null;
  const later = new LaterHide(() => hidden.push(1), {
    set: (fn, ms) => (due = { fn, ms }),
    clear: () => (due = null),
  });
  const fire = () => {
    const now = due;
    due = null;
    now?.fn();
  };
  return { later, hidden, fire, due: () => due };
}

describe('how long a note is seen', () => {
  test('a short note, one that takes reading, and none', () => {
    const done = { kind: 'done', hide: false } as const;
    assert.equal(hideDelay({ ...done, thenHide: true }), NOTE_THEN_HIDE_MS);
    assert.equal(
      hideDelay({ ...done, thenHide: true, slow: true }),
      SLOW_NOTE_THEN_HIDE_MS,
    );
    assert.equal(hideDelay({ ...done, toast: 'Ranking reset' }), null);
    assert.equal(hideDelay({ ...done, hide: true, thenHide: true }), null);
  });

  test('one that takes reading, or a reason drawn whole, is never gone under 4 s', () => {
    const done = { kind: 'done', hide: false, thenHide: true } as const;
    assert.ok(SLOW_NOTE_THEN_HIDE_MS >= 4000);
    assert.equal(SLOW_NOTE_THEN_HIDE_MS, SLOW_NOTE_LEAST_MS);
    assert.equal(hideDelay({ ...done, slow: true }), SLOW_NOTE_THEN_HIDE_MS);
    assert.equal(hideDelay({ ...done, whole: true }), SLOW_NOTE_THEN_HIDE_MS);
    // A short one still goes quickly, as the panel is done with.
    assert.ok(NOTE_THEN_HIDE_MS < 1000);
  });
});

describe('hiding after a note', () => {
  test('hides once the time is up', () => {
    const { later, hidden, fire, due } = setup();
    later.arm(1500);
    assert.equal(due()?.ms, 1500);
    assert.ok(later.armed);
    fire();
    assert.deepEqual(hidden, [1]);
    assert.ok(!later.armed);
  });

  test('a key press calls it off', () => {
    const { later, hidden, fire } = setup();
    later.arm(900);
    later.key();
    fire();
    assert.deepEqual(hidden, []);
  });

  test('the pointer moving calls it off, but not a move of nothing', () => {
    const { later, hidden, fire } = setup();
    later.arm(900);
    later.pointer(100, 100);
    later.pointer(100, 100);
    later.pointer(101, 101);
    assert.ok(later.armed);
    later.pointer(120, 100);
    assert.ok(!later.armed);
    fire();
    assert.deepEqual(hidden, []);
  });

  test('the pointer before it was armed doesn’t count', () => {
    const { later, hidden, fire } = setup();
    later.pointer(0, 0);
    later.arm(900);
    later.pointer(300, 300);
    fire();
    assert.deepEqual(hidden, [1]);
  });

  test('armed again, one hiding is due, from the new time', () => {
    const { later, hidden, fire, due } = setup();
    later.arm(900);
    later.arm(1500);
    assert.equal(due()?.ms, 1500);
    fire();
    fire();
    assert.deepEqual(hidden, [1]);
  });

  test('called off as the panel hides, nothing is left due', () => {
    const { later, due } = setup();
    later.arm(900);
    later.cancel();
    assert.equal(due(), null);
  });
});
