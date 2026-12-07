import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  arrangeFallbacks,
  checkNoMatchRows,
  fallbackItems,
  type NoMatchChoice,
  noMatchChoices,
  type NoMatchRows,
} from 'offlane-core/shared/launcher/fallbacks';
import {
  hiddenWith,
  moveChange,
  movedOrder,
} from '../../shared/launcher/noMatch';

const choices: NoMatchChoice[] = [
  { id: 'fallback:files', title: 'Search Files', shown: true },
  { id: 'fallback:google', title: 'Search Google', shown: false },
  { id: 'fallback:define', title: 'Define Word', shown: true },
];

describe('the rows offered for whatever was typed, in Settings', () => {
  test('a row moves one place, and every row’s place is kept', () => {
    assert.deepEqual(movedOrder(choices, 'fallback:define', -1), [
      'fallback:files',
      'fallback:define',
      'fallback:google',
    ]);
    assert.deepEqual(movedOrder(choices, 'fallback:files', 1), [
      'fallback:google',
      'fallback:files',
      'fallback:define',
    ]);
  });

  test('a row at the end, or one there isn’t, changes nothing', () => {
    assert.equal(movedOrder(choices, 'fallback:files', -1), null);
    assert.equal(movedOrder(choices, 'fallback:define', 1), null);
    assert.equal(movedOrder(choices, 'fallback:maps', 1), null);
    assert.equal(moveChange(choices, 'fallback:files', -1), null);
    assert.equal(movedOrder([], 'fallback:files', 1), null);
  });

  test('a row is hidden or shown, the others as they were', () => {
    assert.deepEqual(hiddenWith(choices, 'fallback:files', false), [
      'fallback:files',
      'fallback:google',
    ]);
    assert.deepEqual(hiddenWith(choices, 'fallback:google', true), []);
    // Said again as it is already: nothing changes.
    assert.deepEqual(hiddenWith(choices, 'fallback:google', false), [
      'fallback:google',
    ]);
  });

  test('what is asked is a change the core takes, and lists as asked', () => {
    let setting: NoMatchRows = { order: [], hidden: [] };
    const listed = () => noMatchChoices(fallbackItems, setting);
    const apply = (change: Partial<NoMatchRows> | null) => {
      assert.ok(change);
      setting = { ...setting, ...checkNoMatchRows(change) };
    };
    // Search Maps, the last of them, to the top: one place at a time.
    const last = fallbackItems.at(-1)!.id;
    for (let at = fallbackItems.length - 1; at > 0; at -= 1) {
      apply(moveChange(listed(), last, -1));
    }
    apply({ hidden: hiddenWith(listed(), fallbackItems[0].id, false) });
    assert.equal(listed()[0].id, last);
    const shown = arrangeFallbacks(fallbackItems, setting);
    assert.equal(shown[0].id, last);
    assert.equal(shown.length, fallbackItems.length - 1);
    assert.ok(!shown.some(({ id }) => id === fallbackItems[0].id));
  });
});
