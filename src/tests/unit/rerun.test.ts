// Running a stage's files again with other values, from a result's card.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ownPatch, withPatch } from '../../renderer/toolkit/rerun';

describe('a run again with other values', () => {
  const values = { format: 'PowerPoint', password: '' };

  test('puts the values given over the stage’s own', () => {
    assert.deepEqual(withPatch(values, { format: 'Word' }), {
      format: 'Word',
      password: '',
    });
    // The stage's own are left as they were.
    assert.equal(values.format, 'PowerPoint');
  });

  test('never gives a tool an option it doesn’t have', () => {
    assert.deepEqual(ownPatch(values, { format: 'Word', quality: 60 }), {
      format: 'Word',
    });
    assert.deepEqual(withPatch(values, { quality: 60 }), values);
    assert.deepEqual(
      withPatch(values, JSON.parse('{"__proto__": {"x": 1}}')),
      values,
    );
  });
});
