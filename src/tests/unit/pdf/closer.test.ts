import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type Board,
  type BoardPage,
  apply,
  boardOf,
} from 'offlane-core/shared/pdf/board';
import type { BoardKeyEvent } from '../../../shared/pdf/boardKeys';
import {
  CLOSE_PAD,
  type CloseZoom,
  FIT_MOST,
  closeLayout,
  closerKey,
  closerTitle,
  keepMiddle,
  lookingAt,
  neighbours,
  zoomStep,
} from '../../../shared/pdf/closer';

const page = (key: string, size: [number, number] = [595, 842]): BoardPage => ({
  key,
  doc: 'doc_aaaaaaaaaaaaaaaa',
  page: 0,
  turn: 0,
  size,
});
const boardWith = (n: number): Board =>
  boardOf(
    Array.from({ length: n }, (_, i) => page(String.fromCharCode(97 + i))),
  );
const press = (key: string, more: Partial<BoardKeyEvent> = {}) => ({
  key,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  ...more,
});
const keyOn = (
  board: Board,
  looked: string,
  event: BoardKeyEvent,
  zoom: CloseZoom = 'fit',
) => closerKey(event, { board, key: looked, zoom });

describe('how big a page is drawn closely', () => {
  const area = { width: 800 + 2 * CLOSE_PAD, height: 600 + 2 * CLOSE_PAD };

  test('fitted, a tall page fills the height', () => {
    const layout = closeLayout([595, 842], 0, 'fit', area);
    assert.equal(layout.box.height, 600);
    assert.equal(layout.box.width, Math.round((595 * 600) / 842));
    assert.equal(layout.picture.height, 600);
  });

  test('fitted, a wide page fills the width', () => {
    const layout = closeLayout([1600, 400], 0, 'fit', area);
    assert.equal(layout.box.width, 800);
    assert.equal(layout.box.height, 200);
  });

  test('turned a quarter, the box takes the turned shape and the picture keeps its own', () => {
    const layout = closeLayout([595, 842], 90, 'fit', area);
    assert.ok(layout.box.width > layout.box.height);
    assert.equal(layout.box.width, 800);
    assert.ok(Math.abs(layout.picture.height - layout.box.width) < 1);
    assert.ok(Math.abs(layout.picture.width - layout.box.height) < 1);
  });

  test('turned upside down, the shape is the page’s own', () => {
    const layout = closeLayout([595, 842], 180, 'fit', area);
    assert.ok(layout.box.height > layout.box.width);
    assert.equal(layout.turn, 180);
  });

  test('at 100% a point is a pixel, and at 200% two', () => {
    assert.deepEqual(closeLayout([595, 842], 0, 1, area).box, {
      width: 595,
      height: 842,
    });
    assert.deepEqual(closeLayout([595, 842], 0, 2, area).box, {
      width: 1190,
      height: 1684,
    });
    assert.equal(closeLayout([595, 842], 0, 2, area).scale, 2);
  });

  test('a real size ignores how much room there is', () => {
    const small = { width: 100, height: 100 };
    assert.equal(closeLayout([595, 842], 0, 1, small).box.width, 595);
  });

  test('a tiny page is not blown up past a limit', () => {
    const layout = closeLayout([50, 30], 0, 'fit', area);
    assert.equal(layout.scale, FIT_MOST);
    assert.equal(layout.box.width, 200);
  });

  test('no room at all still draws something', () => {
    const layout = closeLayout([595, 842], 0, 'fit', { width: 0, height: 0 });
    assert.ok(layout.box.width >= 1 && layout.box.height >= 1);
    assert.ok(Number.isFinite(layout.scale) && layout.scale > 0);
  });

  test('a page with no sense in its size is drawn as A4', () => {
    for (const size of [
      [0, 0],
      [Number.NaN, 842],
      [-5, 10],
      [Infinity, 2],
    ] as [number, number][]) {
      const layout = closeLayout(size, 0, 1, area);
      assert.deepEqual(layout.box, { width: 595, height: 842 });
    }
  });
});

describe('stepping through sizes', () => {
  test('goes up and down, and stays at the ends', () => {
    assert.equal(zoomStep('fit', 1), 1);
    assert.equal(zoomStep(1, 1), 2);
    assert.equal(zoomStep(2, 1), 2);
    assert.equal(zoomStep(2, -1), 1);
    assert.equal(zoomStep(1, -1), 'fit');
    assert.equal(zoomStep('fit', -1), 'fit');
  });
});

describe('which page is looked at', () => {
  test('the same one while it is there', () => {
    assert.equal(lookingAt(boardWith(4), 'c', 2), 'c');
  });

  test('once removed, the page that took its place', () => {
    const before = boardWith(4);
    const after = apply(before, { do: 'remove', keys: ['b'] });
    assert.equal(lookingAt(after, 'b', 1), 'c');
  });

  test('once the last page is removed, the one before it', () => {
    const after = apply(boardWith(4), { do: 'remove', keys: ['d'] });
    assert.equal(lookingAt(after, 'd', 3), 'c');
  });

  test('a page removed and brought back by undo is looked at again', () => {
    const before = boardWith(4);
    const after = apply(before, { do: 'remove', keys: ['b'] });
    assert.equal(lookingAt(after, 'b', 1), 'c');
    assert.equal(lookingAt(before, 'b', 1), 'b');
  });

  test('no pages left, none', () => {
    assert.equal(lookingAt(boardOf([]), 'a', 0), null);
  });

  test('a place that makes no sense is the first page', () => {
    assert.equal(lookingAt(boardWith(3), 'z', Number.NaN), 'a');
    assert.equal(lookingAt(boardWith(3), 'z', -4), 'a');
  });
});

describe('the pages beside', () => {
  test('the next first, then the one before', () => {
    assert.deepEqual(neighbours(boardWith(5), 'c'), ['d', 'b']);
  });

  test('at the ends, only one', () => {
    assert.deepEqual(neighbours(boardWith(5), 'a'), ['b']);
    assert.deepEqual(neighbours(boardWith(5), 'e'), ['d']);
  });

  test('alone, or gone, none', () => {
    assert.deepEqual(neighbours(boardWith(1), 'a'), []);
    assert.deepEqual(neighbours(boardWith(3), 'z'), []);
  });
});

describe('the title', () => {
  test('says the place', () => {
    assert.equal(closerTitle('3', 2, 12), 'Page 3 of 12');
  });

  test('gives the PDF’s own number, and the place', () => {
    assert.equal(closerTitle('iv', 3, 12), 'Page iv (4 of 12)');
  });
});

describe('keys while looking closely', () => {
  const board = boardWith(5);

  test('Esc closes', () => {
    assert.deepEqual(keyOn(board, 'c', press('Escape')), { do: 'close' });
  });

  test('← and → go to the page before and after', () => {
    assert.deepEqual(keyOn(board, 'c', press('ArrowLeft')), {
      do: 'go',
      key: 'b',
    });
    assert.deepEqual(keyOn(board, 'c', press('ArrowRight')), {
      do: 'go',
      key: 'd',
    });
  });

  test('at the ends, ← and → do nothing', () => {
    assert.equal(keyOn(board, 'a', press('ArrowLeft')), null);
    assert.equal(keyOn(board, 'e', press('ArrowRight')), null);
  });

  test('Home and End go to the first and last page', () => {
    assert.deepEqual(keyOn(board, 'c', press('Home')), { do: 'go', key: 'a' });
    assert.deepEqual(keyOn(board, 'c', press('End')), { do: 'go', key: 'e' });
  });

  test('↑ and ↓ are left to scroll the page', () => {
    assert.equal(keyOn(board, 'c', press('ArrowUp')), null);
    assert.equal(keyOn(board, 'c', press('ArrowDown')), null);
  });

  test('Space selects the page looked at, and again deselects it', () => {
    const action = keyOn(board, 'c', press(' '));
    assert.ok(action && action.do === 'board');
    assert.deepEqual(action.board.selected, ['c']);
    const again = keyOn(action.board, 'c', press(' '));
    assert.ok(again && again.do === 'board');
    assert.deepEqual(again.board.selected, []);
  });

  test('Space acts on this page, not on others selected', () => {
    const chosen = { ...board, selected: ['a', 'b'] };
    const action = keyOn(chosen, 'd', press(' '));
    assert.ok(action && action.do === 'board');
    assert.deepEqual(action.board.selected, ['a', 'b', 'd']);
  });

  test('R turns right and ⇧R left, this page only', () => {
    const chosen = { ...board, selected: ['a', 'b'] };
    assert.deepEqual(keyOn(chosen, 'c', press('r')), {
      do: 'command',
      command: { do: 'turn', keys: ['c'], by: 90 },
    });
    assert.deepEqual(keyOn(chosen, 'c', press('R', { shiftKey: true })), {
      do: 'command',
      command: { do: 'turn', keys: ['c'], by: -90 },
    });
  });

  test('⌫, Delete and ⌘⌫ remove this page', () => {
    const removing = {
      do: 'command',
      command: { do: 'remove', keys: ['c'] },
    };
    assert.deepEqual(keyOn(board, 'c', press('Backspace')), removing);
    assert.deepEqual(keyOn(board, 'c', press('Delete')), removing);
    assert.deepEqual(
      keyOn(board, 'c', press('Backspace', { metaKey: true })),
      removing,
    );
  });

  test('⌘Z undoes and ⇧⌘Z redoes', () => {
    assert.deepEqual(keyOn(board, 'c', press('z', { metaKey: true })), {
      do: 'undo',
    });
    assert.deepEqual(
      keyOn(board, 'c', press('Z', { metaKey: true, shiftKey: true })),
      { do: 'redo' },
    );
  });

  test('+ and − change the size, 0 fits, and the ends do nothing', () => {
    assert.deepEqual(keyOn(board, 'c', press('=')), { do: 'zoom', zoom: 1 });
    assert.deepEqual(keyOn(board, 'c', press('+', { shiftKey: true }), 1), {
      do: 'zoom',
      zoom: 2,
    });
    assert.equal(keyOn(board, 'c', press('+'), 2), null);
    assert.deepEqual(keyOn(board, 'c', press('-'), 2), {
      do: 'zoom',
      zoom: 1,
    });
    assert.equal(keyOn(board, 'c', press('-'), 'fit'), null);
    assert.deepEqual(keyOn(board, 'c', press('0'), 2), {
      do: 'zoom',
      zoom: 'fit',
    });
    assert.equal(keyOn(board, 'c', press('0'), 'fit'), null);
  });

  test('⌘+, ⌘− and ⌘R are left to the app', () => {
    for (const key of ['=', '+', '-', 'r', '0'])
      assert.equal(keyOn(board, 'c', press(key, { metaKey: true })), null);
  });

  test('⌃ and ⌥ keys are not taken', () => {
    for (const key of ['ArrowLeft', 'r', ' ', 'Backspace']) {
      assert.equal(keyOn(board, 'c', press(key, { ctrlKey: true })), null);
      assert.equal(keyOn(board, 'c', press(key, { altKey: true })), null);
    }
  });

  test('⇧ with arrows and Space is not taken', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', ' ', 'Backspace', 'Home'])
      assert.equal(keyOn(board, 'c', press(key, { shiftKey: true })), null);
  });

  test('other keys are left alone', () => {
    for (const key of ['a', 'Enter', 'Tab', 'PageDown', 'F5'])
      assert.equal(keyOn(board, 'c', press(key)), null);
  });

  test('a page no longer there only closes', () => {
    assert.deepEqual(keyOn(board, 'z', press('Escape')), { do: 'close' });
    assert.equal(keyOn(board, 'z', press('ArrowRight')), null);
    assert.equal(keyOn(board, 'z', press('r')), null);
  });
});

describe('keeping the middle as the size changes', () => {
  test('the point in the middle stays there', () => {
    // The middle of a page now 2000 wide, in a view 500 wide.
    assert.equal(keepMiddle(0.5, 2000, 500), 750);
  });

  test('never before the start or past the end', () => {
    assert.equal(keepMiddle(0, 2000, 500), 0);
    assert.equal(keepMiddle(1, 2000, 500), 1500);
  });

  test('content smaller than the view does not scroll', () => {
    assert.equal(keepMiddle(0.5, 300, 500), 0);
  });

  test('a share that makes no sense is the start', () => {
    assert.equal(keepMiddle(Number.NaN, 2000, 500), 0);
  });
});
