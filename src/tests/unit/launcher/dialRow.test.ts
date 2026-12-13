import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  dialFace,
  dialKey,
  dialLabel,
  type DialHold,
  footerCommand,
  runStop,
  shownStop,
} from '../../../shared/launcher/dialRow';
import type {
  DialStop,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';

const stop = (label: string, command?: string): DialStop => ({
  label,
  title: `For ${label}`,
  note: `Until ${label}`,
  ...(command && { command }),
});

/** Don't Sleep's dial, as the core gives it, at its third stop. */
const row: LauncherItem = {
  id: 'phrase:dont-sleep:dial',
  source: 'phrase',
  title: 'For 1h',
  actions: ['stay-awake', 'stay-awake-screen-off'],
  command: 'caffeinate -di',
  dial: {
    stops: [
      stop('15m', 'caffeinate -di -t 900'),
      stop('30m', 'caffeinate -di -t 1800'),
      stop('1h', 'caffeinate -di -t 3600'),
      stop('∞'),
    ],
    at: 2,
  },
};

const plain: LauncherItem = {
  id: 'phrase:dont-sleep:until',
  source: 'phrase',
  title: 'Until Something Finishes…',
  actions: ['stay-awake'],
};

const press = (key: string, more: Partial<KeyboardEvent> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...more,
});

/** The caret at the end of "don't sleep", nothing selected. */
const atEnd = { length: 11, selectionStart: 11, selectionEnd: 11 };

describe('a dial in the launcher’s list', () => {
  test('shows its own stop until it is moved', () => {
    assert.equal(shownStop(row, null, 'don’t sleep'), 2);
    assert.equal(shownStop(plain, null, 'don’t sleep'), null);
  });

  test('← and → move it one stop, and stop at the ends', () => {
    const right = dialKey(press('ArrowRight'), atEnd, row, null, 'dont sleep');
    assert.deepEqual(right, {
      query: 'dont sleep',
      itemId: row.id,
      at: 3,
    });
    // At the end it stays, and the key is still the dial's.
    assert.equal(
      dialKey(press('ArrowRight'), atEnd, row, right, 'dont sleep')?.at,
      3,
    );
    const left = dialKey(press('ArrowLeft'), atEnd, row, right, 'dont sleep');
    assert.equal(left?.at, 2);
    let hold: DialHold | null = left;
    for (let n = 0; n < 5; n += 1) {
      hold = dialKey(press('ArrowLeft'), atEnd, row, hold, 'dont sleep');
    }
    assert.equal(hold?.at, 0);
  });

  test('the field keeps ← and → with a modifier, a selection, or the caret inside the text', () => {
    for (const more of [
      { altKey: true },
      { metaKey: true },
      { shiftKey: true },
      { ctrlKey: true },
    ]) {
      assert.equal(
        dialKey(press('ArrowLeft', more), atEnd, row, null, 'x'),
        null,
      );
    }
    assert.equal(
      dialKey(
        press('ArrowLeft'),
        { length: 11, selectionStart: 3, selectionEnd: 3 },
        row,
        null,
        'x',
      ),
      null,
    );
    assert.equal(
      dialKey(
        press('ArrowRight'),
        { length: 11, selectionStart: 0, selectionEnd: 11 },
        row,
        null,
        'x',
      ),
      null,
    );
    // Other keys, and rows without a dial, are never the dial's.
    assert.equal(dialKey(press('ArrowUp'), atEnd, row, null, 'x'), null);
    assert.equal(dialKey(press('ArrowLeft'), atEnd, plain, null, 'x'), null);
    assert.equal(
      dialKey(press('ArrowLeft'), atEnd, undefined, null, 'x'),
      null,
    );
  });

  test('keeps the stop chosen until what is typed changes', () => {
    const hold = { query: 'awake', itemId: row.id, at: 0 };
    assert.equal(shownStop(row, hold, 'awake'), 0);
    assert.equal(shownStop(row, hold, 'awake 2h'), 2);
    // Another row's stop, or one the dial no longer has, isn't this one's.
    assert.equal(shownStop(row, { ...hold, itemId: 'phrase:x:y' }, 'awake'), 2);
    assert.equal(shownStop(row, { ...hold, at: 9 }, 'awake'), 2);
  });

  test('a run asks for the stop shown, and only a dial’s row asks for one', () => {
    assert.equal(runStop(row, null, 'awake'), 2);
    assert.equal(
      runStop(row, { query: 'awake', itemId: row.id, at: 1 }, 'awake'),
      1,
    );
    assert.equal(runStop(plain, null, 'awake'), undefined);
  });

  test('the footer shows the command of the stop shown, or the row’s own', () => {
    assert.equal(footerCommand(row, null, 'q'), 'caffeinate -di -t 3600');
    assert.equal(
      footerCommand(row, { query: 'q', itemId: row.id, at: 3 }, 'q'),
      'caffeinate -di',
    );
    assert.equal(footerCommand({ ...plain, command: 'top' }, null, 'q'), 'top');
    assert.equal(footerCommand(plain, null, 'q'), undefined);
    assert.equal(footerCommand(undefined, null, 'q'), undefined);
  });

  test('is drawn at its share of the scale, and read aloud as one', () => {
    const face = dialFace(row, null, 'q');
    assert.ok(face);
    assert.equal(face.share, 2 / 3);
    assert.equal(dialLabel(face), 'For 1h, Until 1h, 3 of 4');
    assert.equal(dialFace(plain, null, 'q'), null);
    // A dial with one stop sits at the start; one with none is a plain row.
    const one = { ...row, dial: { stops: [stop('∞')], at: 0 } };
    assert.equal(dialFace(one, null, 'q')?.share, 0);
    assert.equal(
      dialFace({ ...row, dial: { stops: [], at: 0 } }, null, 'q'),
      null,
    );
  });

  test('a dial whose own stop is past its end shows its first', () => {
    const odd = { ...row, dial: { stops: row.dial!.stops, at: 7 } };
    assert.equal(shownStop(odd, null, 'q'), 0);
  });
});
