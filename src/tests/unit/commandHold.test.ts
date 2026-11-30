import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  COMMAND_HOLD_MS,
  CommandHold,
  rowOfKey,
  rowShortcut,
} from '../../shared/launcher/commandHold';

function setup() {
  const seen: boolean[] = [];
  let due: { fn: () => void; ms: number } | null = null;
  const hold = new CommandHold((shown) => seen.push(shown), {
    set: (fn, ms) => (due = { fn, ms }),
    clear: () => (due = null),
  });
  const fire = () => {
    const now = due;
    due = null;
    now?.fn();
  };
  return { hold, seen, fire, due: () => due };
}

describe('the keys rows show', () => {
  test('the first nine, counted across sections, and the key that runs each', () => {
    for (let index = 0; index < 9; index++) {
      const shortcut = rowShortcut(index);
      assert.equal(shortcut, `⌘${index + 1}`);
      // The key shown is the key that runs that row.
      assert.equal(rowOfKey(shortcut!.slice(1)), index);
    }
    assert.equal(rowShortcut(9), null);
    assert.equal(rowShortcut(-1), null);
    assert.equal(rowOfKey('0'), null);
    assert.equal(rowOfKey('k'), null);
  });
});

describe('⌘ held alone', () => {
  test('shows them after a moment, until it is let go', () => {
    const { hold, seen, fire, due } = setup();
    hold.down('Meta');
    assert.equal(due()?.ms, COMMAND_HOLD_MS);
    assert.deepEqual(seen, []);
    fire();
    assert.deepEqual(seen, [true]);
    hold.down('Meta', true);
    hold.up('Meta');
    assert.deepEqual(seen, [true, false]);
  });

  test('⌘K or ⌘Y pressed quickly don’t flash them', () => {
    const { hold, seen, fire } = setup();
    hold.down('Meta');
    hold.down('k');
    fire();
    hold.down('Meta');
    hold.down('y');
    fire();
    assert.deepEqual(seen, []);
  });

  test('another key, or losing the keys, puts them away', () => {
    const { hold, seen, fire } = setup();
    hold.down('Meta');
    fire();
    hold.down('1');
    assert.equal(hold.showing, false);
    hold.down('Meta');
    fire();
    hold.stop();
    assert.deepEqual(seen, [true, false, true, false]);
  });
});
