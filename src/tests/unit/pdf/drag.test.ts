// Moving pages on the Board: what a drag picks up, the gap it would drop
// at, which pages part, what letting go does, the targets between pages and
// what Move To… makes of what is typed.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// The type check reaches the story through this, though a test can't draw
// it.
import type {} from '../../../../scripts/pdf-bench/stories/board-move';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import {
  type Board,
  type BoardPage,
  apply,
  boardOf,
  gapAt,
} from 'offlane-core/shared/pdf/board';
import {
  DRAG_START,
  GAP_WIDTH,
  carriedBy,
  copiesOf,
  dragBegins,
  dropCommand,
  gapNear,
  gapTargets,
  moveToCommand,
  partOf,
  pickedHeard,
} from '../../../shared/pdf/drag';
import { GRID_SPACE, gridOf } from '../../../shared/pdf/grid';
import { THUMB_PAD } from '../../../shared/pdf/thumb';

const DOC = 'doc_aaaaaaaaaaaaaaaa';

const page = (key: string, size: [number, number] = [600, 800]): BoardPage => ({
  key,
  doc: DOC,
  page: 0,
  turn: 0,
  size,
});

/** A Board of pages named a, b, c…, with these chosen. */
const boardOfLetters = (n: number, selected: string[] = []): Board => ({
  ...boardOf(
    Array.from({ length: n }, (_, i) => page(String.fromCharCode(97 + i))),
  ),
  selected,
});

const order = (board: Board) => board.pages.map(({ key }) => key).join('');

/** A Board of `n` portrait pages, keyed p0, p1…, laid out `width` wide at
 *  140 px. */
const gridFor = (n: number, width = 1000) => {
  const pages = Array.from({ length: n }, (_, i) => page(`p${i}`));
  return { pages, grid: gridOf(pages, width, 140) };
};

describe('starting a drag', () => {
  test('a press becomes a drag only once it has moved far enough', () => {
    const from = { x: 10, y: 10 };
    assert.equal(dragBegins(from, from), false);
    assert.equal(dragBegins(from, { x: 12, y: 12 }), false);
    assert.equal(dragBegins(from, { x: 10 + DRAG_START, y: 10 }), true);
    assert.equal(dragBegins(from, { x: 10, y: 10 - DRAG_START - 1 }), true);
  });

  test('a chosen page carries every chosen page, in the Board’s order', () => {
    const b = boardOfLetters(6, ['e', 'b', 'c']);
    const picked = carriedBy(b, 'c');
    assert.deepEqual(picked.keys, ['b', 'c', 'e']);
    assert.equal(picked.board.focus, 'c');
    assert.deepEqual(picked.board.selected, ['e', 'b', 'c']);
  });

  test('a page not chosen is carried alone and becomes the choice', () => {
    const b = boardOfLetters(6, ['a', 'b']);
    const picked = carriedBy(b, 'd');
    assert.deepEqual(picked.keys, ['d']);
    assert.deepEqual(picked.board.selected, ['d']);
    assert.equal(picked.board.anchor, 'd');
    assert.equal(picked.board.focus, 'd');
  });

  test('picking up what is already chosen and focused changes nothing', () => {
    const b = { ...boardOfLetters(4, ['b']), focus: 'b' };
    assert.equal(carriedBy(b, 'b').board, b);
  });

  test('a page that isn’t there picks up nothing', () => {
    const b = boardOfLetters(3, ['a']);
    const picked = carriedBy(b, 'zz');
    assert.deepEqual(picked.keys, []);
    assert.equal(picked.board, b);
  });
});

describe('the gap a drag would drop at', () => {
  test('agrees with gapAt over the whole Board, wherever the pointer is', () => {
    const { grid } = gridFor(40, 900);
    for (let y = -30; y < grid.height + 60; y += 17) {
      for (let x = -20; x < 940; x += 23) {
        const near = gapNear({ x, y }, grid);
        const all = gapAt({ x, y }, grid.boxes);
        assert.ok(near && all);
        assert.equal(near.before, all.before, `at ${x}, ${y}`);
        assert.equal(near.x, all.x);
        assert.equal(near.y, all.y);
      }
    }
  });

  test('says the place pages would take, and the row the line is in', () => {
    const { pages, grid } = gridFor(20, 900);
    const across = grid.rows[0].count;
    // At the end of the first row: before the first page of the second.
    const last = grid.boxes[across - 1];
    const end = gapNear({ x: last.x + last.w + 6, y: last.y + 10 }, grid);
    assert.equal(end?.before, pages[across].key);
    assert.equal(end?.at, across);
    assert.equal(end?.row, 0);
    // At the start of the second row: the same place, drawn in that row.
    const first = grid.boxes[across];
    const start = gapNear({ x: first.x - 4, y: first.y + 10 }, grid);
    assert.equal(start?.before, pages[across].key);
    assert.equal(start?.at, across);
    assert.equal(start?.row, 1);
    // Past the last page: the end.
    const final = grid.boxes[grid.boxes.length - 1];
    const after = gapNear({ x: 890, y: final.y + final.h + 30 }, grid);
    assert.equal(after?.before, null);
    assert.equal(after?.at, 20);
  });

  test('an empty Board has no gap', () => {
    assert.equal(gapNear({ x: 10, y: 10 }, gridOf([], 900, 140)), null);
  });

  test('finds the gap in a Board of 5,000 pages quickly', () => {
    const { grid } = gridFor(5000, 1200);
    let best = Infinity;
    for (let round = 0; round < 5; round++) {
      const started = performance.now();
      for (let i = 0; i < 200; i++)
        gapNear({ x: (i * 37) % 1200, y: (i * 911) % grid.height }, grid);
      best = Math.min(best, performance.now() - started);
    }
    // 200 pointer moves, with room for a busy machine.
    assert.ok(best < 50, `took ${best} ms`);
  });
});

describe('pages parting', () => {
  test('only pages in the gap’s row move, away from the gap', () => {
    const rowOf = [0, 0, 0, 0, 1, 1, 1, 1];
    const gap = { at: 2, row: 0 };
    assert.deepEqual(
      rowOf.map((_, place) => partOf(place, gap, rowOf)),
      [-1, -1, 1, 1, 0, 0, 0, 0],
    );
  });

  test('a gap at the end of a row moves the whole row left', () => {
    const rowOf = [0, 0, 0, 1, 1, 1];
    assert.deepEqual(
      rowOf.map((_, place) => partOf(place, { at: 3, row: 0 }, rowOf)),
      [-1, -1, -1, 0, 0, 0],
    );
    assert.deepEqual(
      rowOf.map((_, place) => partOf(place, { at: 3, row: 1 }, rowOf)),
      [0, 0, 0, 1, 1, 1],
    );
  });

  test('nothing moves without a gap', () => {
    assert.equal(partOf(0, null, [0]), 0);
  });
});

describe('letting go', () => {
  test('moves the carried pages to the gap', () => {
    const b = boardOfLetters(6, ['b', 'd']);
    const command = dropCommand(b, ['b', 'd'], 'f', false);
    assert.deepEqual(command, { do: 'move', keys: ['b', 'd'], before: 'f' });
    assert.equal(order(apply(b, command!)), 'acebdf');
  });

  test('to the end', () => {
    const b = boardOfLetters(4);
    const command = dropCommand(b, ['a'], null, false);
    assert.equal(order(apply(b, command!)), 'bcda');
  });

  test('dropped where they were, nothing happens', () => {
    const b = boardOfLetters(5);
    assert.equal(dropCommand(b, ['b', 'c'], 'b', false), null);
    assert.equal(dropCommand(b, ['b', 'c'], 'c', false), null);
    assert.equal(dropCommand(b, ['b', 'c'], 'd', false), null);
    assert.equal(dropCommand(b, ['e'], null, false), null);
  });

  test('pages gone meanwhile, or a gap that isn’t there, do nothing', () => {
    const b = boardOfLetters(4);
    assert.equal(dropCommand(b, ['x', 'y'], 'a', false), null);
    assert.equal(dropCommand(b, ['a'], 'zz', false), null);
  });

  test('pages taken away meanwhile are left out of the move', () => {
    const b = boardOfLetters(4);
    assert.deepEqual(dropCommand(b, ['x', 'd'], 'a', false), {
      do: 'move',
      keys: ['d'],
      before: 'a',
    });
  });

  test('with ⌥, copies go to the gap and the pages stay', () => {
    const b = boardOfLetters(4, ['a', 'c']);
    const command = dropCommand(b, ['c', 'a'], null, true);
    assert.equal(command?.do, 'insert');
    const after = apply(b, command!);
    assert.deepEqual(
      after.pages.map(({ key }) => key),
      ['a', 'b', 'c', 'd', 'a*1', 'c*1'],
    );
    assert.deepEqual(after.selected, ['a*1', 'c*1']);
  });

  test('with ⌥, copies dropped onto themselves are still copies', () => {
    const b = boardOfLetters(3);
    const after = apply(b, dropCommand(b, ['b'], 'b', true)!);
    assert.equal(after.pages.length, 4);
    assert.equal(after.pages[1].key, 'b*1');
    assert.equal(after.pages[2].key, 'b');
  });
});

describe('copies', () => {
  test('get keys no page has, named after what they copy', () => {
    const b: Board = boardOf([page('a'), page('a*1'), page('b*2'), page('c')]);
    const copies = copiesOf(b, ['a', 'a*1', 'b*2']);
    assert.deepEqual(
      copies.map(({ key }) => key),
      ['a*2', 'a*3', 'b*1'],
    );
  });

  test('are new pages, with sizes of their own', () => {
    const b = boardOf([page('a', [100, 200])]);
    const [copy] = copiesOf(b, ['a']);
    assert.deepEqual(copy.size, [100, 200]);
    assert.notEqual(copy.size, b.pages[0].size);
    assert.equal(copy.doc, DOC);
  });
});

describe('targets between pages', () => {
  test('one before each page and one after each row', () => {
    const { pages, grid } = gridFor(10, 700);
    const targets = gapTargets(grid, 0, 10);
    const rows = grid.rows.length;
    assert.equal(targets.length, 10 + rows);
    // Every gap is offered, the end included.
    const befores = new Set(targets.map((target) => target.before));
    for (const each of pages) assert.ok(befores.has(each.key));
    assert.ok(befores.has(null));
    // Ids tell the end of a row from the start of the next.
    assert.equal(new Set(targets.map(({ id }) => id)).size, targets.length);
  });

  test('sit in the space between pages, the width of it, as tall as a page', () => {
    const { grid } = gridFor(6, 2000);
    const targets = gapTargets(grid, 0, 6);
    const [a, b] = grid.boxes;
    const between = targets.find((target) => target.before === 'p1')!;
    const space = b.x - THUMB_PAD - (a.x + a.w + THUMB_PAD);
    assert.equal(space, GAP_WIDTH);
    assert.equal(between.x, (a.x + a.w + THUMB_PAD + b.x - THUMB_PAD) / 2);
    assert.equal(between.y, b.y);
    assert.equal(between.h, b.h);
    assert.ok(between.h >= 24);
    // The first is in the room at the left; the last, past the last page.
    const first = targets.find((target) => target.before === 'p0')!;
    assert.equal(first.x, GRID_SPACE.side / 2);
    const last = targets.find((target) => target.before === null)!;
    const end = grid.boxes[5];
    assert.equal(last.x, end.x + end.w + THUMB_PAD + GAP_WIDTH / 2);
  });

  test('only for the pages drawn', () => {
    const { grid } = gridFor(100, 700);
    const across = grid.rows[0].count;
    const targets = gapTargets(grid, across, 2 * across);
    assert.equal(targets.length, across + 1);
    assert.ok(targets.every(({ before }) => before !== 'p0'));
  });

  test('for cuts, only between two pages', () => {
    const { grid } = gridFor(10, 700);
    const targets = gapTargets(grid, 0, 10, true);
    const befores = targets.map(({ before }) => before);
    assert.ok(!befores.includes('p0'));
    assert.ok(!befores.includes(null));
    for (let i = 1; i < 10; i++) assert.ok(befores.includes(`p${i}`));
  });

  test('none for a Board with no pages, and a range past the end is safe', () => {
    assert.deepEqual(gapTargets(gridOf([], 700, 140), 0, 10), []);
    const { grid } = gridFor(3, 700);
    assert.equal(gapTargets(grid, -5, 99).length, 3 + grid.rows.length);
  });
});

describe('Move To…', () => {
  const b = boardOfLetters(6, ['b', 'c']);

  test('before or after a page by its number', () => {
    const before = moveToCommand(b, ['b', 'c'], 'before', '6');
    assert.ok('command' in before);
    assert.equal(order(apply(b, before.command)), 'adebcf');
    const after = moveToCommand(b, ['b', 'c'], 'after', ' 6 ');
    assert.ok('command' in after);
    assert.equal(order(apply(b, after.command)), 'adefbc');
  });

  test('to the start and the end, whatever is typed', () => {
    const start = moveToCommand(b, ['b', 'c'], 'start', 'nonsense');
    assert.ok('command' in start);
    assert.equal(order(apply(b, start.command)), 'bcadef');
    const end = moveToCommand(b, ['b', 'c'], 'end', '');
    assert.ok('command' in end);
    assert.equal(order(apply(b, end.command)), 'adefbc');
  });

  test('next to a page that moves too, the pages gather there', () => {
    const result = moveToCommand(b, ['b', 'e'], 'after', '2');
    assert.ok('command' in result);
    assert.equal(order(apply(b, result.command)), 'abecdf');
  });

  test('a number that isn’t a page says which numbers are', () => {
    for (const typed of ['', '0', '7', '-1', '2.5', 'two', '1e3', '9999999']) {
      const result = moveToCommand(b, ['b'], 'before', typed);
      assert.deepEqual(result, {
        problem: 'Type a page number from 1 to 6.',
      });
    }
    assert.deepEqual(moveToCommand(boardOfLetters(1), ['a'], 'after', '2'), {
      problem: 'Type 1, the only page.',
    });
  });

  test('pages already there say so', () => {
    assert.deepEqual(moveToCommand(b, ['b', 'c'], 'after', '1'), {
      problem: 'The pages are there already.',
    });
    assert.deepEqual(moveToCommand(b, ['a'], 'start', ''), {
      problem: 'The page is there already.',
    });
    assert.deepEqual(moveToCommand(b, ['f'], 'end', ''), {
      problem: 'The page is there already.',
    });
  });

  test('with nothing to move, says to choose first', () => {
    assert.deepEqual(moveToCommand(b, [], 'end', ''), {
      problem: 'Select pages to move first.',
    });
    assert.deepEqual(moveToCommand(b, ['zz'], 'end', ''), {
      problem: 'Select pages to move first.',
    });
  });
});

describe('what is heard', () => {
  test('picking up says how many and how to put them back', () => {
    assert.equal(pickedHeard(1), 'Picked up 1 page. Esc puts it back.');
    assert.equal(pickedHeard(3), 'Picked up 3 pages. Esc puts them back.');
  });
});

describe('the story', () => {
  test('builds', async () => {
    const built = await buildStory('board-move');
    assert.ok(built.has('story.js'));
  });
});
