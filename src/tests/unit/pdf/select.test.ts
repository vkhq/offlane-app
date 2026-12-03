import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type Board,
  type BoardPage,
  boardOf,
  type Box,
} from 'offlane-core/shared/pdf/board';
import {
  between,
  choose,
  click,
  marquee,
  rectFrom,
  selectAll,
  selectedInOrder,
  selectedPlaces,
  selectNone,
  selectPlaces,
  selectWhich,
  targetsOf,
  toggle,
} from '../../../shared/pdf/select';

const page = (key: string, more: Partial<BoardPage> = {}): BoardPage => ({
  key,
  doc: 'doc_aaaaaaaaaaaaaaaa',
  page: 0,
  turn: 0,
  size: [595, 842],
  ...more,
});
const boardWith = (n: number, more: Partial<Board> = {}): Board => ({
  ...boardOf(
    Array.from({ length: n }, (_, i) => page(String.fromCharCode(97 + i))),
  ),
  ...more,
});
const none = { meta: false, shift: false };
const meta = { meta: true, shift: false };
const shift = { meta: false, shift: true };
const both = { meta: true, shift: true };

/** Boxes for a grid of 100 × 140 pages, 20 apart, 3 to a row. */
const boxesOf = (board: Board): Box[] =>
  board.pages.map(({ key }, i) => ({
    key,
    x: 20 + (i % 3) * 120,
    y: 20 + Math.floor(i / 3) * 180,
    w: 100,
    h: 140,
  }));

describe('select: click', () => {
  test('a click chooses one page only', () => {
    const board = click(boardWith(4, { selected: ['a', 'b'] }), 'c', none);
    assert.deepEqual(board.selected, ['c']);
    assert.equal(board.anchor, 'c');
    assert.equal(board.focus, 'c');
  });
  test('⌘-click adds a page', () => {
    const board = click(boardWith(4, { selected: ['a'] }), 'c', meta);
    assert.deepEqual(board.selected, ['a', 'c']);
  });
  test('⌘-click takes a chosen page away', () => {
    const board = click(boardWith(4, { selected: ['a', 'c'] }), 'a', meta);
    assert.deepEqual(board.selected, ['c']);
    assert.equal(board.anchor, 'a');
  });
  test('⌘-click keeps the order pages were chosen in', () => {
    let board = click(boardWith(4), 'd', meta);
    board = click(board, 'a', meta);
    assert.deepEqual(board.selected, ['d', 'a']);
    assert.deepEqual(selectedInOrder(board), ['a', 'd']);
  });
  test('⇧-click chooses from the anchor', () => {
    const board = click(
      boardWith(6, { selected: ['b'], anchor: 'b' }),
      'e',
      shift,
    );
    assert.deepEqual(board.selected, ['b', 'c', 'd', 'e']);
    assert.equal(board.anchor, 'b');
    assert.equal(board.focus, 'e');
  });
  test('⇧-click backwards', () => {
    const board = click(boardWith(6, { anchor: 'e' }), 'b', shift);
    assert.deepEqual(board.selected, ['b', 'c', 'd', 'e']);
  });
  test('a second ⇧-click from the same anchor replaces the range', () => {
    let board = click(boardWith(6, { anchor: 'c' }), 'f', shift);
    board = click(board, 'a', shift);
    assert.deepEqual(board.selected, ['a', 'b', 'c']);
  });
  test('⇧-click with no anchor starts from the focus', () => {
    const board = click(boardWith(6, { focus: 'b' }), 'd', shift);
    assert.deepEqual(board.selected, ['b', 'c', 'd']);
    assert.equal(board.anchor, 'b');
  });
  test('⇧-click with no anchor or focus chooses the page', () => {
    const board = click(boardWith(6), 'd', shift);
    assert.deepEqual(board.selected, ['d']);
  });
  test('⇧-click with an anchor that went uses the focus', () => {
    const board = click(boardWith(6, { anchor: 'x', focus: 'a' }), 'b', shift);
    assert.deepEqual(board.selected, ['a', 'b']);
  });
  test('⌘⇧-click adds the range to what was chosen', () => {
    const board = click(
      boardWith(8, { selected: ['a'], anchor: 'd' }),
      'f',
      both,
    );
    assert.deepEqual(board.selected, ['a', 'd', 'e', 'f']);
  });
  test('a click on an unknown page changes nothing', () => {
    const board = boardWith(3);
    assert.equal(click(board, 'x', none), board);
  });
  test('Space toggles', () => {
    const on = toggle(boardWith(3), 'b');
    assert.deepEqual(on.selected, ['b']);
    assert.deepEqual(toggle(on, 'b').selected, []);
  });
});

describe('select: by kind', () => {
  test('all', () => {
    const board = selectAll(boardWith(4));
    assert.deepEqual(board.selected, ['a', 'b', 'c', 'd']);
    assert.equal(board.anchor, 'a');
  });
  test('all of nothing', () => {
    assert.deepEqual(selectAll(boardOf([])).selected, []);
  });
  test('none keeps focus', () => {
    const board = selectNone(
      boardWith(3, { selected: ['a'], anchor: 'a', focus: 'b' }),
    );
    assert.deepEqual(board.selected, []);
    assert.equal(board.anchor, null);
    assert.equal(board.focus, 'b');
  });
  test('none of nothing is the same Board', () => {
    const board = boardWith(3);
    assert.equal(selectNone(board), board);
  });
  test('odd pages, counted from 1', () => {
    assert.deepEqual(selectWhich(boardWith(5), 'odd').selected, [
      'a',
      'c',
      'e',
    ]);
  });
  test('even pages', () => {
    assert.deepEqual(selectWhich(boardWith(5), 'even').selected, ['b', 'd']);
  });
  test('landscape pages, as seen', () => {
    const board = boardOf([
      page('a'),
      page('b', { size: [842, 595] }),
      page('c', { turn: 90 }),
      page('d', { size: [842, 595], turn: 270 }),
    ]);
    assert.deepEqual(selectWhich(board, 'landscape').selected, ['b', 'c']);
    assert.deepEqual(selectWhich(board, 'portrait').selected, ['a', 'd']);
  });
  test('choosing by kind keeps focus when nothing matches', () => {
    const board = selectWhich(boardWith(2, { focus: 'b' }), 'landscape');
    assert.deepEqual(board.selected, []);
    assert.equal(board.focus, 'b');
  });
  test('choose leaves out unknown keys and repeats', () => {
    assert.deepEqual(choose(boardWith(3), ['c', 'x', 'c', 'a']).selected, [
      'c',
      'a',
    ]);
  });
});

describe('select: places', () => {
  test('a typed range chooses by place', () => {
    assert.deepEqual(selectPlaces(boardWith(8), [1, 2, 3, 8]).selected, [
      'a',
      'b',
      'c',
      'h',
    ]);
  });
  test('places off the Board are left out', () => {
    assert.deepEqual(selectPlaces(boardWith(3), [0, 2, 4, -1, 2.5]).selected, [
      'b',
    ]);
  });
  test('the chosen places, lowest first', () => {
    assert.deepEqual(
      selectedPlaces(boardWith(8, { selected: ['h', 'a', 'c'] })),
      [1, 3, 8],
    );
  });
  test('a chosen key that went has no place', () => {
    assert.deepEqual(
      selectedPlaces(boardWith(3, { selected: ['x', 'b'] })),
      [2],
    );
  });
  test('a range and its places go both ways', () => {
    const board = selectPlaces(boardWith(10), [9, 2, 3, 4]);
    assert.deepEqual(selectedPlaces(board), [2, 3, 4, 9]);
  });
  test('between, either way', () => {
    assert.deepEqual(between(boardWith(5), 'b', 'd'), ['b', 'c', 'd']);
    assert.deepEqual(between(boardWith(5), 'd', 'b'), ['b', 'c', 'd']);
    assert.deepEqual(between(boardWith(5), 'd', 'x'), []);
  });
});

describe('select: targets', () => {
  test('the chosen pages, in the Board order', () => {
    assert.deepEqual(
      targetsOf(boardWith(4, { selected: ['d', 'b'], focus: 'a' })),
      ['b', 'd'],
    );
  });
  test('the focused page when none are chosen', () => {
    assert.deepEqual(targetsOf(boardWith(4, { focus: 'c' })), ['c']);
  });
  test('nothing when nothing is chosen or focused', () => {
    assert.deepEqual(targetsOf(boardWith(4)), []);
  });
  test('a focus that went is no target', () => {
    assert.deepEqual(targetsOf(boardWith(4, { focus: 'x' })), []);
  });
});

describe('select: marquee', () => {
  const board = boardWith(6);
  const boxes = boxesOf(board);

  test('the rectangle is the same whichever way it is drawn', () => {
    assert.deepEqual(rectFrom({ x: 50, y: 60 }, { x: 10, y: 20 }), {
      x: 10,
      y: 20,
      w: 40,
      h: 40,
    });
  });
  test('chooses the pages it touches', () => {
    const chosen = marquee(
      board,
      rectFrom({ x: 0, y: 0 }, { x: 150, y: 100 }),
      boxes,
      false,
    );
    assert.deepEqual(chosen.selected, ['a', 'b']);
    assert.equal(chosen.anchor, 'a');
    assert.equal(chosen.focus, 'a');
  });
  test('across two rows', () => {
    const chosen = marquee(
      board,
      rectFrom({ x: 150, y: 100 }, { x: 270, y: 300 }),
      boxes,
      false,
    );
    assert.deepEqual(chosen.selected, ['b', 'c', 'e', 'f']);
  });
  test('the gap between pages touches nothing', () => {
    const chosen = marquee(
      board,
      rectFrom({ x: 122, y: 0 }, { x: 138, y: 400 }),
      boxes,
      false,
    );
    assert.deepEqual(chosen.selected, []);
  });
  test('a marquee over nothing chooses nothing', () => {
    const start = { ...board, selected: ['a'], anchor: 'a' };
    const chosen = marquee(
      start,
      rectFrom({ x: 500, y: 0 }, { x: 600, y: 10 }),
      boxes,
      false,
    );
    assert.deepEqual(chosen.selected, []);
    assert.equal(chosen.anchor, null);
  });
  test('with ⌘ it adds to what was chosen at the start', () => {
    const start = { ...board, selected: ['f'] };
    const chosen = marquee(
      start,
      rectFrom({ x: 0, y: 0 }, { x: 30, y: 30 }),
      boxes,
      true,
    );
    assert.deepEqual(chosen.selected, ['f', 'a']);
  });
  test('dragging back lets a page go again', () => {
    const start = { ...board, selected: ['f'] };
    const wide = marquee(
      start,
      rectFrom({ x: 0, y: 0 }, { x: 270, y: 30 }),
      boxes,
      true,
    );
    assert.deepEqual(wide.selected, ['f', 'a', 'b', 'c']);
    const back = marquee(
      start,
      rectFrom({ x: 0, y: 0 }, { x: 30, y: 30 }),
      boxes,
      true,
    );
    assert.deepEqual(back.selected, ['f', 'a']);
  });
  test('with ⌘ over nothing keeps the anchor', () => {
    const start = { ...board, selected: ['f'], anchor: 'f' };
    const chosen = marquee(
      start,
      rectFrom({ x: 900, y: 0 }, { x: 901, y: 1 }),
      boxes,
      true,
    );
    assert.deepEqual(chosen.selected, ['f']);
    assert.equal(chosen.anchor, 'f');
  });
  test('boxes of pages not on the Board are left out', () => {
    const chosen = marquee(
      board,
      rectFrom({ x: 0, y: 0 }, { x: 999, y: 999 }),
      [...boxes, { key: 'x', x: 0, y: 0, w: 10, h: 10 }],
      false,
    );
    assert.deepEqual(chosen.selected, ['a', 'b', 'c', 'd', 'e', 'f']);
  });
  test('chosen pages come in the Board order whatever order the boxes are in', () => {
    const chosen = marquee(
      board,
      rectFrom({ x: 0, y: 0 }, { x: 999, y: 30 }),
      [...boxes].reverse(),
      false,
    );
    assert.deepEqual(chosen.selected, ['a', 'b', 'c']);
  });
});
