// The parts a calculation's lines are coloured in, and the row they are on.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { numberStyle } from 'offlane-core/shared/launcher/calc/numbers';
import { calculate } from '../../../shared/launcher/calc';
import { answerItem } from '../../../renderer/launcher/providers/calculator';
import { spansOf } from '../../../shared/launcher/calcSpans';

/** The row of a sum typed with a decimal comma. */
function rowOf(typed: string) {
  const numbers = numberStyle('comma', 'en-US');
  const answer = calculate(typed, 'en-US', undefined, numbers);
  assert.ok(answer, `${typed} has an answer`);
  return answerItem(answer, numbers);
}

/** Each part that isn't plain text, as "kind:text". */
const coloured = (line: string, parts: unknown) =>
  spansOf(line, parts)
    ?.filter(({ kind }) => kind !== 'text')
    .map(({ kind, text }) => `${kind}:${text}`);

describe('a calculation’s parts', () => {
  test('are its numbers, units and operators, with the sign chosen', () => {
    const row = rowOf('2,5 km * 1000 in m');
    assert.equal(row.title, '2.500.000 m');
    assert.deepEqual(coloured(row.title, row.calc?.title), [
      'number:2.500.000',
      'unit:m',
    ]);
    assert.deepEqual(coloured(row.subtitle ?? '', row.calc?.subtitle), [
      'number:2,5',
      'unit:km',
      'operator:×',
      'number:1000',
      'operator:→',
      'unit:m',
    ]);
  });

  test('joined are the line, nothing added or lost', () => {
    for (const typed of ['10 / 4', '20% of 80', '72 f in c', '=1/3']) {
      const row = rowOf(typed);
      for (const [line, parts] of [
        [row.title, row.calc?.title],
        [row.subtitle ?? '', row.calc?.subtitle],
      ] as const) {
        const spans = spansOf(line, parts);
        assert.ok(spans, `${line} is in parts`);
        assert.equal(spans.map(({ text }) => text).join(''), line);
      }
    }
  });

  test('are refused where they say something other than the line', () => {
    assert.equal(spansOf('4', [{ text: '5', kind: 'number' }]), null);
    assert.equal(
      spansOf('2 + 2', [
        { text: '2', kind: 'number' },
        { text: ' + ', kind: 'operator' },
      ]),
      null,
    );
  });

  test('are refused where they aren’t parts at all', () => {
    assert.equal(spansOf('4', undefined), null);
    assert.equal(spansOf('4', '4'), null);
    assert.equal(spansOf('4', [null]), null);
    assert.equal(spansOf('4', [{ text: 4, kind: 'number' }]), null);
    assert.equal(spansOf('4', [{ text: '4', kind: 'heading' }]), null);
    assert.equal(spansOf('4', [{ text: '4' }]), null);
  });

  test('leave a line with nothing to colour as it is', () => {
    assert.equal(spansOf('Open', [{ text: 'Open', kind: 'text' }]), null);
    assert.equal(spansOf('', []), null);
  });
});
