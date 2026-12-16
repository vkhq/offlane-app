// The pills over a page's results say how its runs went in one style:
// Title Case, as the app's other labels.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  madeLabel,
  runStatus,
  warnedLabel,
} from '../../renderer/toolkit/verbs';

/** The short words Title Case leaves small, unless they start it. */
const small = new Set(['a', 'an', 'and', 'of', 'with', 'the', 'to', 'in']);

/** Whether every word of `label` starts with a capital or a digit, but
 *  for the small ones past its first word. */
const titleCase = (label: string) =>
  label
    .split(/[\s·,…%]+/)
    .filter(Boolean)
    .every(
      (word, at) => /^[\p{Lu}\d]/u.test(word) || (at > 0 && small.has(word)),
    );

const state = (active: boolean, done: boolean) => ({
  active,
  done,
  progress: null,
});

describe('the pills over a run’s results', () => {
  test('are all in Title Case', () => {
    const labels = [
      runStatus([state(false, false)]).label,
      runStatus([state(false, true), state(false, false)]).label,
      runStatus([state(false, true)]).label,
      runStatus([state(true, false), state(false, true)], 'Converting').label,
      runStatus([state(true, false)], 'Converting').label,
      warnedLabel(1, 1),
      warnedLabel(2, 2),
      warnedLabel(1, 3),
      warnedLabel(1, 2, 1),
      madeLabel('Convert', 'file', 1, 2),
    ];
    for (const label of labels)
      assert.ok(label && titleCase(label), label ?? '');
  });

  test('a run that failed says so as the others do', () => {
    assert.equal(runStatus([state(false, false)]).label, 'Didn’t Finish');
    assert.equal(
      runStatus([state(false, true), state(false, false)]).label,
      '1 of 2 Done',
    );
  });
});
