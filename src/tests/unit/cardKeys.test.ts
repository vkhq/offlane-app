// SPDX-License-Identifier: GPL-3.0-or-later
// Where the arrow keys go among Home's tools, by where they are drawn.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type ArrowPress,
  type Box,
  arrowTarget,
} from '../../renderer/components/cardKeys';

const press = (key: string, more: Partial<ArrowPress> = {}): ArrowPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...more,
});
const card = (column: number, row: number): Box => ({
  left: column * 124,
  top: row * 200,
  width: 100,
  height: 100,
});

// Two rows of one group, a group of one, then a row of four.
const boxes = [
  ...[0, 1, 2, 3].map((column) => card(column, 0)),
  ...[0, 1].map((column) => card(column, 1)),
  card(0, 2),
  ...[0, 1, 2, 3].map((column) => card(column, 3)),
];
const go = (key: string, at: number) => arrowTarget(press(key), boxes, at);

describe('the arrow keys among Home’s cards', () => {
  test('→ and ← go to the next and the one before, across rows', () => {
    assert.equal(go('ArrowRight', 0), 1);
    assert.equal(go('ArrowRight', 3), 4);
    assert.equal(go('ArrowLeft', 4), 3);
  });

  test('↓ and ↑ go to the nearest in the row beside, across groups', () => {
    assert.equal(go('ArrowDown', 1), 5);
    assert.equal(go('ArrowDown', 3), 5);
    assert.equal(go('ArrowDown', 5), 6);
    assert.equal(go('ArrowUp', 9), 6);
    assert.equal(go('ArrowUp', 5), 1);
  });

  test('nothing is past either end, so the key stays the page’s', () => {
    assert.equal(go('ArrowLeft', 0), null);
    assert.equal(go('ArrowUp', 2), null);
    assert.equal(go('ArrowRight', 10), null);
    assert.equal(go('ArrowDown', 8), null);
  });

  test('a card grown in focus is still in its row', () => {
    const grown = boxes.map((box, index) =>
      index === 1
        ? { left: box.left - 2, top: box.top - 2, width: 104, height: 104 }
        : box,
    );
    assert.equal(arrowTarget(press('ArrowDown'), grown, 1), 5);
    assert.equal(arrowTarget(press('ArrowUp'), grown, 1), null);
  });

  test('a row scrolled sideways goes to what is drawn under it', () => {
    // The second row has been scrolled by two cards.
    const scrolled = [
      ...[0, 1, 2, 3].map((column) => card(column, 0)),
      ...[-2, -1, 0, 1, 2, 3].map((column) => card(column, 1)),
    ];
    assert.equal(arrowTarget(press('ArrowDown'), scrolled, 0), 6);
  });

  test('in a list only ↓ and ↑ move', () => {
    const list = [0, 1, 2].map((row) => card(0, row));
    assert.equal(arrowTarget(press('ArrowDown'), list, 0, true), 1);
    assert.equal(arrowTarget(press('ArrowUp'), list, 2, true), 1);
    assert.equal(arrowTarget(press('ArrowRight'), list, 0, true), null);
  });

  test('other keys, keys held with another, and no card go nowhere', () => {
    assert.equal(go('Tab', 1), null);
    assert.equal(go('ArrowRight', -1), null);
    for (const held of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']) {
      assert.equal(
        arrowTarget(press('ArrowRight', { [held]: true }), boxes, 1),
        null,
      );
    }
  });
});
