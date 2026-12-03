// Where the Board draws its pages: rows of equal height that fit the width,
// which pages are drawn for a view, how a marquee chooses from those boxes
// and scrolls at the edges, sizes, and the numbers under pages.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// The type check reaches the stories through these, though a test can't
// draw them.
import type {} from '../../../../scripts/pdf-bench/stories/board';
import type {} from '../../../../scripts/pdf-bench/stories/board-long';
import type {} from '../../../../scripts/pdf-bench/stories/board-mixed';
import type {} from '../../../../scripts/pdf-bench/stories/board-one';
import type {} from '../../../../scripts/pdf-bench/stories/board-three';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import {
  type Board,
  type BoardPage,
  boardOf,
  gapAt,
  rowsOf,
} from 'offlane-core/shared/pdf/board';
import {
  EDGE_SPEED,
  EDGE_ZONE,
  GRID_SPACE,
  WHEEL_STEP,
  cellAt,
  edgeSpeed,
  gridOf,
  heightFrom,
  numberUnder,
  pageAtTop,
  scrollToShow,
  stepHeight,
  topOfPage,
  wheelStep,
  windowOf,
} from '../../../shared/pdf/grid';
import { marquee, rectFrom } from '../../../shared/pdf/select';
import {
  CAPTION_HEIGHT,
  THUMB_PAD,
  cellSize,
  thumbHeights,
} from '../../../shared/pdf/thumb';
import type { Turn } from 'offlane-core/shared/pdf/types';

const a4: [number, number] = [595, 842];
const across: [number, number] = [842, 595];

const page = (
  key: string,
  size: [number, number] = a4,
  turn: Turn = 0,
): BoardPage => ({ key, doc: 'd'.repeat(16), page: 0, turn, size });

const pages = (n: number, size: [number, number] = a4) =>
  Array.from({ length: n }, (_, i) => page(`p${i}`, size));

const rowHeight = (height: number) => height + 2 * THUMB_PAD + CAPTION_HEIGHT;

describe('the rows', () => {
  test('nothing for no pages', () => {
    const grid = gridOf([], 1000, 140);
    assert.deepEqual(grid.rows, []);
    assert.deepEqual(grid.boxes, []);
    assert.equal(grid.height, 0);
  });

  test('as many pages to a row as fit, with the same space between', () => {
    const width = cellSize(a4, 0, 140).width;
    // Room for exactly four, with three spaces between.
    const room = 4 * width + 3 * GRID_SPACE.across;
    const grid = gridOf(pages(10), room + 2 * GRID_SPACE.side, 140);
    assert.deepEqual(
      grid.rows.map((row) => row.count),
      [4, 4, 2],
    );
    const first = grid.boxes.slice(0, 4);
    for (let i = 1; i < first.length; i++)
      assert.equal(
        first[i].x - (first[i - 1].x + first[i - 1].w),
        GRID_SPACE.across + 2 * THUMB_PAD,
      );
    // One pixel less and the fourth goes to the next row.
    const tighter = gridOf(pages(10), room + 2 * GRID_SPACE.side - 1, 140);
    assert.equal(tighter.rows[0].count, 3);
  });

  test('rows are evenly spaced, each as tall as a page and its number', () => {
    for (const height of thumbHeights) {
      const grid = gridOf(pages(30), 900, height);
      assert.equal(grid.rowHeight, rowHeight(height));
      grid.rows.forEach((row, r) =>
        assert.equal(
          row.y,
          GRID_SPACE.top + r * (rowHeight(height) + GRID_SPACE.down),
        ),
      );
      const last = grid.rows[grid.rows.length - 1];
      assert.equal(grid.height, last.y + rowHeight(height) + GRID_SPACE.bottom);
    }
  });

  test('each box is its page, turned, inside its cell', () => {
    const board = [
      page('a'),
      page('b', across),
      page('c', a4, 90),
      page('d', [100, 3000]),
    ];
    const grid = gridOf(board, 2000, 200);
    grid.boxes.forEach((box, i) => {
      const cell = cellSize(board[i].size, board[i].turn, 200);
      assert.equal(box.key, board[i].key);
      assert.equal(box.w, cell.width - 2 * THUMB_PAD);
      assert.equal(box.h, 200);
      assert.equal(box.y, grid.rows[0].y + THUMB_PAD);
      assert.deepEqual(cellAt(box), {
        x: box.x - THUMB_PAD,
        y: grid.rows[0].y,
      });
    });
    // Turned across, a portrait page is as wide as a landscape one.
    assert.equal(grid.boxes[2].w, grid.boxes[1].w);
  });

  test('a page wider than the Board still has a row of its own', () => {
    const grid = gridOf(
      [page('a'), page('wide', [6000, 100]), page('b')],
      200,
      280,
    );
    assert.deepEqual(
      grid.rows.map((row) => row.count),
      [1, 1, 1],
    );
    // And a Board with no width yet puts each page on a row.
    assert.equal(gridOf(pages(5), 0, 96).rows.length, 5);
  });

  test('a row of each page, and rowsOf reads the same rows back', () => {
    const board = [
      ...pages(7),
      page('x', across),
      page('y', [300, 900]),
      ...pages(5).map((each) => ({ ...each, key: `q${each.key}` })),
    ];
    const grid = gridOf(board, 760, 140);
    const read = rowsOf(grid.boxes);
    assert.deepEqual(
      read.map((row) => row.length),
      grid.rows.map((row) => row.count),
    );
    grid.rowOf.forEach((r, i) => {
      const row = grid.rows[r];
      assert.ok(i >= row.first && i < row.first + row.count);
    });
  });

  test('pages are left in order, along each row then down', () => {
    const grid = gridOf(pages(50), 1000, 96);
    for (let i = 1; i < grid.boxes.length; i++) {
      const [a, b] = [grid.boxes[i - 1], grid.boxes[i]];
      assert.ok(b.y > a.y || (b.y === a.y && b.x > a.x));
    }
  });

  test('5,000 pages are laid out quickly', () => {
    const many = pages(5000);
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      gridOf(many, 1172, 140);
      best = Math.min(best, performance.now() - started);
    }
    assert.ok(best < 50, `${best} ms`);
  });
});

describe('the pages drawn for a view', () => {
  // 10 pages to a row.
  const grid = gridOf(
    pages(500),
    10 * cellSize(a4, 0, 140).width +
      9 * GRID_SPACE.across +
      2 * GRID_SPACE.side,
    140,
  );
  const pitch = rowHeight(140) + GRID_SPACE.down;

  test('every page in view, and whole rows each side', () => {
    const drawn = windowOf(grid, 0, 3 * pitch);
    assert.equal(drawn.seenFirst, 0);
    // Rows start below the space at the top, so three rows' height ends
    // in the third.
    assert.equal(drawn.seenLast, 30);
    assert.equal(drawn.first, 0);
    assert.ok(drawn.last > drawn.seenLast);
    assert.equal(drawn.last % 10, 0);
  });

  test('never more than the limit beyond the view', () => {
    for (const top of [0, 1, pitch * 7.5, pitch * 20, grid.height - 500]) {
      for (const beyond of [0, 10, 25, 60]) {
        const drawn = windowOf(grid, top, 600, beyond);
        const extra =
          drawn.seenFirst - drawn.first + (drawn.last - drawn.seenLast);
        assert.ok(extra <= beyond, `${extra} > ${beyond}`);
        assert.ok(drawn.first <= drawn.seenFirst);
        assert.ok(drawn.last >= drawn.seenLast);
      }
    }
  });

  test('rows go on both sides, in turn', () => {
    const drawn = windowOf(grid, pitch * 20, 2 * pitch, 40);
    assert.equal(drawn.seenFirst - drawn.first, 20);
    assert.equal(drawn.last - drawn.seenLast, 20);
  });

  test('at an end, the rows go the other way', () => {
    const drawn = windowOf(grid, 0, pitch, 40);
    assert.equal(drawn.first, 0);
    assert.equal(drawn.last - drawn.seenLast, 40);
    const end = windowOf(grid, grid.height, pitch, 40);
    assert.equal(end.last, 500);
    assert.equal(end.seenFirst - end.first, 40);
  });

  test('a view past the end or with no rows draws what there is', () => {
    assert.deepEqual(windowOf(gridOf([], 800, 140), 0, 600), {
      first: 0,
      last: 0,
      seenFirst: 0,
      seenLast: 0,
    });
    const few = gridOf(pages(3), 2000, 140);
    assert.deepEqual(windowOf(few, 5000, 600), {
      first: 0,
      last: 3,
      seenFirst: 0,
      seenLast: 3,
    });
    assert.equal(windowOf(few, -100, -5).last, 3);
  });

  test('scrolls only as far as needed to show a page', () => {
    const view = 3 * pitch;
    // In view already.
    assert.equal(scrollToShow(grid, 15, 0, view), 0);
    // Below: its row's bottom comes to the bottom of the view.
    const below = scrollToShow(grid, 105, 0, view);
    const row = grid.rows[10];
    assert.equal(below, row.y + grid.rowHeight + GRID_SPACE.down - view);
    // Above: its row comes to the top.
    assert.equal(
      scrollToShow(grid, 5, pitch * 10, view),
      grid.rows[0].y - GRID_SPACE.down,
    );
    // A view smaller than a row shows the row's top.
    const tiny = scrollToShow(grid, 105, 0, 50);
    assert.equal(tiny, row.y - GRID_SPACE.down);
    // A place not on the Board leaves the view.
    assert.equal(scrollToShow(grid, 9999, 77, view), 77);
  });

  test('the page at the top is found again at another size', () => {
    const top = pitch * 12 + 30;
    const first = pageAtTop(grid, top);
    assert.equal(first, 120);
    const bigger = gridOf(pages(500), 900, 280);
    const back = topOfPage(bigger, first);
    assert.equal(pageAtTop(bigger, back), bigger.rows[bigger.rowOf[120]].first);
    // Found the same way again and again, it never drifts.
    let at = first;
    for (const height of [96, 280, 140, 200, 96, 280] as const) {
      const each = gridOf(pages(500), 900, height);
      const found = pageAtTop(each, topOfPage(each, at));
      assert.equal(found, each.rows[each.rowOf[at]].first);
      at = found;
    }
    assert.ok(at > 100);
    assert.equal(topOfPage(bigger, 0), 0);
    assert.equal(pageAtTop(bigger, 0), 0);
    assert.equal(topOfPage(bigger, 99_999), 0);
  });
});

describe('a marquee over the Board’s boxes', () => {
  const board: Board = boardOf(pages(40));
  const grid = gridOf(board.pages, 800, 140);

  test('chooses the pages it touches, in the Board’s order', () => {
    const [a, b] = [grid.boxes[1], grid.boxes[3]];
    // From the middle of the second page to the middle of the fourth,
    // drawn backwards.
    const rect = rectFrom(
      { x: b.x + b.w / 2, y: b.y + b.h / 2 },
      { x: a.x + a.w / 2, y: a.y + 10 },
    );
    const chosen = marquee(board, rect, grid.boxes, false);
    assert.deepEqual(chosen.selected, ['p1', 'p2', 'p3']);
    assert.equal(chosen.focus, 'p1');
  });

  test('the space between pages and rows chooses nothing', () => {
    const [a, b] = [grid.boxes[0], grid.boxes[1]];
    const between = rectFrom(
      { x: a.x + a.w + 1, y: a.y },
      { x: b.x - 1, y: a.y + a.h },
    );
    assert.deepEqual(marquee(board, between, grid.boxes, false).selected, []);
    // The numbers under a row are not its pages.
    const under = rectFrom(
      { x: 0, y: a.y + a.h + 1 },
      { x: 800, y: a.y + a.h + CAPTION_HEIGHT },
    );
    assert.deepEqual(marquee(board, under, grid.boxes, false).selected, []);
  });

  test('down across rows chooses each row’s pages it touches', () => {
    const perRow = grid.rows[0].count;
    const first = grid.boxes[0];
    const below = grid.boxes[perRow * 2];
    const rect = rectFrom(
      { x: first.x, y: first.y },
      { x: first.x + 1, y: below.y + 1 },
    );
    assert.deepEqual(marquee(board, rect, grid.boxes, false).selected, [
      'p0',
      `p${perRow}`,
      `p${perRow * 2}`,
    ]);
  });

  test('scrolls near the edges, faster nearer, fastest past', () => {
    assert.equal(edgeSpeed(400, 0, 800), 0);
    assert.equal(edgeSpeed(EDGE_ZONE + 1, 0, 800), 0);
    const slow = edgeSpeed(800 - EDGE_ZONE + 4, 0, 800);
    const fast = edgeSpeed(800 - 4, 0, 800);
    assert.ok(slow > 0 && fast > slow);
    assert.equal(edgeSpeed(900, 0, 800), EDGE_SPEED);
    assert.equal(edgeSpeed(-50, 0, 800), -EDGE_SPEED);
    assert.ok(edgeSpeed(10, 0, 800) < 0);
    // A view offset in the window.
    assert.equal(edgeSpeed(148 + 400, 148, 948), 0);
    assert.ok(edgeSpeed(150, 148, 948) < 0);
    // A short view keeps a middle that doesn't scroll.
    assert.equal(edgeSpeed(50, 0, 100), 0);
    assert.equal(edgeSpeed(0, 0, 0), 0);
  });

  test('a drop point finds a gap among the same boxes', () => {
    const b = grid.boxes[2];
    const gap = gapAt({ x: b.x - 2, y: b.y + 5 }, grid.boxes);
    assert.equal(gap?.before, 'p2');
  });
});

describe('sizes', () => {
  test('step through the list and stop at its ends', () => {
    assert.equal(stepHeight(96, 1), 140);
    assert.equal(stepHeight(140, 1), 200);
    assert.equal(stepHeight(280, 1), 280);
    assert.equal(stepHeight(96, -1), 96);
    assert.equal(stepHeight(200, -1), 140);
  });

  test('a remembered size is used only if it is one of them', () => {
    assert.equal(heightFrom('200'), 200);
    assert.equal(heightFrom(280), 280);
    for (const bad of [
      null,
      undefined,
      '',
      '150',
      ' 200',
      '1e3',
      'NaN',
      {},
      96.5,
    ])
      assert.equal(heightFrom(bad), 140);
  });

  test('⌥ and the wheel gather small scrolls into one step', () => {
    let gathered = 0;
    const steps: number[] = [];
    for (let i = 0; i < 12; i++) {
      const step = wheelStep(gathered, -10);
      gathered = step.gathered;
      if (step.by !== 0) steps.push(step.by);
    }
    assert.deepEqual(steps, [1, 1]);
    assert.deepEqual(wheelStep(0, WHEEL_STEP), { gathered: 0, by: -1 });
    assert.deepEqual(wheelStep(0, -WHEEL_STEP * 5), { gathered: 0, by: 1 });
    assert.deepEqual(wheelStep(20, Number.NaN), { gathered: 20, by: 0 });
    // Back and forth cancels out.
    assert.deepEqual(wheelStep(wheelStep(0, 40).gathered, -40), {
      gathered: 0,
      by: 0,
    });
  });
});

describe('the number under a page', () => {
  test('its place on the Board when the PDF only counts', () => {
    assert.equal(numberUnder('1', 0, 0), '1');
    assert.equal(numberUnder('1', 0, 6), '7');
    assert.equal(numberUnder(undefined, 3, 2), '3');
    assert.equal(numberUnder('', 3, 2), '3');
  });

  test('the PDF’s own label when it gives one', () => {
    assert.equal(numberUnder('iv', 3, 9), 'iv');
    assert.equal(numberUnder('1', 2, 0), '1');
    assert.equal(numberUnder('A-2', 1, 1), 'A-2');
  });
});

describe('the Board’s stories', () => {
  test('build, with the Board’s classes in the styles', async () => {
    for (const story of ['board', 'board-long']) {
      const built = await buildStory(story);
      assert.ok(built.has('story.js'));
      const css = new TextDecoder().decode(built.get('app.css')!.body);
      assert.match(css, /\.accent-brand\b/);
      assert.match(css, /\.group-hover\\:opacity-100\b/);
    }
  });
});
