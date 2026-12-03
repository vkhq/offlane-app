import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  apply,
  type Board,
  type BoardPage,
  boardOf,
  type Box,
} from 'offlane-core/shared/pdf/board';
import {
  type BoardKeyAction,
  type BoardKeyEvent,
  boardKey,
} from '../../../shared/pdf/boardKeys';

const page = (key: string): BoardPage => ({
  key,
  doc: 'doc_aaaaaaaaaaaaaaaa',
  page: 0,
  turn: 0,
  size: [595, 842],
});
const boardWith = (n: number, more: Partial<Board> = {}): Board => ({
  ...boardOf(
    Array.from({ length: n }, (_, i) => page(String.fromCharCode(97 + i))),
  ),
  ...more,
});
/** Boxes for a grid of 100 × 140 pages, 20 apart, `across` to a row. */
const boxesOf = (board: Board, across = 4): Box[] =>
  board.pages.map(({ key }, i) => ({
    key,
    x: 20 + (i % across) * 120,
    y: 20 + Math.floor(i / across) * 180,
    w: 100,
    h: 140,
  }));

const press = (key: string, mods = ''): BoardKeyEvent => ({
  key,
  metaKey: mods.includes('⌘'),
  shiftKey: mods.includes('⇧'),
  altKey: mods.includes('⌥'),
  ctrlKey: mods.includes('⌃'),
});
const keyOn = (board: Board, key: string, mods = '', boxes?: Box[]) =>
  boardKey(press(key, mods), { board, boxes });

/** The Board a key leaves, whether it is a step or not. */
function after(board: Board, action: BoardKeyAction | null): Board {
  assert.ok(action, 'the key does something');
  if (action.do === 'board') return action.board;
  assert.equal(action.do, 'command');
  return apply(board, action.command);
}
const order = (board: Board) => board.pages.map(({ key }) => key).join('');

describe('board keys: focus', () => {
  const board = boardWith(8, { focus: 'b' });
  const boxes = boxesOf(board);

  test('→ moves focus without choosing', () => {
    const next = after(board, keyOn(board, 'ArrowRight'));
    assert.equal(next.focus, 'c');
    assert.deepEqual(next.selected, []);
  });
  test('← moves focus back', () => {
    assert.equal(after(board, keyOn(board, 'ArrowLeft')).focus, 'a');
  });
  test('← at the first page stays', () => {
    const first = { ...board, focus: 'a' };
    assert.equal(after(first, keyOn(first, 'ArrowLeft')).focus, 'a');
  });
  test('→ at the last page stays', () => {
    const last = { ...board, focus: 'h' };
    assert.equal(after(last, keyOn(last, 'ArrowRight')).focus, 'h');
  });
  test('↓ goes to the row below', () => {
    assert.equal(after(board, keyOn(board, 'ArrowDown', '', boxes)).focus, 'f');
  });
  test('↑ goes to the row above', () => {
    const low = { ...board, focus: 'g' };
    assert.equal(after(low, keyOn(low, 'ArrowUp', '', boxes)).focus, 'c');
  });
  test('↑ in the first row stays', () => {
    assert.equal(after(board, keyOn(board, 'ArrowUp', '', boxes)).focus, 'b');
  });
  test('↓ to a shorter row goes to the nearest page', () => {
    const six = boardWith(6, { focus: 'd' });
    assert.equal(
      after(six, keyOn(six, 'ArrowDown', '', boxesOf(six))).focus,
      'f',
    );
  });
  test('↓ without boxes acts as →', () => {
    assert.equal(after(board, keyOn(board, 'ArrowDown')).focus, 'c');
  });
  test('the first arrow with no focus focuses the first page', () => {
    const plain = boardWith(3);
    assert.equal(after(plain, keyOn(plain, 'ArrowRight')).focus, 'a');
  });
  test('the first arrow with no focus focuses the first chosen page', () => {
    const chosen = boardWith(5, { selected: ['d', 'c'] });
    assert.equal(after(chosen, keyOn(chosen, 'ArrowLeft')).focus, 'c');
  });
  test('Home and End', () => {
    assert.equal(after(board, keyOn(board, 'Home')).focus, 'a');
    assert.equal(after(board, keyOn(board, 'End')).focus, 'h');
  });
  test('⌘↑ and ⌘↓', () => {
    assert.equal(after(board, keyOn(board, 'ArrowUp', '⌘')).focus, 'a');
    assert.equal(after(board, keyOn(board, 'ArrowDown', '⌘')).focus, 'h');
  });
  test('⌘← and ⌘→ are not the Board’s', () => {
    assert.equal(keyOn(board, 'ArrowLeft', '⌘'), null);
  });
  test('moving focus is not a step', () => {
    assert.equal(keyOn(board, 'ArrowRight')?.do, 'board');
  });
});

describe('board keys: choosing', () => {
  test('⇧→ extends from the focus', () => {
    const board = boardWith(6, { focus: 'b' });
    let next = after(board, keyOn(board, 'ArrowRight', '⇧'));
    next = after(next, keyOn(next, 'ArrowRight', '⇧'));
    assert.deepEqual(next.selected, ['b', 'c', 'd']);
    assert.equal(next.anchor, 'b');
    assert.equal(next.focus, 'd');
  });
  test('⇧← after ⇧→ chooses fewer', () => {
    const board = boardWith(6, { focus: 'b' });
    let next = after(board, keyOn(board, 'ArrowRight', '⇧'));
    next = after(next, keyOn(next, 'ArrowRight', '⇧'));
    next = after(next, keyOn(next, 'ArrowLeft', '⇧'));
    assert.deepEqual(next.selected, ['b', 'c']);
  });
  test('⇧↓ extends a row', () => {
    const board = boardWith(8, { focus: 'a' });
    const next = after(board, keyOn(board, 'ArrowDown', '⇧', boxesOf(board)));
    assert.deepEqual(next.selected, ['a', 'b', 'c', 'd', 'e']);
  });
  test('⇧End chooses to the end', () => {
    const board = boardWith(4, { focus: 'b', anchor: 'b' });
    assert.deepEqual(after(board, keyOn(board, 'End', '⇧')).selected, [
      'b',
      'c',
      'd',
    ]);
  });
  test('Space chooses the focused page', () => {
    const board = boardWith(4, { focus: 'c', selected: ['a'] });
    assert.deepEqual(after(board, keyOn(board, ' ')).selected, ['a', 'c']);
  });
  test('Space again lets it go', () => {
    const board = boardWith(4, { focus: 'c', selected: ['c'] });
    assert.deepEqual(after(board, keyOn(board, ' ')).selected, []);
  });
  test('Space with no focus is not the Board’s', () => {
    assert.equal(keyOn(boardWith(3), ' '), null);
  });
  test('⌘A chooses every page', () => {
    const board = boardWith(4);
    assert.deepEqual(after(board, keyOn(board, 'a', '⌘')).selected, [
      'a',
      'b',
      'c',
      'd',
    ]);
  });
  test('Esc chooses none', () => {
    const board = boardWith(4, {
      selected: ['a', 'b'],
      anchor: 'a',
      focus: 'b',
    });
    const next = after(board, keyOn(board, 'Escape'));
    assert.deepEqual(next.selected, []);
    assert.equal(next.focus, 'b');
  });
  test('Esc with nothing chosen goes on to the app', () => {
    assert.equal(keyOn(boardWith(4), 'Escape'), null);
  });
});

describe('board keys: moving pages', () => {
  test('⌥→ moves the chosen page one place later', () => {
    const board = boardWith(5, { selected: ['b'], focus: 'b' });
    assert.equal(order(after(board, keyOn(board, 'ArrowRight', '⌥'))), 'acbde');
  });
  test('⌥← moves it one place earlier', () => {
    const board = boardWith(5, { selected: ['c'], focus: 'c' });
    assert.equal(order(after(board, keyOn(board, 'ArrowLeft', '⌥'))), 'acbde');
  });
  test('⌥ moves the focused page when none are chosen', () => {
    const board = boardWith(5, { focus: 'a' });
    assert.equal(order(after(board, keyOn(board, 'ArrowRight', '⌥'))), 'bacde');
  });
  test('⌥→ moves a block of pages together', () => {
    const board = boardWith(6, { selected: ['b', 'c'], focus: 'c' });
    assert.equal(
      order(after(board, keyOn(board, 'ArrowRight', '⌥'))),
      'adbcef',
    );
  });
  test('⌥← gathers a broken-up choice before its first page', () => {
    const board = boardWith(6, { selected: ['c', 'e'], focus: 'e' });
    assert.equal(
      order(after(board, keyOn(board, 'ArrowLeft', '⌥'))),
      'aceb' + 'df',
    );
  });
  test('⌥→ gathers a broken-up choice after its last page', () => {
    const board = boardWith(6, { selected: ['b', 'd'], focus: 'b' });
    assert.equal(
      order(after(board, keyOn(board, 'ArrowRight', '⌥'))),
      'acebdf',
    );
  });
  test('⌥← at the start is a move that changes nothing', () => {
    const board = boardWith(4, { selected: ['a'], focus: 'a' });
    assert.equal(after(board, keyOn(board, 'ArrowLeft', '⌥')), board);
  });
  test('⌥→ at the end is a move that changes nothing', () => {
    const board = boardWith(4, { selected: ['d'], focus: 'd' });
    assert.equal(after(board, keyOn(board, 'ArrowRight', '⌥')), board);
  });
  test('⌥↓ moves a row later', () => {
    const board = boardWith(8, { selected: ['b'], focus: 'b' });
    const next = after(board, keyOn(board, 'ArrowDown', '⌥', boxesOf(board)));
    assert.equal(
      next.pages.findIndex(({ key }) => key === 'b'),
      5,
    );
  });
  test('⌥↑ moves a row earlier', () => {
    const board = boardWith(8, { selected: ['g'], focus: 'g' });
    const next = after(board, keyOn(board, 'ArrowUp', '⌥', boxesOf(board)));
    assert.equal(
      next.pages.findIndex(({ key }) => key === 'g'),
      2,
    );
  });
  test('⌥↑ in the first row goes to the start', () => {
    const board = boardWith(8, { selected: ['c'], focus: 'c' });
    const next = after(board, keyOn(board, 'ArrowUp', '⌥', boxesOf(board)));
    assert.equal(order(next), 'cabdefgh');
  });
  test('⌥⌘↑ moves to the start', () => {
    const board = boardWith(5, { selected: ['d', 'e'], focus: 'd' });
    assert.equal(order(after(board, keyOn(board, 'ArrowUp', '⌥⌘'))), 'deabc');
  });
  test('⌥⌘↓ moves to the end', () => {
    const board = boardWith(5, { selected: ['a', 'c'], focus: 'a' });
    assert.equal(order(after(board, keyOn(board, 'ArrowDown', '⌥⌘'))), 'bdeac');
  });
  test('focus stays on the page that moved', () => {
    const board = boardWith(5, { selected: ['b'], focus: 'b' });
    assert.equal(after(board, keyOn(board, 'ArrowRight', '⌥')).focus, 'b');
  });
  test('⌥ with nothing chosen or focused is not the Board’s', () => {
    assert.equal(keyOn(boardWith(3), 'ArrowRight', '⌥'), null);
  });
  test('⌥⇧ arrows are not the Board’s', () => {
    assert.equal(keyOn(boardWith(3, { focus: 'a' }), 'ArrowRight', '⌥⇧'), null);
  });
});

describe('board keys: actions', () => {
  const board = boardWith(5, { selected: ['b', 'd'], focus: 'd' });

  test('⌫ removes the chosen pages', () => {
    assert.deepEqual(keyOn(board, 'Backspace'), {
      do: 'command',
      command: { do: 'remove', keys: ['b', 'd'] },
    });
  });
  test('Delete and ⌘⌫ remove too', () => {
    assert.equal(keyOn(board, 'Delete')?.do, 'command');
    assert.equal(keyOn(board, 'Backspace', '⌘')?.do, 'command');
  });
  test('⌫ removes the focused page when none are chosen', () => {
    assert.deepEqual(keyOn(boardWith(3, { focus: 'c' }), 'Backspace'), {
      do: 'command',
      command: { do: 'remove', keys: ['c'] },
    });
  });
  test('⌫ with nothing to remove is not the Board’s', () => {
    assert.equal(keyOn(boardWith(3), 'Backspace'), null);
  });
  test('R turns right', () => {
    assert.deepEqual(keyOn(board, 'r'), {
      do: 'command',
      command: { do: 'turn', keys: ['b', 'd'], by: 90 },
    });
  });
  test('⇧R turns left', () => {
    const action = keyOn(board, 'R', '⇧');
    assert.ok(action?.do === 'command' && action.command.do === 'turn');
    assert.equal(action.command.by, -90);
  });
  test('⌘R is never the Board’s', () => {
    assert.equal(keyOn(board, 'r', '⌘'), null);
    assert.equal(keyOn(board, 'R', '⌘⇧'), null);
  });
  test('⌘D duplicates', () => {
    assert.deepEqual(keyOn(board, 'd', '⌘'), {
      do: 'command',
      command: { do: 'duplicate', keys: ['b', 'd'] },
    });
  });
  test('D alone does nothing', () => {
    assert.equal(keyOn(board, 'd'), null);
  });
  test('↵ looks closely at the focused page', () => {
    assert.deepEqual(keyOn(board, 'Enter'), { do: 'look', key: 'd' });
  });
  test('↵ with no focus looks at the first chosen page', () => {
    assert.deepEqual(keyOn(boardWith(4, { selected: ['c', 'b'] }), 'Enter'), {
      do: 'look',
      key: 'b',
    });
  });
  test('↵ with nothing is not the Board’s', () => {
    assert.equal(keyOn(boardWith(4), 'Enter'), null);
  });
  test('⌘Z undoes and ⇧⌘Z redoes', () => {
    assert.deepEqual(keyOn(board, 'z', '⌘'), { do: 'undo' });
    assert.deepEqual(keyOn(board, 'z', '⌘⇧'), { do: 'redo' });
    assert.deepEqual(keyOn(board, 'Z', '⌘⇧'), { do: 'redo' });
  });
  test('⌘+ and ⌘− stay the app’s zoom', () => {
    assert.equal(keyOn(board, '+', '⌘'), null);
    assert.equal(keyOn(board, '-', '⌘'), null);
    assert.equal(keyOn(board, '=', '⌘'), null);
  });
  test('⌃ keys are never the Board’s', () => {
    assert.equal(keyOn(board, 'ArrowRight', '⌃'), null);
    assert.equal(keyOn(board, 'a', '⌃'), null);
  });
  test('letters the Board has no use for go on', () => {
    assert.equal(keyOn(board, 'x'), null);
    assert.equal(keyOn(board, 'Tab'), null);
  });
  test('an empty Board takes no keys', () => {
    assert.equal(keyOn(boardOf([]), 'ArrowRight'), null);
    assert.equal(keyOn(boardOf([]), 'a', '⌘'), null);
  });
});
