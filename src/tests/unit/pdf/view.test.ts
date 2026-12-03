// Where the Viewer draws its pages and how it keeps its place: a place read
// from a scroll and scrolled back to, at every zoom and with pages of mixed
// sizes and turns; zooming about a point; which pages are drawn and which
// one the view is on; the fits, steps and pinches of the zoom; its keys;
// the page field; a view kept with a tab; and the column of thumbnails.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// The type check reaches the stories through these, though a test can't
// draw them.
import type {} from '../../../../scripts/pdf-bench/stories/viewer';
import type {} from '../../../../scripts/pdf-bench/stories/viewer-long';
import type {} from '../../../../scripts/pdf-bench/stories/viewer-mixed';
import type {} from '../../../../scripts/pdf-bench/stories/viewer-zoomed';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import { pageWidths } from 'offlane-core/shared/pdf/pageUrl';
import { cellSize, ASPECT_LIMIT } from '../../../shared/pdf/thumb';
import type { Turn } from 'offlane-core/shared/pdf/types';
import {
  STRIP_SPACE,
  STRIP_THUMB,
  HEIGHT_LIMIT,
  VIEW_SPACE,
  ZOOM_MAX,
  ZOOM_MIN,
  type ViewPage,
  clampScale,
  firstView,
  layoutOf,
  maxScroll,
  pageAt,
  pageFromField,
  pageShown,
  percent,
  pictureFor,
  pinched,
  placeAt,
  readView,
  scaleFor,
  scaleLimit,
  scrollTo,
  scrollToPage,
  shownSize,
  stepZoom,
  stripOf,
  stripScrollToShow,
  stripWindow,
  typicalSize,
  viewerKey,
  windowOf,
  zoomAbout,
  zoomSteps,
} from 'offlane-core/shared/pdf/view';

const a4: ViewPage = { size: [595, 842], turn: 0 };
const letterWide: ViewPage = { size: [792, 612], turn: 0 };
const receipt: ViewPage = { size: [200, 1400], turn: 0 };
const small: ViewPage = { size: [300, 400], turn: 0 };

/** Pages of every shape, some turned. */
const mixed: ViewPage[] = [
  a4,
  letterWide,
  { size: [595, 842], turn: 90 },
  receipt,
  small,
  { size: [612, 792], turn: 180 },
  { size: [842, 595], turn: 270 },
  a4,
];

const view = { width: 900, height: 600 };
const near = (actual: number, expected: number, within = 0.01) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${actual} is not within ${within} of ${expected}`,
  );

/** Every zoom the Viewer can be at, steps and a few between. */
const zooms = [...zoomSteps, 0.31, 1.37, 3.9];

describe('the Viewer’s layout', () => {
  test('pages go one under another, centred, with fixed room between', () => {
    const layout = layoutOf([a4, letterWide], 1, view);
    const [first, second] = layout.boxes;
    assert.deepEqual(first, {
      x: (900 - 595) / 2,
      y: VIEW_SPACE.top,
      w: 595,
      h: 842,
    });
    assert.equal(second.y, VIEW_SPACE.top + 842 + VIEW_SPACE.between);
    assert.equal(second.x, (900 - 792) / 2);
    assert.equal(layout.height, second.y + 612 + VIEW_SPACE.bottom);
    assert.equal(layout.width, 900);
  });

  test('a page wider than the view makes room to scroll across', () => {
    const layout = layoutOf([a4], 2, view);
    assert.equal(layout.width, 595 * 2 + 2 * VIEW_SPACE.side);
    assert.equal(layout.boxes[0].x, VIEW_SPACE.side);
    assert.equal(maxScroll(layout).left, layout.width - 900);
  });

  test('turns swap a page’s sides; sizes that make no sense are A4', () => {
    assert.deepEqual(shownSize({ size: [100, 200], turn: 90 }), [200, 100]);
    assert.deepEqual(shownSize({ size: [100, 200], turn: 180 }), [100, 200]);
    assert.deepEqual(shownSize({ size: [100, 200], turn: 270 }), [200, 100]);
    assert.deepEqual(shownSize({ size: [0, 200], turn: 0 }), [595, 842]);
    assert.deepEqual(shownSize({ size: [Number.NaN, 2], turn: 0 }), [595, 842]);
    assert.deepEqual(shownSize({ size: [-5, 2], turn: 90 }), [842, 595]);
  });

  test('no pages lay out as nothing', () => {
    const layout = layoutOf([], 1, view);
    assert.equal(layout.height, 0);
    assert.deepEqual(placeAt(layout, { top: 0, left: 0 }), {
      page: 0,
      y: 0,
      x: 0.5,
    });
    assert.deepEqual(scrollTo(layout, { page: 3, y: 0.2, x: 0.5 }), {
      top: 0,
      left: 0,
    });
    assert.deepEqual(windowOf(layout, 0), {
      first: 0,
      last: 0,
      seenFirst: 0,
      seenLast: 0,
    });
    assert.equal(pageShown(layout, 0), 0);
  });

  test('a page is found by where it is, the space above it included', () => {
    const layout = layoutOf(mixed, 1, view);
    const { boxes } = layout;
    assert.equal(pageAt(layout, 0), 0);
    assert.equal(pageAt(layout, boxes[0].y + boxes[0].h - 0.1), 0);
    assert.equal(pageAt(layout, boxes[0].y + boxes[0].h + 1), 1);
    assert.equal(pageAt(layout, boxes[3].y + 5), 3);
    assert.equal(pageAt(layout, layout.height + 1000), mixed.length - 1);
    assert.equal(pageAt(layout, -50), 0);
  });
});

describe('keeping a place', () => {
  test('a scroll read as a place scrolls back to the same spot, at every zoom', () => {
    for (const scale of zooms) {
      const layout = layoutOf(mixed, scale, view);
      const most = maxScroll(layout);
      for (let step = 0; step <= 40; step++) {
        const top = (most.top * step) / 40;
        const left = (most.left * step) / 40;
        const place = placeAt(layout, { top, left });
        const back = scrollTo(layout, place);
        near(back.top, top);
        near(back.left, left);
      }
    }
  });

  test('a place on a page is the same spot of it at any other zoom', () => {
    for (const from of zooms)
      for (const to of zooms) {
        const before = layoutOf(mixed, from, view);
        const after = layoutOf(mixed, to, view);
        // A spot a third of the way into the fifth page.
        const box = before.boxes[4];
        const top = Math.min(box.y + box.h / 3, maxScroll(before).top);
        const place = placeAt(before, { top, left: 0 });
        assert.equal(place.page, 4);
        const back = scrollTo(after, place);
        const now = after.boxes[4];
        const wanted = Math.min(now.y + place.y * now.h, maxScroll(after).top);
        near(back.top, wanted);
        // And reading it there gives the same place, unless the end of the
        // pages stopped the scroll short.
        if (wanted < maxScroll(after).top) {
          const again = placeAt(after, back);
          assert.equal(again.page, 4);
          near(again.y, place.y, 1e-9);
        }
      }
  });

  test('the space above a page is kept as a share of that space', () => {
    const layout = layoutOf(mixed, 1, view);
    const box = layout.boxes[2];
    const place = placeAt(layout, {
      top: box.y - VIEW_SPACE.between / 4,
      left: 0,
    });
    assert.equal(place.page, 2);
    near(place.y, -0.25, 1e-9);
    near(scrollTo(layout, place).top, box.y - VIEW_SPACE.between / 4);
    const first = placeAt(layout, { top: VIEW_SPACE.top / 2, left: 0 });
    assert.deepEqual([first.page, first.y], [0, -0.5]);
  });

  test('a place on a page that has gone is the last page', () => {
    const layout = layoutOf([a4, a4], 1, view);
    const back = scrollTo(layout, { page: 9, y: 0, x: 0.5 });
    near(back.top, Math.min(layout.boxes[1].y, maxScroll(layout).top));
  });

  test('going to a page brings it to the top, or as near as the end allows', () => {
    // Pages shorter than the view: the last can't come to the top.
    const pages = Array.from({ length: 10 }, () => small);
    const layout = layoutOf(pages, 1, view);
    assert.ok(layout.boxes[9].y > maxScroll(layout).top);
    assert.equal(scrollToPage(layout, 0), 0);
    assert.equal(
      scrollToPage(layout, 3),
      layout.boxes[3].y - VIEW_SPACE.between / 2,
    );
    assert.equal(scrollToPage(layout, 9), maxScroll(layout).top);
    assert.equal(scrollToPage(layout, 99), 0);
  });
});

describe('zooming about a point', () => {
  test('the spot under the fingers stays under them', () => {
    for (const from of zooms)
      for (const to of [0.5, 1, 1.5, 2.25, 4]) {
        const before = layoutOf(mixed, from, view);
        const after = layoutOf(mixed, to, view);
        // The middle of the third page, under a point in the view.
        const box = before.boxes[2];
        const point = { x: 450, y: 300 };
        const scroll = {
          top: box.y + box.h / 2 - point.y,
          left: box.x + box.w / 2 - point.x,
        };
        if (scroll.top < 0 || scroll.left < 0) continue;
        if (scroll.top > maxScroll(before).top) continue;
        if (scroll.left > maxScroll(before).left) continue;
        const now = zoomAbout(before, scroll, point, after);
        const was = after.boxes[2];
        const wantTop = was.y + was.h / 2 - point.y;
        const wantLeft = was.x + was.w / 2 - point.x;
        const most = maxScroll(after);
        // Unless an end of the pages stops it, the spot is where it was.
        if (wantTop >= 0 && wantTop <= most.top) near(now.top, wantTop);
        if (wantLeft >= 0 && wantLeft <= most.left) near(now.left, wantLeft);
      }
  });

  test('never scrolls past an end', () => {
    const before = layoutOf(mixed, 3, view);
    const after = layoutOf(mixed, 0.25, view);
    const most = maxScroll(after);
    const now = zoomAbout(before, maxScroll(before), { x: 800, y: 500 }, after);
    assert.ok(now.top >= 0 && now.top <= most.top);
    assert.ok(now.left >= 0 && now.left <= most.left);
    assert.deepEqual(
      zoomAbout(
        layoutOf([], 1, view),
        { top: 5, left: 5 },
        { x: 0, y: 0 },
        after,
      ),
      { top: 0, left: 0 },
    );
  });
});

describe('which pages are drawn', () => {
  const pages = Array.from({ length: 500 }, (_, i) =>
    i % 7 === 3 ? letterWide : a4,
  );

  test('those in view, and a few on each side, at every zoom', () => {
    for (const scale of zooms) {
      const layout = layoutOf(pages, scale, view);
      const most = maxScroll(layout).top;
      for (const top of [0, most / 3, most / 2, most]) {
        const drawn = windowOf(layout, top);
        const bottom = top + view.height;
        layout.boxes.forEach((box, i) => {
          const seen = box.y < bottom && box.y + box.h > top;
          if (seen)
            assert.ok(
              i >= drawn.seenFirst && i < drawn.seenLast,
              `${i} is seen at ${scale}`,
            );
        });
        assert.ok(
          drawn.first <= drawn.seenFirst && drawn.seenLast <= drawn.last,
        );
        assert.ok(
          drawn.seenFirst - drawn.first <= 3 &&
            drawn.last - drawn.seenLast <= 3,
        );
        assert.ok(
          drawn.last - drawn.first < 40,
          `${drawn.last - drawn.first} drawn at ${scale}`,
        );
      }
    }
  });

  test('a page the Viewer was sent to is the one shown while the view stays', () => {
    // Two whole pages fit in the view at the end, so the earlier is the
    // one shown, unless the last was sent to.
    const shorter = Array.from({ length: 500 }, () => small);
    const tall = { width: 900, height: 1000 };
    const layout = layoutOf(shorter, 1, tall);
    const top = maxScroll(layout).top;
    assert.equal(pageShown(layout, top), 498);
    assert.equal(pageShown(layout, top, { page: 499, top }), 499);
    assert.equal(pageShown(layout, top - 50, { page: 499, top }), 498);
    assert.equal(
      pageShown(layout, top, { page: 900, top }),
      pageShown(layout, top),
    );
  });

  test('otherwise the page filling most of the view', () => {
    const layout = layoutOf([a4, a4, a4], 1, view);
    const [, second] = layout.boxes;
    assert.equal(pageShown(layout, 0), 0);
    // The second page's top two thirds of the way down: the first fills
    // more.
    assert.equal(pageShown(layout, second.y - 400), 0);
    // A quarter of the way down: the second does.
    assert.equal(pageShown(layout, second.y - 150), 1);
    assert.equal(pageShown(layout, second.y), 1);
  });
});

describe('the zoom', () => {
  test('fits the typical page to the width, or wholly in view', () => {
    const width = scaleFor([a4], 'width', view);
    near(width, (900 - 2 * VIEW_SPACE.side) / 595, 1e-9);
    const page = scaleFor([a4], 'page', view);
    near(page, (600 - 2 * VIEW_SPACE.between) / 842, 1e-9);
    assert.equal(scaleFor([a4], 1.5, view), 1.5);
    assert.equal(scaleFor([a4], 'width', { width: 0, height: 0 }), 1);
  });

  test('one page much larger than the rest doesn’t make the others small', () => {
    const map: ViewPage = { size: [2400, 1700], turn: 0 };
    assert.deepEqual(typicalSize([a4, a4, map, a4]), [595, 842]);
    assert.deepEqual(typicalSize([a4, letterWide]), [792, 842]);
    assert.deepEqual(typicalSize([]), [595, 842]);
    near(scaleFor([a4, map, a4], 'width', view), (900 - 48) / 595, 1e-9);
  });

  test('stays between 25% and 400%', () => {
    assert.equal(
      scaleFor([receipt], 'width', { width: 5000, height: 600 }),
      ZOOM_MAX,
    );
    assert.equal(
      scaleFor([{ size: [14400, 14400], turn: 0 }], 'page', view),
      ZOOM_MIN,
    );
    assert.equal(clampScale(9), ZOOM_MAX);
    assert.equal(clampScale(0), ZOOM_MIN);
    assert.equal(clampScale(Number.NaN), 1);
    assert.equal(scaleFor([a4], Number.POSITIVE_INFINITY, view), 1);
  });

  test('a PDF too long to lay out large is kept small enough to reach its end', () => {
    assert.equal(scaleLimit([a4, a4]), ZOOM_MAX);
    assert.equal(scaleLimit([]), ZOOM_MAX);
    const long = Array.from({ length: 20_000 }, () => a4);
    const most = scaleLimit(long);
    assert.ok(most > 1 && most < 2, `${most}`);
    assert.equal(scaleFor(long, 4, view), most);
    assert.ok(layoutOf(long, most, view).height <= HEIGHT_LIMIT);
    assert.ok(
      layoutOf(long, most, view).height > HEIGHT_LIMIT - VIEW_SPACE.between - 1,
    );
    // Even at its smallest an absurd one is laid out, if too tall.
    const absurd = Array.from({ length: 20_000 }, () => ({
      size: [14_400, 14_400] as [number, number],
      turn: 0 as Turn,
    }));
    assert.equal(scaleLimit(absurd), ZOOM_MIN);
  });

  test('steps go to the next step each way and stop at the ends', () => {
    assert.equal(stepZoom(1, 1), 1.1);
    assert.equal(stepZoom(1, -1), 0.9);
    assert.equal(stepZoom(1.3, 1), 1.5);
    assert.equal(stepZoom(1.3, -1), 1.25);
    assert.equal(stepZoom(4, 1), 4);
    assert.equal(stepZoom(0.25, -1), 0.25);
    // Every step up then down comes back.
    for (const step of zoomSteps.slice(0, -1))
      assert.equal(stepZoom(stepZoom(step, 1), -1), step);
  });

  test('a pinch grows or shrinks smoothly, within the limits', () => {
    assert.ok(pinched(1, -10) > 1);
    assert.ok(pinched(1, 10) < 1);
    near(pinched(pinched(1, -10), 10), 1, 1e-9);
    assert.equal(pinched(4, -100), ZOOM_MAX);
    assert.equal(pinched(0.25, 100), ZOOM_MIN);
    assert.equal(pinched(2, Number.NaN), 2);
    assert.equal(percent(1), '100%');
    assert.equal(percent(0.333), '33%');
    assert.equal(percent(12), '400%');
  });
});

describe('a page’s picture', () => {
  test('is asked at the width that is sharp, and no wider than there is', () => {
    assert.deepEqual(pictureFor({ w: 300, h: 400 }, 0, 1), {
      width: 300,
      height: 400,
      ask: 320,
    });
    assert.deepEqual(pictureFor({ w: 300, h: 400 }, 0, 2), {
      width: 300,
      height: 400,
      ask: 640,
    });
    assert.deepEqual(pictureFor({ w: 400, h: 300 }, 90, 1), {
      width: 300,
      height: 400,
      ask: 320,
    });
    assert.equal(
      pictureFor({ w: 3000, h: 4000 }, 0, 2).ask,
      pageWidths[pageWidths.length - 1],
    );
    assert.equal(pictureFor({ w: 3000, h: 4000 }, 0, 2).width, 3000);
  });
});

describe('the page field', () => {
  const plain = ['1', '2', '3', '4'];
  const labelled = ['i', 'ii', '1', '2', 'A-1'];

  test('takes a number or the PDF’s own label', () => {
    assert.equal(pageFromField('3', plain), 2);
    assert.equal(pageFromField(' 4 ', plain), 3);
    assert.equal(pageFromField('ii', labelled), 1);
    assert.equal(pageFromField('II', labelled), 1);
    assert.equal(pageFromField('a-1', labelled), 4);
    // A label that is a number means that label's page.
    assert.equal(pageFromField('1', labelled), 2);
    assert.equal(pageFromField('5', labelled), 4);
  });

  test('refuses anything else', () => {
    for (const typed of [
      '',
      ' ',
      '0',
      '5',
      '-1',
      '1.5',
      '2e3',
      'x',
      '9999999',
      '１',
    ])
      assert.equal(pageFromField(typed, plain), null, typed);
  });
});

describe('the Viewer’s keys', () => {
  const press = (
    key: string,
    more: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
  ) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...more,
  });
  const at = { page: 4, count: 12, wide: false };

  test('page keys, Home and End go through the pages, within them', () => {
    assert.deepEqual(viewerKey(press('PageDown'), at), { do: 'go', page: 5 });
    assert.deepEqual(viewerKey(press('PageUp'), at), { do: 'go', page: 3 });
    assert.deepEqual(viewerKey(press('ArrowRight'), at), { do: 'go', page: 5 });
    assert.deepEqual(viewerKey(press('ArrowLeft'), at), { do: 'go', page: 3 });
    assert.deepEqual(viewerKey(press('Home'), at), { do: 'go', page: 0 });
    assert.deepEqual(viewerKey(press('End'), at), { do: 'go', page: 11 });
    assert.deepEqual(viewerKey(press('PageDown'), { ...at, page: 11 }), {
      do: 'go',
      page: 11,
    });
    assert.deepEqual(viewerKey(press('PageUp'), { ...at, page: 0 }), {
      do: 'go',
      page: 0,
    });
  });

  test('← and → scroll across pages wider than the view', () => {
    assert.equal(viewerKey(press('ArrowRight'), { ...at, wide: true }), null);
    assert.equal(viewerKey(press('ArrowLeft'), { ...at, wide: true }), null);
  });

  test('+, − and 0 zoom; with ⌘, ⌃ or ⌥ every key is left alone', () => {
    assert.deepEqual(viewerKey(press('+'), at), { do: 'zoom', by: 1 });
    assert.deepEqual(viewerKey(press('='), at), { do: 'zoom', by: 1 });
    assert.deepEqual(viewerKey(press('-'), at), { do: 'zoom', by: -1 });
    assert.deepEqual(viewerKey(press('0'), at), { do: 'zoom-to', zoom: 1 });
    for (const key of ['+', '-', '0', 'PageDown', 'Home', 'ArrowRight'])
      for (const more of [
        { metaKey: true },
        { ctrlKey: true },
        { altKey: true },
      ])
        assert.equal(viewerKey(press(key, more), at), null, key);
    for (const key of ['ArrowDown', 'ArrowUp', ' ', 'f', 'Enter', 'Escape'])
      assert.equal(viewerKey(press(key), at), null, key);
    assert.equal(viewerKey(press('Home'), { ...at, count: 0 }), null);
  });
});

describe('a view kept with a tab', () => {
  test('reads back as it was', () => {
    const kept = {
      zoom: 1.5,
      place: { page: 3, y: 0.25, x: 0.4 },
      strip: false,
    };
    assert.deepEqual(readView(JSON.parse(JSON.stringify(kept)), 12), kept);
    assert.deepEqual(readView({ ...kept, zoom: 'page' }, 12).zoom, 'page');
  });

  test('makes the best of anything damaged or out of range', () => {
    assert.deepEqual(readView(null, 12), firstView);
    assert.deepEqual(readView('width', 12), firstView);
    assert.deepEqual(readView([], 12).place, firstView.place);
    const odd = readView(
      { zoom: 99, place: { page: 40, y: 7, x: Number.NaN }, strip: 'yes' },
      12,
    );
    assert.deepEqual(odd, {
      zoom: ZOOM_MAX,
      place: { page: 11, y: 1, x: 0.5 },
      strip: true,
    });
    assert.equal(
      readView({ zoom: 'fit', place: { page: 1.5 } }, 12).zoom,
      'width',
    );
    assert.equal(readView({ place: { page: 1.5 } }, 12).place.page, 0);
    assert.equal(readView({ place: { page: -3 } }, 12).place.page, 0);
    assert.equal(readView({ place: { page: 4 } }, 0).place.page, 0);
  });
});

describe('the column of thumbnails', () => {
  const cellOf = (height: number) =>
    cellSize([1, height], 0 as Turn, height).height;
  const strip = stripOf(mixed, cellOf, ASPECT_LIMIT);

  test('fits every page in the same box, keeping its shape', () => {
    strip.cells.forEach((cell, i) => {
      const [w, h] = shownSize(mixed[i]);
      assert.ok(cell.height <= STRIP_THUMB.height && cell.height >= 1);
      const box = cellSize(mixed[i].size, mixed[i].turn, cell.height);
      assert.ok(
        box.width - 12 <= STRIP_THUMB.width,
        `${i} is ${box.width} wide`,
      );
      // A tall page is as tall as the box; a wide one shorter.
      if (h / w >= STRIP_THUMB.height / STRIP_THUMB.width)
        assert.equal(cell.height, STRIP_THUMB.height);
      else assert.ok(cell.height < STRIP_THUMB.height);
    });
    assert.equal(strip.cells[0].y, STRIP_SPACE.top);
    const last = strip.cells[strip.cells.length - 1];
    assert.equal(strip.height, last.y + last.cell + STRIP_SPACE.bottom);
    assert.deepEqual(stripOf([], cellOf, ASPECT_LIMIT), {
      cells: [],
      height: 0,
    });
  });

  test('draws those in view and a few more', () => {
    const many = stripOf(
      Array.from({ length: 2000 }, () => a4),
      cellOf,
      ASPECT_LIMIT,
    );
    const top = many.cells[1000].y + 3;
    const shown = stripWindow(many, top, 500);
    assert.ok(shown.first <= 1000 && shown.first >= 1000 - 4);
    assert.ok(many.cells[shown.last - 1].y >= top + 500 - many.cells[0].cell);
    assert.ok(shown.last - shown.first < 20);
    assert.deepEqual(stripWindow(stripOf([], cellOf, ASPECT_LIMIT), 0, 500), {
      first: 0,
      last: 0,
    });
  });

  test('scrolls just far enough to show the page the view is on', () => {
    const many = stripOf(
      Array.from({ length: 50 }, () => a4),
      cellOf,
      ASPECT_LIMIT,
    );
    const cell = many.cells[20];
    assert.equal(stripScrollToShow(many, 20, cell.y - 10, 500), cell.y - 10);
    assert.equal(
      stripScrollToShow(many, 20, cell.y + 50, 500),
      cell.y - STRIP_SPACE.between,
    );
    assert.equal(
      stripScrollToShow(many, 20, 0, 500),
      cell.y + cell.cell + STRIP_SPACE.between - 500,
    );
    assert.equal(stripScrollToShow(many, 99, 70, 500), 70);
  });
});

describe('the Viewer’s stories', () => {
  test('build', { timeout: 60_000 }, async () => {
    for (const story of [
      'viewer',
      'viewer-long',
      'viewer-mixed',
      'viewer-zoomed',
    ]) {
      const built = await buildStory(story);
      assert.ok(built.has('story.js'), story);
    }
  });
});
