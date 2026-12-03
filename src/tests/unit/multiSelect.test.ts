import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ariaSelected,
  extendTicks,
  NO_TICKS,
  type Ticks,
  tickedInOrder,
  toggleTick,
} from '../../shared/launcher/multiSelect';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

const file = (
  name: string,
  more: Partial<LauncherItem> = {},
): LauncherItem => ({
  id: `file:/a/${name}`,
  source: 'file',
  title: name,
  actions: ['open'],
  ...more,
});
const app: LauncherItem = {
  id: 'app:x',
  source: 'app',
  title: 'X',
  actions: ['open'],
};
const out: LauncherItem = {
  ...file('made.mp3'),
  id: 'output:/b/made.mp3',
  source: 'output',
};
const folder = file('Movies', { folder: true });

const rows = [file('a.mov'), app, file('b.mov'), folder, out, file('c.mov')];
const names = (ticks: Ticks) =>
  tickedInOrder(ticks, rows).map(({ title }) => title);

/** Presses ⇧↓ (1) or ⇧↑ (−1) in turn, from row `start`. */
function press(start: number, steps: (1 | -1)[], ticks = NO_TICKS) {
  let now = { ticks, active: start };
  for (const step of steps)
    now = extendTicks(now.ticks, rows, now.active, step);
  return now;
}

describe('⇧↓ and ⇧↑ choose several files', () => {
  test('down, over rows that aren’t files', () => {
    const { ticks, active } = press(0, [1, 1]);
    assert.equal(active, 4);
    assert.deepEqual(names(ticks), ['a.mov', 'b.mov', 'made.mp3']);
  });

  test('up, and back down again chooses fewer', () => {
    const up = press(5, [-1, -1]);
    assert.equal(up.active, 2);
    assert.deepEqual(names(up.ticks), ['b.mov', 'made.mp3', 'c.mov']);
    const back = press(up.active, [1], up.ticks);
    assert.deepEqual(names(back.ticks), ['made.mp3', 'c.mov']);
  });

  test('from a row that isn’t a file, from the first file reached', () => {
    const { ticks, active } = press(1, [1]);
    assert.equal(active, 2);
    assert.deepEqual(names(ticks), ['b.mov']);
  });

  test('at the end, nothing moves', () => {
    const { ticks, active } = press(5, [1]);
    assert.deepEqual([ticks, active], [NO_TICKS, 5]);
  });

  test('rows that arrive meanwhile change nothing chosen', () => {
    const { ticks } = press(0, [1]);
    const later = [file('new.mov'), ...rows];
    assert.deepEqual(
      tickedInOrder(ticks, later).map(({ title }) => title),
      ['a.mov', 'b.mov'],
    );
    // And extending goes on from where it began.
    const more = extendTicks(ticks, later, 3, 1);
    assert.deepEqual(
      tickedInOrder(more.ticks, later).map(({ title }) => title),
      ['a.mov', 'b.mov', 'made.mp3'],
    );
  });
});

describe('⌘-click', () => {
  test('chooses a file, or no longer, keeping the others', () => {
    let ticks = toggleTick(NO_TICKS, rows[5]);
    ticks = toggleTick(ticks, rows[0]);
    // Held in the list's order, not the order chosen.
    assert.deepEqual(names(ticks), ['a.mov', 'c.mov']);
    ticks = toggleTick(ticks, rows[5]);
    assert.deepEqual(names(ticks), ['a.mov']);
  });

  test('never an app or a folder', () => {
    assert.equal(toggleTick(NO_TICKS, app), NO_TICKS);
    assert.equal(toggleTick(NO_TICKS, folder), NO_TICKS);
  });

  test('then ⇧↓ extends from the file last clicked, as in Finder', () => {
    const ticks = toggleTick(NO_TICKS, rows[0]);
    const { ticks: more } = extendTicks(ticks, rows, 4, 1);
    assert.deepEqual(names(more), ['a.mov', 'b.mov', 'made.mp3', 'c.mov']);
  });
});

test('what a screen reader is told is selected', () => {
  assert.equal(ariaSelected(rows[0], true, NO_TICKS), true);
  assert.equal(ariaSelected(rows[2], false, NO_TICKS), false);
  const ticks = toggleTick(NO_TICKS, rows[2]);
  assert.equal(ariaSelected(rows[0], true, ticks), false);
  assert.equal(ariaSelected(rows[2], false, ticks), true);
});
