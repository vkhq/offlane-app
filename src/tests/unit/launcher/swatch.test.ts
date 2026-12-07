// The colours a calculation's row shows, and the row a typed colour gets.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readColour } from 'offlane-core/shared/launcher/calc/colour';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { answerItem } from '../../../renderer/launcher/providers/calculator';
import { swatchOf } from '../../../shared/launcher/swatch';

/** The signs the rows' numbers are written with. */
const POINT = { decimal: '.', group: ',' };

/** The row of what is typed, if it is a question about colours. */
function rowOf(typed: string): LauncherItem {
  const answer = readColour(typed);
  assert.ok(answer, `${typed} is read as a colour`);
  return answerItem(answer, POINT);
}

const withSwatch = (swatch: unknown): Pick<LauncherItem, 'calc'> => ({
  calc: { title: [], subtitle: [], swatch: swatch as string[] },
});

describe('a calculation’s swatch', () => {
  test('is the colour of an answer that is one', () => {
    assert.deepEqual(swatchOf(rowOf('#e5432a in rgb')), { ground: '#e5432a' });
    assert.deepEqual(swatchOf(rowOf('#fff')), { ground: '#ffffff' });
    assert.deepEqual(swatchOf(rowOf('colour red')), { ground: '#ff0000' });
    assert.deepEqual(swatchOf(rowOf('mix red and blue')), {
      ground: '#800080',
    });
  });

  test('keeps a colour’s alpha', () => {
    assert.deepEqual(swatchOf(rowOf('#e5432a at 50%')), {
      ground: '#e5432a80',
    });
  });

  test('is the text’s colour on its ground, for a contrast', () => {
    assert.deepEqual(swatchOf(rowOf('#fff on #e5432a')), {
      ground: '#e5432a',
      text: '#ffffff',
    });
  });

  test('is on no row but a colour’s', () => {
    const sum = answerItem(
      { result: '4', copy: '4', expression: '2 + 2' },
      POINT,
    );
    assert.equal(swatchOf(sum), null);
    assert.equal(swatchOf({}), null);
    assert.equal(swatchOf(withSwatch([])), null);
  });

  test('is refused for anything that isn’t plainly a colour', () => {
    for (const bad of [
      ['red'],
      ['#fff'],
      ['#12345'],
      ['#1234567'],
      ['#e5432a; fill: url(x)'],
      ['url(#a)'],
      ['#ffffff', 'currentColor'],
      ['#ffffff', '#000000', '#e5432a'],
      [7],
      '#ffffff',
      null,
    ]) {
      assert.equal(swatchOf(withSwatch(bad)), null, JSON.stringify(bad));
    }
  });
});

describe('a typed colour’s row', () => {
  test('is the calculator’s answer, with the core’s lines', () => {
    const row = rowOf('#e5432a in rgb');
    assert.equal(row.id, 'calc:answer');
    assert.equal(row.source, 'calc');
    assert.equal(row.title, 'rgb(229, 67, 42)');
  });

  test('can be copied in every format, and a sum only as it is', () => {
    assert.ok(rowOf('#e5432a').actions.includes('copy-swiftui'));
    assert.ok(!rowOf('#fff on #e5432a').actions.includes('copy-hex'));
    const sum = answerItem(
      { result: '4', copy: '4', expression: '2 + 2' },
      POINT,
    );
    assert.deepEqual(sum.actions, ['copy-result', 'copy-expression']);
  });
});
