// SPDX-License-Identifier: GPL-3.0-or-later
// A show of the launcher asked for before its panel is made: carried out
// once the core turns the launcher on, once, or dropped after a while.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  PENDING_SHOW_MS,
  PendingShow,
} from '../../../main/launcher/screen/pendingShow';

/** A clock moved by hand. */
const setUp = () => {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const logged: string[] = [];
  const pending = new PendingShow({
    setTimer: (fn, ms) => {
      const id = next++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id) => void timers.delete(id as number),
    log: (line) => void logged.push(line),
  });
  const advance = (ms: number) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at > now) continue;
      timers.delete(id);
      timer.fn();
    }
  };
  let shown = 0;
  const show = () => void (shown += 1);
  return { pending, advance, logged, timers, show, shown: () => shown };
};

test('a show asked for before the panel is carried out once it is made', () => {
  const { pending, advance, show, shown, logged, timers } = setUp();
  pending.ask();
  assert.equal(pending.pending(), true);
  advance(PENDING_SHOW_MS - 1);
  pending.ready(show);
  assert.equal(shown(), 1);
  assert.equal(pending.pending(), false);
  // Its time limit went with it: nothing is said later.
  assert.equal(timers.size, 0);
  advance(PENDING_SHOW_MS);
  assert.deepEqual(logged, []);
});

test('a show is carried out only once', () => {
  const { pending, show, shown } = setUp();
  pending.ask();
  pending.ready(show);
  pending.ready(show);
  assert.equal(shown(), 1);
});

test('with no show asked for, the panel being made shows nothing', () => {
  const { pending, show, shown } = setUp();
  pending.ready(show);
  assert.equal(shown(), 0);
});

test('a show is dropped, and said to be, once the time is up', () => {
  const { pending, advance, show, shown, logged } = setUp();
  pending.ask();
  advance(PENDING_SHOW_MS);
  assert.equal(pending.pending(), false);
  assert.equal(logged.length, 1);
  pending.ready(show);
  assert.equal(shown(), 0);
});

test('one show is held: a later one replaces it, with its own time', () => {
  const { pending, advance, show, shown, logged, timers } = setUp();
  pending.ask();
  advance(PENDING_SHOW_MS - 1000);
  pending.ask();
  assert.equal(timers.size, 1);
  // The first one's time is up, but the second's isn't.
  advance(2000);
  assert.equal(pending.pending(), true);
  assert.deepEqual(logged, []);
  pending.ready(show);
  assert.equal(shown(), 1);
});

test('a show let go of is never carried out', () => {
  const { pending, advance, show, shown, logged } = setUp();
  pending.ask();
  pending.cancel();
  pending.ready(show);
  advance(PENDING_SHOW_MS);
  assert.equal(shown(), 0);
  assert.deepEqual(logged, []);
});
