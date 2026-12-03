// Finding words in the Viewer and going to links: finds placed on the
// Viewer's own pages, going through them, the words that count them, keys,
// where a box on a page is drawn at every turn and zoom, and scrolling one
// into view.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type FindPage,
  REVEAL_ROOM,
  boxOnView,
  fieldFindKey,
  firstFrom,
  foundOn,
  foundWords,
  isCapped,
  linkScroll,
  placesFound,
  revealScroll,
  stepFound,
  viewerFindKey,
} from '../../../shared/pdf/find';
import type { Box } from 'offlane-core/shared/pdf/jobs';
import { MAX_HITS, type Hit } from 'offlane-core/shared/pdf/text';
import type { Turn } from 'offlane-core/shared/pdf/types';
import { type ViewPage, layoutOf } from 'offlane-core/shared/pdf/view';

const a = 'doc_aaaaaaaaaaaaaaaa';
const b = 'doc_bbbbbbbbbbbbbbbb';

const hit = (page: number, x = 0): Hit => ({ page, boxes: [[x, 0, 10, 10]] });

describe('finds on the Viewer’s pages', () => {
  test('in the pages’ order, across PDFs; twice for a page shown twice', () => {
    const pages: FindPage[] = [
      { doc: b, page: 0 },
      { doc: a, page: 2 },
      { doc: null, page: 0 },
      { doc: a, page: 0 },
      { doc: a, page: 2 },
    ];
    const hits = new Map([
      [a, [hit(0), hit(2, 1), hit(2, 2), hit(5)]],
      [b, [hit(0, 9)]],
    ]);
    const found = foundOn(pages, hits);
    assert.deepEqual(
      found.map((one) => [one.place, one.boxes[0][0]]),
      [
        [0, 9],
        [1, 1],
        [1, 2],
        [3, 0],
        [4, 1],
        [4, 2],
      ],
    );
    assert.deepEqual([...placesFound(found)], [0, 1, 3, 4]);
    // Boxes are copies: changing one changes nothing told.
    (found[0].boxes[0] as unknown as number[])[0] = 99;
    assert.equal(hits.get(b)![0].boxes[0][0], 9);
  });

  test('the first is the one on or after the page in view, going round', () => {
    const found = [0, 3, 3, 7].map((place) => ({ place, boxes: [] }));
    assert.equal(firstFrom(found, 0), 0);
    assert.equal(firstFrom(found, 2), 1);
    assert.equal(firstFrom(found, 3), 1);
    assert.equal(firstFrom(found, 8), 0);
    assert.equal(firstFrom([], 3), -1);
  });

  test('next and last go round at the ends', () => {
    assert.equal(stepFound(0, 3, 1), 1);
    assert.equal(stepFound(2, 3, 1), 0);
    assert.equal(stepFound(0, 3, -1), 2);
    assert.equal(stepFound(-1, 3, 1), 0);
    assert.equal(stepFound(-1, 3, -1), 2);
    assert.equal(stepFound(0, 0, 1), -1);
  });

  test('counted in words', () => {
    assert.equal(foundWords(-1, 0, false, false), '');
    assert.equal(foundWords(-1, 0, false, true), 'Not Found');
    assert.equal(foundWords(1, 4, false, true), '2 of 4');
    assert.equal(foundWords(0, 1000, true, true), '1 of 1,000+');
    assert.equal(foundWords(-1, 12, false, true), '12 found');
    assert.equal(
      isCapped(Array.from({ length: MAX_HITS }, () => hit(0))),
      true,
    );
    assert.equal(isCapped([hit(0)]), false);
  });
});

describe('keys', () => {
  const press = (key: string, more: Partial<Record<string, boolean>> = {}) => ({
    key,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    ...more,
  });

  test('⌘F opens; ⌘G and ⇧⌘G go through; nothing else', () => {
    assert.equal(viewerFindKey(press('f', { metaKey: true })), 'open');
    assert.equal(viewerFindKey(press('F', { metaKey: true })), 'open');
    assert.equal(viewerFindKey(press('g', { metaKey: true })), 'next');
    assert.equal(
      viewerFindKey(press('G', { metaKey: true, shiftKey: true })),
      'previous',
    );
    assert.equal(viewerFindKey(press('f')), null);
    assert.equal(viewerFindKey(press('f', { ctrlKey: true })), null);
    assert.equal(
      viewerFindKey(press('f', { metaKey: true, shiftKey: true })),
      null,
    );
    assert.equal(
      viewerFindKey(press('f', { metaKey: true, altKey: true })),
      null,
    );
  });

  test('in the field: ↵, ⇧↵ and Esc', () => {
    assert.equal(fieldFindKey(press('Enter')), 'next');
    assert.equal(fieldFindKey(press('Enter', { shiftKey: true })), 'previous');
    assert.equal(fieldFindKey(press('Escape')), 'close');
    assert.equal(fieldFindKey(press('Enter', { metaKey: true })), null);
    assert.equal(fieldFindKey(press('a')), null);
  });
});

describe('where a box on a page is drawn', () => {
  const size: [number, number] = [600, 800];
  const box: Box = [100, 200, 50, 20];
  const page = { x: 30, y: 1000, w: 0, h: 0 };

  test('at every turn and zoom, to a hundredth of a point', () => {
    const expected: Record<Turn, Box> = {
      0: [100, 200, 50, 20],
      90: [580, 100, 20, 50],
      180: [450, 580, 50, 20],
      270: [200, 450, 20, 50],
    };
    for (const turn of [0, 90, 180, 270] as Turn[]) {
      for (const scale of [0.25, 0.5, 1, 1.37, 4]) {
        const drawn = boxOnView(box, size, turn, page, scale);
        const [x, y, w, h] = expected[turn];
        const near = (got: number, want: number) =>
          assert.ok(Math.abs(got - want) < 0.01 * scale, `${turn} ${scale}`);
        near(drawn.x, page.x + x * scale);
        near(drawn.y, page.y + y * scale);
        near(drawn.w, w * scale);
        near(drawn.h, h * scale);
      }
    }
  });

  test('a box turned all the way round is where it began', () => {
    // A quarter turn four times over, each from the last's page size.
    let now: Box = box;
    let sides: [number, number] = size;
    for (let i = 0; i < 4; i++) {
      const drawn = boxOnView(now, sides, 90, { x: 0, y: 0, w: 0, h: 0 }, 1);
      now = [drawn.x, drawn.y, drawn.w, drawn.h];
      sides = [sides[1], sides[0]];
    }
    now.forEach((n, i) => assert.ok(Math.abs(n - box[i]) < 0.01));
  });
});

describe('scrolling one into view', () => {
  const pages: ViewPage[] = Array.from({ length: 10 }, () => ({
    size: [600, 800] as const,
    turn: 0 as const,
  }));
  const view = { width: 700, height: 500 };
  const layout = layoutOf(pages, 1, view);

  test('left alone when it is already in view', () => {
    const rect = { x: 100, y: 300, w: 50, h: 20 };
    assert.deepEqual(revealScroll(layout, { top: 100, left: 0 }, rect), {
      top: 100,
      left: 0,
    });
  });

  test('brought a third of the way down when it isn’t', () => {
    const rect = { x: 100, y: 4000, w: 50, h: 20 };
    const to = revealScroll(layout, { top: 0, left: 0 }, rect);
    assert.equal(to.top, 4000 - (500 / 3 - 10));
    const up = revealScroll(layout, { top: 6000, left: 0 }, rect);
    assert.equal(up.top, to.top);
    // Close to an edge of the view counts as out of it.
    const edge = revealScroll(layout, { top: 4000 - 10, left: 0 }, rect);
    assert.notEqual(edge.top, 4000 - 10);
  });

  test('never past the ends; across only as far as needed', () => {
    const top = revealScroll(
      layout,
      { top: 3000, left: 0 },
      {
        x: 0,
        y: 10,
        w: 5,
        h: 5,
      },
    );
    assert.equal(top.top, 0);
    const wide = layoutOf(pages, 2, view);
    const right = revealScroll(
      wide,
      { top: 0, left: 0 },
      {
        x: 1100,
        y: 100,
        w: 40,
        h: 20,
      },
    );
    assert.equal(right.left, 1100 + 40 + REVEAL_ROOM - 700);
    const tall = revealScroll(
      layout,
      { top: 0, left: 0 },
      {
        x: 0,
        y: 4000,
        w: 10,
        h: 900,
      },
    );
    assert.equal(tall.top, 4000 - REVEAL_ROOM);
  });

  test('a link goes to its spot on its page, at every zoom', () => {
    for (const scale of [0.5, 1, 2]) {
      const shown = layoutOf(pages, scale, view);
      const to = linkScroll(shown, { top: 0, left: 7 }, 4, 300, 800, 0);
      assert.equal(to.top, shown.boxes[4].y + 300 * scale - REVEAL_ROOM / 2);
      assert.equal(to.left, 7);
      const turned = linkScroll(shown, { top: 0, left: 0 }, 4, 300, 800, 180);
      assert.equal(
        turned.top,
        shown.boxes[4].y + 500 * scale - REVEAL_ROOM / 2,
      );
      const side = linkScroll(shown, { top: 0, left: 0 }, 4, 300, 800, 90);
      assert.equal(side.top, shown.boxes[4].y - REVEAL_ROOM / 2);
    }
    assert.deepEqual(linkScroll(layout, { top: 5, left: 6 }, 99, 0, 800, 0), {
      top: 5,
      left: 6,
    });
  });
});
