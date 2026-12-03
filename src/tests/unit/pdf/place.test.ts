// Things put on pages: points on a page to pixels in the Viewer and back at
// every zoom and on pages of every size and turn, to a hundredth of a
// point; boxes taken between a turned page and the page in the file, both
// ways; each kept on its page; every change, its undo and its words; the
// keys; what a screen reader hears; and things kept with a tab, read back
// whatever they hold.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// The type check reaches the stories through these, though a test can't
// draw them.
import type {} from '../../../../scripts/pdf-bench/stories/viewer-things';
import type {} from '../../../../scripts/pdf-bench/stories/viewer-things-mixed';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import type { Box } from 'offlane-core/shared/pdf/jobs';
import {
  BIG_NUDGE,
  COPY_OFFSET,
  MAX_THINGS,
  MIN_SIDE,
  NUDGE,
  type Sizes,
  type Thing,
  UNDO_STEPS,
  addedBy,
  apply,
  carryKey,
  freshId,
  historyOf,
  inReadingOrder,
  keepWithin,
  keepsShape,
  middleOf,
  nameOf,
  pageUnder,
  placed,
  pointOn,
  readThings,
  redo,
  redoTitle,
  resized,
  run,
  sameSpot,
  thingHeard,
  thingKey,
  toPixels,
  toPoints,
  turnBox,
  undo,
  undoTitle,
  unturnBox,
} from 'offlane-core/shared/pdf/place';
import type { Turn } from 'offlane-core/shared/pdf/types';
import {
  type ViewPage,
  layoutOf,
  shownSize,
  zoomSteps,
} from 'offlane-core/shared/pdf/view';

const TURNS: readonly Turn[] = [0, 90, 180, 270];

/** Close to a hundredth of a point. */
function near(
  actual: readonly number[],
  expected: readonly number[],
  what = '',
) {
  assert.equal(actual.length, expected.length, what);
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - expected[i]) < 0.01,
      `${what} [${i}]: ${value} is not ${expected[i]} (${actual.join(', ')})`,
    ),
  );
}

const pages: ViewPage[] = [
  { size: [595, 842], turn: 0 },
  { size: [792, 612], turn: 90 },
  { size: [200, 1400], turn: 180 },
  { size: [300, 400], turn: 270 },
  { size: [612, 1008], turn: 0 },
];
const sizes: Sizes = pages.map(shownSize);

const picture = (id: string, page: number, box: Box): Thing => ({
  id,
  kind: 'picture',
  picture: 'sig',
  name: 'Signature',
  page,
  box,
});

describe('points and pixels', () => {
  const zooms = [...zoomSteps, 0.123, 3.333];
  const boxes: Box[] = [
    [0, 0, 50, 20],
    [12.34, 56.78, 90.12, 34.56],
    [100.005, 0.5, 4, 4],
  ];

  test('a box goes to pixels and back on every page, at every zoom', () => {
    for (const scale of zooms) {
      const layout = layoutOf(pages, scale, { width: 1000, height: 700 });
      layout.boxes.forEach((page, i) => {
        for (const box of boxes) {
          const kept = keepWithin(box, sizes[i], false);
          const rect = toPixels(kept, page, scale);
          near(toPoints(rect, page, scale), kept, `page ${i} at ${scale}`);
          // And from pixels: a rectangle drawn on the page.
          const drawn = { x: page.x + 7, y: page.y + 11, w: 33, h: 21 };
          const back = toPixels(toPoints(drawn, page, scale), page, scale);
          near([back.x, back.y, back.w, back.h], [drawn.x, drawn.y, 33, 21]);
        }
      });
    }
  });

  test('a whole page in points is the page’s own box in pixels', () => {
    for (const scale of zooms) {
      const layout = layoutOf(pages, scale, { width: 900, height: 600 });
      layout.boxes.forEach((page, i) => {
        const [w, h] = sizes[i];
        const rect = toPixels([0, 0, w, h], page, scale);
        near(
          [rect.x, rect.y, rect.w, rect.h],
          [page.x, page.y, page.w, page.h],
          `page ${i} at ${scale}`,
        );
      });
    }
  });

  test('a point over a page is found on that page, in points', () => {
    for (const scale of [0.25, 1, 2.5, 4]) {
      const layout = layoutOf(pages, scale, { width: 1200, height: 800 });
      layout.boxes.forEach((page, i) => {
        const point = { x: page.x + 30 * scale, y: page.y + 40 * scale };
        assert.equal(pageUnder(layout.boxes, point), i);
        near(pointOn(point, page, scale), [30, 40]);
      });
    }
  });

  test('a point between pages is on the nearer; past the ends, the end', () => {
    const layout = layoutOf(pages, 1, { width: 1200, height: 800 });
    const [one, two] = layout.boxes;
    const gap = two.y - (one.y + one.h);
    assert.ok(gap > 2);
    assert.equal(pageUnder(layout.boxes, { x: 0, y: one.y + one.h + 1 }), 0);
    assert.equal(pageUnder(layout.boxes, { x: 0, y: two.y - 1 }), 1);
    assert.equal(pageUnder(layout.boxes, { x: 0, y: -50 }), 0);
    assert.equal(pageUnder(layout.boxes, { x: 0, y: 1e9 }), pages.length - 1);
    assert.equal(pageUnder([], { x: 0, y: 0 }), -1);
  });

  test('a scale that makes no sense is taken as 1, not as a division by 0', () => {
    const page = { x: 10, y: 20, w: 100, h: 100 };
    near(toPoints({ x: 20, y: 40, w: 5, h: 5 }, page, 0), [10, 20, 5, 5]);
    near(pointOn({ x: 20, y: 40 }, page, -1), [10, 20]);
  });
});

describe('turned pages', () => {
  const size: [number, number] = [600, 800];
  const box: Box = [10, 20, 100, 50];

  test('a box goes to the turned page and back, at every turn', () => {
    for (const turn of TURNS)
      for (const each of [
        box,
        [0, 0, 600, 800] as Box,
        [599, 799, 1, 1] as Box,
      ])
        near(unturnBox(turnBox(each, size, turn), size, turn), each, `${turn}`);
  });

  test('and from the turned page to the file’s and back', () => {
    for (const turn of TURNS) {
      const seen: [number, number] =
        turn % 180 === 0 ? size : [size[1], size[0]];
      const onSeen: Box = [seen[0] - 130, 5.5, 120, 40];
      near(
        turnBox(unturnBox(onSeen, size, turn), size, turn),
        onSeen,
        `${turn}`,
      );
    }
  });

  test('each corner lands in the corner the turn takes it to', () => {
    // A box in the top left corner of the page in the file.
    const corner: Box = [0, 0, 100, 50];
    near(turnBox(corner, size, 0), [0, 0, 100, 50]);
    // A quarter turn clockwise takes the top left to the top right.
    near(turnBox(corner, size, 90), [800 - 50, 0, 50, 100]);
    near(turnBox(corner, size, 180), [600 - 100, 800 - 50, 100, 50]);
    // Three quarters takes it to the bottom left.
    near(turnBox(corner, size, 270), [0, 600 - 100, 50, 100]);
    // A box seen in the top left of a page turned right is, in the file,
    // in its bottom left.
    near(unturnBox([0, 0, 100, 50], size, 90), [0, 800 - 100, 50, 100]);
  });

  test('turning by quarters adds up', () => {
    const turned = (b: Box, times: number) => {
      let now = b;
      let shape: [number, number] = size;
      for (let i = 0; i < times; i++) {
        now = turnBox(now, shape, 90);
        shape = [shape[1], shape[0]];
      }
      return now;
    };
    near(turned(box, 2), turnBox(box, size, 180));
    near(turned(box, 3), turnBox(box, size, 270));
    near(turned(box, 4), box);
  });

  test('a page whose size makes no sense is taken as A4', () => {
    near(turnBox(box, [Number.NaN, -1], 180), [595 - 110, 842 - 70, 100, 50]);
  });
});

describe('kept on the page', () => {
  test('a box off the page comes back onto it, the least it can', () => {
    near(keepWithin([-20, -5, 50, 50], [200, 300], true), [0, 0, 50, 50]);
    near(keepWithin([180, 290, 50, 50], [200, 300], true), [150, 250, 50, 50]);
    near(keepWithin([20, 30, 50, 50], [200, 300], true), [20, 30, 50, 50]);
  });

  test('one larger than the page is made to fit, its shape kept if asked', () => {
    near(keepWithin([10, 10, 400, 100], [200, 300], true), [0, 10, 200, 50]);
    near(keepWithin([10, 10, 400, 100], [200, 300], false), [0, 10, 200, 100]);
    near(keepWithin([0, 0, 100, 600], [200, 300], true), [0, 0, 50, 300]);
  });

  test('never smaller than the smallest side', () => {
    const tiny = keepWithin([10, 10, 0.01, -3], [200, 300], false);
    assert.equal(tiny[2], MIN_SIDE);
    assert.equal(tiny[3], MIN_SIDE);
  });

  test('numbers that aren’t are made sensible', () => {
    const box = keepWithin(
      [Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, 10],
      [200, 300],
      false,
    );
    assert.ok(box.every(Number.isFinite), box.join());
    assert.ok(box[0] >= 0 && box[1] >= 0);
    assert.ok(box[0] + box[2] <= 200 && box[1] + box[3] <= 300);
  });

  test('every thing stays on its page whatever is done to it', () => {
    let history = historyOf();
    history = run(
      history,
      { do: 'add', things: [picture('a', 3, [5, 5, 40, 20])] },
      sizes,
    );
    const commands = [
      { do: 'move', ids: ['a'], by: [10_000, -10_000] },
      { do: 'resize', id: 'a', by: [5_000, 0] },
      { do: 'set', id: 'a', box: [-100, 900, 2_000, 9] },
      { do: 'move', ids: ['a'], by: [-50, 50] },
      { do: 'resize', id: 'a', by: [-5_000, -5_000] },
    ] as const;
    commands.forEach((command, i) => {
      history = run(history, command, sizes);
      const [thing] = history.now;
      const [w, h] = sizes[thing.page];
      const [x, y, bw, bh] = thing.box;
      assert.ok(x >= 0 && y >= 0, `${command.do}: ${thing.box.join()}`);
      assert.ok(
        x + bw <= w + 1e-9 && y + bh <= h + 1e-9,
        `${command.do}: ${thing.box.join()}`,
      );
      assert.ok(bw >= MIN_SIDE - 1e-9 && bh >= MIN_SIDE - 1e-9);
      // A picture keeps its shape, two wide by one tall, until it is set
      // to another.
      if (i < 2) assert.ok(Math.abs(bw / bh - 2) < 1e-6, `${bw / bh}`);
    });
  });
});

describe('changes', () => {
  const start = [
    picture('t1', 0, [100, 100, 150, 50]),
    { id: 't2', kind: 'tick', page: 1, box: [20, 20, 14, 14] } as Thing,
  ];

  test('adding gives each thing an id of its own, on a page there is', () => {
    const after = apply(
      start,
      {
        do: 'add',
        things: [
          picture('', 0, [0, 0, 10, 10]),
          picture('t1', 2, [0, 0, 10, 10]),
          picture('x', 99, [0, 0, 10, 10]),
          picture('y', -1, [0, 0, 10, 10]),
        ],
      },
      sizes,
    );
    const added = addedBy(start, after);
    assert.equal(added.length, 2);
    const ids = after.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(!added.some(({ id }) => id === '' || id === 't1'));
  });

  test('no more than a job takes', () => {
    const many = Array.from({ length: MAX_THINGS + 5 }, (_, i) =>
      picture(`p${i}`, 0, [0, 0, 10, 10]),
    );
    assert.equal(
      apply([], { do: 'add', things: many }, sizes).length,
      MAX_THINGS,
    );
  });

  test('a change that changes nothing gives the same list', () => {
    for (const command of [
      { do: 'move', ids: ['nope'], by: [5, 5] },
      { do: 'move', ids: ['t1'], by: [0, 0] },
      { do: 'remove', ids: ['nope'] },
      { do: 'set', id: 't1', box: [100, 100, 150, 50] },
      { do: 'text', id: 't1', text: 'not text' },
      { do: 'repeat', id: 't1', pages: [0] },
      { do: 'add', things: [] },
    ] as const)
      assert.equal(apply(start, command, sizes), start, command.do);
    // Up against the edge, a push further does nothing.
    const edge = [picture('e', 0, [0, 0, 10, 10])];
    assert.equal(
      apply(edge, { do: 'move', ids: ['e'], by: [-3, 0] }, sizes),
      edge,
    );
  });

  test('a move moves by points, and only what it names', () => {
    const after = apply(
      start,
      { do: 'move', ids: ['t1'], by: [2.5, -10] },
      sizes,
    );
    near(after[0].box, [102.5, 90, 150, 50]);
    assert.equal(after[1], start[1]);
  });

  test('resizing keeps a picture’s shape, about its top left', () => {
    near(resized([10, 10, 150, 50], [15, 0], true), [10, 10, 165, 55]);
    near(resized([10, 10, 150, 50], [0, -15], true), [10, 10, 135, 45]);
    near(resized([10, 10, 150, 50], [15, 3], false), [10, 10, 165, 53]);
    // Never smaller than the smallest side.
    const small = resized([10, 10, 150, 50], [-1_000, 0], true);
    near([small[2], small[3]], [MIN_SIDE * 3, MIN_SIDE]);
  });

  test('a text’s size follows its height', () => {
    const text: Thing = {
      id: 'w',
      kind: 'text',
      text: 'Hello',
      size: 12,
      page: 0,
      box: [10, 10, 40, 15],
    };
    const [bigger] = apply(
      [text],
      { do: 'set', id: 'w', box: [10, 10, 80, 30] },
      sizes,
    );
    assert.equal(bigger.kind === 'text' && bigger.size, 24);
    const [huge] = apply(
      [text],
      { do: 'set', id: 'w', box: [10, 10, 500, 400] },
      sizes,
    );
    assert.equal(huge.kind === 'text' && huge.size, 144);
  });

  test('duplicating makes copies a little down and right, with new ids', () => {
    const after = apply(
      start,
      { do: 'copy', ids: ['t1'], by: [COPY_OFFSET, COPY_OFFSET] },
      sizes,
    );
    const [copy] = addedBy(start, after);
    near(copy.box, [110, 110, 150, 50]);
    assert.notEqual(copy.id, 't1');
    assert.equal(copy.page, 0);
  });

  test('repeating puts it as far from the same corner on every other page', () => {
    // Initials 20 points in from the bottom right of an A4 page.
    const initials = picture('i', 0, [595 - 20 - 36, 842 - 20 - 24, 36, 24]);
    const after = apply(
      [initials],
      { do: 'repeat', id: 'i', pages: [0, 1, 2, 3, 4, 4, 77] },
      sizes,
    );
    const copies = addedBy([initials], after);
    assert.deepEqual(
      copies.map(({ page }) => page),
      [1, 2, 3, 4],
    );
    for (const copy of copies) {
      const [w, h] = sizes[copy.page];
      const [x, y, bw, bh] = copy.box;
      near([w - (x + bw), h - (y + bh)], [20, 20], `page ${copy.page}`);
    }
    // One near the top left stays as far from the top left.
    near(sameSpot([30, 40, 10, 10], [595, 842], [200, 1400]), [30, 40, 10, 10]);
  });

  test('a repeat on a page too small for it keeps it on that page', () => {
    const wide = picture('w', 4, [0, 0, 600, 200]);
    const after = apply([wide], { do: 'repeat', id: 'w', pages: [3] }, sizes);
    const [copy] = addedBy([wide], after);
    const [w] = sizes[3];
    assert.ok(copy.box[0] + copy.box[2] <= w + 1e-9);
    assert.ok(Math.abs(copy.box[2] / copy.box[3] - 3) < 1e-6);
  });

  test('removing, and changing a text', () => {
    assert.deepEqual(
      apply(start, { do: 'remove', ids: ['t1'] }, sizes).map(({ id }) => id),
      ['t2'],
    );
    const text: Thing = {
      id: 'x',
      kind: 'text',
      text: 'a',
      size: 12,
      page: 0,
      box: [0, 0, 20, 15],
    };
    const [edited] = apply(
      [text],
      { do: 'text', id: 'x', text: 'b'.repeat(3_000) },
      sizes,
    );
    assert.equal(edited.kind === 'text' && edited.text.length, 2_000);
  });

  test('a fresh id is one not taken', () => {
    assert.equal(freshId(new Set()), 't1');
    assert.equal(freshId(new Set(['t2', 'a'])), 't3');
    assert.equal(freshId(new Set(['t1', 't3'])), 't4');
  });
});

describe('undo', () => {
  const sig = picture('s', 0, [100, 100, 150, 50]);

  test('each step undoes and redoes, named', () => {
    let history = historyOf();
    history = run(history, { do: 'add', things: [sig] }, sizes);
    assert.equal(undoTitle(history), 'Undo Place Signature');
    history = run(history, { do: 'move', ids: ['s'], by: [5, 0] }, sizes);
    assert.equal(undoTitle(history), 'Undo Move Signature');
    history = run(
      history,
      { do: 'set', id: 's', box: [100, 100, 300, 100] },
      sizes,
    );
    assert.equal(undoTitle(history), 'Undo Resize Signature');
    history = run(
      history,
      { do: 'set', id: 's', box: [0, 0, 300, 100] },
      sizes,
    );
    assert.equal(undoTitle(history), 'Undo Move Signature');
    history = run(history, { do: 'repeat', id: 's', pages: [1, 2] }, sizes);
    assert.equal(undoTitle(history), 'Undo Repeat Signature on 2 Pages');
    history = run(history, { do: 'copy', ids: ['s'], by: [10, 10] }, sizes);
    assert.equal(undoTitle(history), 'Undo Duplicate Signature');
    history = run(
      history,
      { do: 'remove', ids: history.now.map(({ id }) => id) },
      sizes,
    );
    assert.equal(undoTitle(history), 'Undo Remove 4 Signatures');
    assert.equal(history.now.length, 0);

    history = undo(history);
    assert.equal(history.now.length, 4);
    assert.equal(redoTitle(history), 'Redo Remove 4 Signatures');
    history = undo(undo(undo(undo(history))));
    near(history.now[0].box, [105, 100, 150, 50]);
    history = undo(undo(history));
    assert.equal(history.now.length, 0);
    assert.equal(undoTitle(history), 'Undo');
    assert.equal(undo(history), history);
    history = redo(redo(history));
    near(history.now[0].box, [105, 100, 150, 50]);
    // A new step leaves nothing to redo.
    history = run(history, { do: 'move', ids: ['s'], by: [0, 1] }, sizes);
    assert.equal(history.future.length, 0);
    assert.equal(redo(history), history);
    assert.equal(redoTitle(history), 'Redo');
  });

  test('a run of nudges is one step', () => {
    let history = run(historyOf(), { do: 'add', things: [sig] }, sizes);
    for (let i = 0; i < 5; i++)
      history = run(
        history,
        { do: 'move', ids: ['s'], by: [NUDGE, 0] },
        sizes,
        true,
      );
    assert.equal(history.past.length, 2);
    near(history.now[0].box, [105, 100, 150, 50]);
    history = undo(history);
    near(history.now[0].box, [100, 100, 150, 50]);
    // A nudge after something else is a step of its own.
    history = run(history, { do: 'resize', id: 's', by: [3, 0] }, sizes, true);
    history = run(history, { do: 'move', ids: ['s'], by: [1, 0] }, sizes, true);
    assert.equal(history.past.length, 3);
  });

  test('no more than a hundred steps are kept', () => {
    let history = run(historyOf(), { do: 'add', things: [sig] }, sizes);
    for (let i = 0; i < UNDO_STEPS + 20; i++)
      history = run(
        history,
        { do: 'move', ids: ['s'], by: [i % 2 ? 1 : -1, 0] },
        sizes,
      );
    assert.equal(history.past.length, UNDO_STEPS);
    assert.equal(history.words.length, UNDO_STEPS);
  });

  test('names for several, and for kinds without their own', () => {
    const things: Thing[] = [
      sig,
      { id: 'k', kind: 'tick', page: 0, box: [0, 0, 14, 14] },
      { id: 'b', kind: 'box', page: 0, box: [0, 0, 14, 14], name: '  ' },
    ];
    let history = run(historyOf(), { do: 'add', things }, sizes);
    assert.equal(undoTitle(history), 'Undo Place 3 Items');
    history = run(history, { do: 'move', ids: ['k'], by: [1, 1] }, sizes);
    assert.equal(undoTitle(history), 'Undo Move Tick');
    assert.equal(nameOf(things[2]), 'Box');
    assert.equal(keepsShape(things[2]), false);
    assert.equal(keepsShape(things[1]), true);
  });
});

describe('keys', () => {
  const press = (
    key: string,
    more: Partial<
      Record<'metaKey' | 'shiftKey' | 'altKey' | 'ctrlKey', boolean>
    > = {},
  ) => ({
    key,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    ...more,
  });

  test('arrows move by a point, and by ten with ⇧', () => {
    assert.deepEqual(thingKey(press('ArrowLeft'), 'a'), {
      do: 'command',
      command: { do: 'move', ids: ['a'], by: [-NUDGE, 0] },
      join: true,
    });
    assert.deepEqual(thingKey(press('ArrowDown', { shiftKey: true }), 'a'), {
      do: 'command',
      command: { do: 'move', ids: ['a'], by: [0, BIG_NUDGE] },
      join: true,
    });
  });

  test('⌥ and arrows resize', () => {
    assert.deepEqual(thingKey(press('ArrowRight', { altKey: true }), 'a'), {
      do: 'command',
      command: { do: 'resize', id: 'a', by: [1, 0] },
      join: true,
    });
    assert.deepEqual(
      thingKey(press('ArrowUp', { altKey: true, shiftKey: true }), 'a'),
      {
        do: 'command',
        command: { do: 'resize', id: 'a', by: [0, -10] },
        join: true,
      },
    );
  });

  test('removing, duplicating, repeating, undoing and letting go', () => {
    const remove = { do: 'command', command: { do: 'remove', ids: ['a'] } };
    assert.deepEqual(thingKey(press('Backspace'), 'a'), remove);
    assert.deepEqual(thingKey(press('Delete'), 'a'), remove);
    assert.deepEqual(
      thingKey(press('Backspace', { metaKey: true }), 'a'),
      remove,
    );
    assert.deepEqual(thingKey(press('d', { metaKey: true }), 'a'), {
      do: 'command',
      command: { do: 'copy', ids: ['a'], by: [COPY_OFFSET, COPY_OFFSET] },
    });
    assert.deepEqual(
      thingKey(press('D', { metaKey: true, shiftKey: true }), 'a'),
      {
        do: 'repeat',
      },
    );
    assert.deepEqual(thingKey(press('z', { metaKey: true }), 'a'), {
      do: 'undo',
    });
    assert.deepEqual(
      thingKey(press('Z', { metaKey: true, shiftKey: true }), 'a'),
      {
        do: 'redo',
      },
    );
    assert.deepEqual(thingKey(press('Escape'), 'a'), { do: 'let-go' });
  });

  test('keys that aren’t a thing’s are left alone', () => {
    for (const each of [
      press('ArrowLeft', { metaKey: true }),
      press('ArrowLeft', { ctrlKey: true }),
      press('d'),
      press('z'),
      press('PageDown'),
      press('Backspace', { shiftKey: true }),
      press('Escape', { shiftKey: true }),
      press('d', { metaKey: true, altKey: true }),
    ])
      assert.equal(thingKey(each, 'a'), null, JSON.stringify(each));
  });

  test('while carrying, Esc puts it down and ↵ places it', () => {
    assert.equal(carryKey(press('Escape')), 'cancel');
    assert.equal(carryKey(press('Enter')), 'place');
    assert.equal(carryKey(press('Enter', { metaKey: true })), null);
    assert.equal(carryKey(press('a')), null);
  });
});

describe('placing without a pointer', () => {
  test('in the middle of the page, kept on it', () => {
    near(
      middleOf({ kind: 'tick', width: 14, height: 14 }, [200, 300]),
      [93, 143, 14, 14],
    );
    near(
      middleOf(
        { kind: 'picture', picture: 'p', width: 400, height: 100 },
        [200, 300],
      ),
      [0, 125, 200, 50],
    );
  });

  test('a carried thing becomes one where it is put', () => {
    const thing = placed(
      {
        kind: 'text',
        text: 'Hi',
        size: 12,
        width: 20,
        height: 15,
        name: 'Date',
      },
      2,
      [1, 2, 20, 15],
    );
    assert.deepEqual(thing, {
      kind: 'text',
      text: 'Hi',
      size: 12,
      name: 'Date',
      id: '',
      page: 2,
      box: [1, 2, 20, 15],
    });
  });
});

describe('what is heard and the order things are in', () => {
  test('a thing’s name, page, size and place', () => {
    assert.equal(
      thingHeard(picture('a', 2, [72.4, 600.2, 150, 50]), 'Page 3 of 12'),
      'Signature on Page 3 of 12, 150 by 50 points, 72 from the left and 600 from the top',
    );
    assert.equal(
      thingHeard(
        {
          id: 'b',
          kind: 'text',
          text: ' 1 December ',
          size: 9,
          page: 0,
          box: [0, 2.25, 60, 9.5],
        },
        'Page 1 of 1',
      ),
      'Text “1 December” on Page 1 of 1, 60 by 9.5 points, 0 from the left and 2.3 from the top',
    );
  });

  test('read by page, then down, then across', () => {
    const order = inReadingOrder([
      picture('c', 1, [0, 0, 10, 10]),
      picture('b', 0, [50, 100, 10, 10]),
      picture('a', 0, [300, 20, 10, 10]),
      picture('d', 0, [10, 100.2, 10, 10]),
    ]).map(({ id }) => id);
    assert.deepEqual(order, ['a', 'd', 'b', 'c']);
  });
});

describe('things kept with a tab', () => {
  test('what the screen made reads back as it was', () => {
    const things: Thing[] = [
      picture('a', 0, [10, 10, 150, 50]),
      {
        id: 'b',
        kind: 'text',
        text: 'Hi',
        size: 12,
        page: 1,
        box: [5, 5, 20, 15],
      },
      { id: 'c', kind: 'cross', page: 2, box: [5, 5, 14, 14] },
      { id: 'd', kind: 'box', page: 3, box: [5, 5, 50, 20], name: 'Redact' },
    ];
    assert.deepEqual(
      readThings(JSON.parse(JSON.stringify(things)), sizes),
      things,
    );
  });

  test('anything else is left out, and what is off its page comes back on', () => {
    const read = readThings(
      [
        null,
        'thing',
        [1, 2],
        { id: 'a', kind: 'picture', picture: '', page: 0, box: [0, 0, 1, 1] },
        { id: 'b', kind: 'script', page: 0, box: [0, 0, 10, 10] },
        { id: 'c', kind: 'tick', page: 99, box: [0, 0, 10, 10] },
        { id: 'd', kind: 'tick', page: 0.5, box: [0, 0, 10, 10] },
        { id: 'e', kind: 'tick', page: 0, box: [0, 0, '10', 10] },
        { id: 'f', kind: 'tick', page: 0, box: [0, 0, 10] },
        {
          id: 'g',
          kind: 'text',
          text: 7,
          size: 12,
          page: 0,
          box: [0, 0, 10, 10],
        },
        {
          id: 'h',
          kind: 'text',
          text: 'x',
          size: Number.NaN,
          page: 0,
          box: [0, 0, 10, 10],
        },
        {
          id: 'i',
          kind: 'tick',
          page: 0,
          box: [0, 0, 10, 10],
          name: 'n'.repeat(101),
        },
        { id: 'x'.repeat(65), kind: 'tick', page: 0, box: [0, 0, 10, 10] },
        { id: 'k', kind: 'tick', page: 0, box: [-50, 5_000, 1e9, 1e9] },
        { id: 'k', kind: 'cross', page: 0, box: [0, 0, 10, 10] },
        {
          id: 'l',
          kind: 'text',
          text: 'x',
          size: 1_000,
          page: 0,
          box: [0, 0, 10, 10],
        },
      ],
      sizes,
    );
    assert.deepEqual(
      read.map(({ id }) => id),
      ['k', 'l'],
    );
    near(read[0].box, [0, 842 - 595, 595, 595]);
    assert.equal(read[1].kind === 'text' && read[1].size, 144);
    for (const raw of [undefined, null, {}, 'x', 5])
      assert.deepEqual(readThings(raw, sizes), []);
  });

  test('a prototype in the data is only data', () => {
    const hostile = JSON.parse(
      '{"id":"a","kind":"tick","page":0,"box":[0,0,10,10],"__proto__":{"page":3}}',
    );
    const [thing] = readThings([hostile], sizes);
    assert.equal(thing.page, 0);
    assert.equal(Object.getPrototypeOf(thing), Object.prototype);
  });

  test('no more than a job takes', () => {
    const many = Array.from({ length: MAX_THINGS + 10 }, (_, i) => ({
      id: `t${i}`,
      kind: 'tick',
      page: 0,
      box: [0, 0, 10, 10],
    }));
    assert.equal(readThings(many, sizes).length, MAX_THINGS);
  });
});

describe('the stories of things on pages', () => {
  test('build', { timeout: 60_000 }, async () => {
    for (const story of ['viewer-things', 'viewer-things-mixed']) {
      const built = await buildStory(story);
      assert.ok(built.has('story.js'), story);
    }
  });
});
