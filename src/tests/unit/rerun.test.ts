// Running a stage's files again with other values, from a result's card.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ToolJob } from 'offlane-core/shared/tools';
import { ownPatch, rerunOf, withPatch } from '../../renderer/toolkit/rerun';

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

describe('which files a run again is given', () => {
  const job = (id: string, input: string, status: ToolJob['status']) =>
    ({ id, input, status }) as ToolJob;
  const failed = (run: ToolJob) => run.status === 'failed';
  const files = [{ name: 'scan.pdf' }, { name: 'text.pdf' }];

  test('only those of the runs picked: the others stay as they were made', () => {
    const again = rerunOf(
      [job('a', 'scan.pdf', 'failed'), job('b', 'text.pdf', 'done')],
      files,
      failed,
    );
    assert.deepEqual(
      again.runs.map((run) => run.id),
      ['a'],
    );
    assert.deepEqual(again.files, [{ name: 'scan.pdf' }]);
  });

  test('a run not heard of yet, or of a file since taken out, gives none', () => {
    assert.deepEqual(
      rerunOf([undefined], files, () => true),
      {
        runs: [],
        files: [],
      },
    );
    const gone = rerunOf([job('a', 'other.pdf', 'failed')], files, failed);
    assert.deepEqual(gone.files, []);
  });

  test('two files of one name are both run, as which ran can’t be told', () => {
    const twins = [{ name: 'scan.pdf' }, { name: 'scan.pdf' }];
    const again = rerunOf([job('a', 'scan.pdf', 'failed')], twins, failed);
    assert.equal(again.files.length, 2);
  });
});
