// Mark Up Image's work as its page keeps it: written as the core reads
// it, read back only when it is work the core takes and was made on a
// picture of the same size, and why the save button is held. Also what
// the page says of each mark.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DEFAULT_BACKDROP } from 'offlane-core/shared/images/backdrop';
import {
  GONE_FOR_GOOD,
  type Mark,
  type Measure,
  MOST_POINTS,
  NOTHING_MARKED,
  readWork,
  replacesPixels,
  UNREADABLE,
} from 'offlane-core/shared/images/markup';
import {
  addMark,
  removeMark,
  setCrop,
  startEditing,
  undo,
} from 'offlane-core/shared/images/markupEdit';
import { MAX_PLAN_BYTES } from 'offlane-core/shared/tools';
import {
  baseWidth,
  colourName,
  lookFor,
  restyled,
} from '../../../shared/markup/look';
import { heldBy, restore, valueOf } from '../../../shared/markup/work';
import {
  BLUR_NOTE,
  describeMark,
  pictureLabel,
} from '../../../shared/markup/words';

const measure: Measure = { ascent: 1.069, descent: 0.293, advance: () => 0.6 };
const arrow: Mark = {
  kind: 'arrow',
  from: [10.123456, 10],
  to: [90, 50],
  colour: '#e5383b',
  width: 4,
};

describe('the work, as the tool’s value', () => {
  test('nothing marked is an empty value, which holds the button', () => {
    const state = startEditing(100, 80);
    assert.equal(valueOf(state, null), '');
    assert.equal(heldBy(''), NOTHING_MARKED);
  });

  test('marks go in as the core reads them, to a tenth of a pixel', () => {
    const { state } = addMark(startEditing(100, 80), arrow);
    const value = valueOf(state, null);
    const work = readWork(value);
    assert.ok(work);
    assert.deepEqual(
      work.marks[0].kind === 'arrow' && work.marks[0].from,
      [10.1, 10],
    );
    assert.equal(heldBy(value), null);
  });

  test('a backdrop alone is something to save', () => {
    const value = valueOf(startEditing(100, 80), DEFAULT_BACKDROP);
    assert.equal(heldBy(value), null);
    assert.deepEqual(readWork(value)?.backdrop, DEFAULT_BACKDROP);
  });

  test('a crop of the whole picture is no crop', () => {
    const state = setCrop(startEditing(100, 80), [0, 0, 100, 80]);
    assert.equal(heldBy(valueOf(state, null)), NOTHING_MARKED);
  });

  test('undo back to the start leaves nothing to save', () => {
    let { state } = addMark(startEditing(100, 80), arrow);
    state = removeMark(state, 1);
    state = undo(undo(state));
    assert.equal(state.marks.length, 0);
    assert.equal(valueOf(state, null), '');
  });

  test('read back with nothing to undo, for a picture of the same size', () => {
    let { state } = addMark(startEditing(100, 80), arrow);
    state = setCrop(state, [10, 10, 50, 40]);
    const value = valueOf(state, DEFAULT_BACKDROP);
    const back = restore(value, 100, 80);
    assert.ok(back);
    assert.equal(back.state.marks.length, 1);
    assert.deepEqual(back.state.crop, [10, 10, 50, 40]);
    assert.equal(back.state.past.length, 0);
    assert.equal(back.state.next, 2);
    assert.deepEqual(back.backdrop, DEFAULT_BACKDROP);
    assert.equal(restore(value, 101, 80), null);
  });

  test('a value that isn’t the core’s work is never read back', () => {
    assert.equal(restore('{"width":1}', 1, 1), null);
    assert.equal(restore('<svg/>', 1, 1), null);
    const hostile = JSON.stringify({
      width: 100,
      height: 80,
      marks: [{ ...arrow, colour: '"/><script>' }],
      crop: null,
    });
    assert.equal(restore(hostile, 100, 80), null);
    assert.equal(heldBy(hostile), UNREADABLE);
  });

  test('the most points a save takes still fit in a run', () => {
    let state = startEditing(65_535, 65_535);
    const points = Array.from(
      { length: 4000 },
      (_, i) => [60_000.123 + i / 7, 61_000.456 - i / 3] as [number, number],
    );
    for (let i = 0; i < MOST_POINTS / 4000; i += 1) {
      state = addMark(state, {
        kind: 'pen',
        points,
        colour: '#e5383b',
        width: 200,
      }).state;
    }
    const value = valueOf(state, null);
    assert.ok(value.length > 0);
    assert.ok(new TextEncoder().encode(value).length <= MAX_PLAN_BYTES);
  });
});

describe('what the page says', () => {
  test('a mark: its kind, number, colour and place', () => {
    const words = describeMark(arrow, 1, 3, 100, 80, measure);
    assert.match(words, /^Arrow 2 of 3, Red, /);
    assert.match(words, /from 10, 10 to 90, 50/);
    const text: Mark = {
      kind: 'text',
      at: [70, 60],
      text: 'Two\nlines',
      colour: '#123456',
      size: 10,
    };
    assert.match(
      describeMark(text, 0, 1, 100, 80, measure),
      /“Two lines”, #123456, at the bottom right/,
    );
  });

  test('the picture, its marks and the tool chosen', () => {
    assert.equal(
      pictureLabel(10, 20, 1, 'blur'),
      'Picture, 10 by 20 pixels, 1 mark. Blur chosen.',
    );
  });

  test('Blur’s line points to Cover; covered parts are said to go for good', () => {
    assert.match(BLUR_NOTE, /Cover is the safer choice/);
    assert.ok(replacesPixels([{ kind: 'blur', box: [0, 0, 1, 1] }]));
    assert.match(GONE_FOR_GOOD, /replaced/);
  });

  test('colours by name, and others by their code', () => {
    assert.equal(colourName('#E5383B'), 'Red');
    assert.equal(colourName('#abcdef'), '#ABCDEF');
  });

  test('a picked mark takes a colour or a size it has, and no other', () => {
    const big = lookFor(1000, 1000, 3);
    const thick = restyled(arrow, { look: big, colour: '#000000' });
    assert.equal(thick.kind === 'arrow' && thick.width, big.width);
    assert.equal(thick.kind === 'arrow' && thick.colour, '#000000');
    const blur: Mark = { kind: 'blur', box: [0, 0, 5, 5] };
    assert.deepEqual(restyled(blur, { look: big, colour: '#000000' }), blur);
    const cover: Mark = { kind: 'cover', box: [0, 0, 5, 5], colour: '#000000' };
    assert.deepEqual(restyled(cover, { colour: '#ffffff' }), {
      ...cover,
      colour: '#ffffff',
    });
  });

  test('marks are thicker on larger pictures', () => {
    assert.equal(baseWidth(900, 1440), 6);
    assert.equal(baseWidth(2880, 1800), 12);
    // Words on a window's capture are no smaller than the window's own.
    assert.equal(lookFor(1000, 720).text, 40);
    assert.equal(lookFor(1000, 720).step, 45);
    assert.ok(lookFor(2880, 1800).text > lookFor(900, 1440).text);
  });
});
