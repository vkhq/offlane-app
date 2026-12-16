import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  changeIt,
  keptAsRunStarts,
  resultGroups,
} from '../../renderer/toolkit/rounds';
import type { ToolJob } from 'offlane-core/shared/tools';

const job = (id: string, status: ToolJob['status']) =>
  ({ id, status }) as ToolJob;

describe('a run that left out files added', () => {
  test('says so under its own group', () => {
    const note = 'scan.pdf was left out: it’s a scan with no text.';
    const groups = resultGroups(
      ['b', 'a'],
      [
        { ids: ['b'], settings: 'Word', leftOut: [note] },
        { ids: ['a'], settings: 'Excel' },
      ],
    );
    assert.deepEqual(groups[0].leftOut, [note]);
    assert.equal('leftOut' in groups[1], false);
  });

  test('keeps only words, as it is kept with the tab', () => {
    const rounds = [
      { ids: ['a'], settings: '', leftOut: ['a.pdf was left out.', 3, ''] },
    ] as unknown as Parameters<typeof resultGroups>[1];
    assert.deepEqual(resultGroups(['a'], rounds)[0].leftOut, [
      'a.pdf was left out.',
    ]);
  });
});

describe('a page run more than once', () => {
  test('one run shows as one group', () => {
    const groups = resultGroups(
      ['a'],
      [{ ids: ['a'], settings: 'Quality 80%' }],
    );
    assert.deepEqual(groups, [
      { ids: ['a'], settings: 'Quality 80%', title: 'Run 1' },
    ]);
  });

  test('each run is a group with its settings, the newest first', () => {
    const groups = resultGroups(
      ['c', 'b', 'a'],
      [
        { ids: ['c'], settings: 'Quality 60%' },
        { ids: ['b', 'a'], settings: 'Quality 80%' },
      ],
    );
    assert.deepEqual(
      groups.map((group) => [group.title, group.settings, group.ids]),
      [
        ['Run 2', 'Quality 60%', ['c']],
        ['Run 1', 'Quality 80%', ['b', 'a']],
      ],
    );
  });

  test('a job removed from the list leaves its group, and an empty one goes', () => {
    const groups = resultGroups(
      ['b'],
      [
        { ids: ['c'], settings: 'Quality 60%' },
        { ids: ['b', 'a'], settings: 'Quality 80%' },
      ],
    );
    assert.deepEqual(groups, [
      { ids: ['b'], settings: 'Quality 80%', title: 'Run 1' },
    ]);
  });

  test('a session saved before runs were grouped opens as it was', () => {
    // As History saved it then: the page's jobs, and no rounds or changing.
    const state = JSON.parse(
      JSON.stringify({
        items: [{ kind: 'saved-file', token: 't', name: 'a.mov', size: 1 }],
        values: { quality: 80 },
        jobs: ['b', 'a'],
        session: '00000000-0000-0000-0000-000000000000',
      }),
    ) as { jobs: string[]; rounds?: never; changing?: boolean };
    assert.deepEqual(resultGroups(state.jobs, state.rounds), [
      { ids: ['b', 'a'], title: 'Run 1' },
    ]);
    const jobs = [job('b', 'done'), job('a', 'done')];
    assert.equal(changeIt(jobs, state.changing ?? false), 'shown');
  });

  test('run again after such a session: its old runs are the first', () => {
    const groups = resultGroups(
      ['c', 'b', 'a'],
      [{ ids: ['c'], settings: 'Quality 60%' }],
    );
    assert.deepEqual(
      groups.map((group) => [group.title, group.ids]),
      [
        ['Run 2', ['c']],
        ['Run 1', ['b', 'a']],
      ],
    );
  });

  test('what was saved wrongly is ignored, not trusted', () => {
    const rounds = [
      { ids: 'a', settings: 3 },
      { ids: [1, 'a'], settings: '' },
      null,
    ] as never;
    assert.deepEqual(resultGroups(['a'], rounds), [
      { ids: ['a'], title: 'Run 1' },
    ]);
  });
});

describe('runs kept as a new run starts', () => {
  test('a run that failed goes, so it isn’t counted with the new one', () => {
    assert.deepEqual(keptAsRunStarts(['a'], [job('a', 'failed')]), []);
    assert.deepEqual(
      keptAsRunStarts(['b', 'a'], [job('b', 'cancelled'), job('a', 'failed')]),
      [],
    );
  });

  test('runs that made something stay, as the record of what was done', () => {
    // Change It runs again beside them: a failed one among them is part
    // of that run's record, as "1 of 2" was so of it.
    assert.deepEqual(
      keptAsRunStarts(['b', 'a'], [job('b', 'failed'), job('a', 'done')]),
      ['b', 'a'],
    );
    // One not heard of yet has only just started.
    assert.deepEqual(keptAsRunStarts(['a'], [undefined]), ['a']);
  });

  test('nothing to keep before the first run', () => {
    assert.deepEqual(keptAsRunStarts([], []), []);
  });

  test('a run again on some files keeps every run but those it redoes', () => {
    // A scan refused as slides and a damaged PDF, both failed: Convert to
    // Word runs the scan alone, so the damaged one's failure must stay.
    const jobs = [job('b', 'failed'), job('a', 'failed')];
    assert.deepEqual(keptAsRunStarts(['b', 'a'], jobs, ['b']), ['a']);
    // Beside a PDF that converted, as before: only the refused run goes.
    assert.deepEqual(
      keptAsRunStarts(
        ['b', 'a'],
        [job('b', 'failed'), job('a', 'done')],
        ['b'],
      ),
      ['a'],
    );
  });
});

describe('Change It', () => {
  test('shown once a run has ended, held while one runs', () => {
    assert.equal(changeIt([job('a', 'done')], false), 'shown');
    assert.equal(
      changeIt([job('b', 'running'), job('a', 'done')], false),
      'held',
    );
    // One not heard of yet has only just started.
    assert.equal(changeIt([undefined, job('a', 'done')], false), 'held');
  });

  test('not while the first run is still under way', () => {
    assert.equal(changeIt([job('a', 'running')], false), 'hidden');
  });

  test('not while open to change, nor when nothing was made', () => {
    assert.equal(changeIt([job('a', 'done')], true), 'hidden');
    assert.equal(changeIt([job('a', 'failed')], false), 'hidden');
    assert.equal(changeIt([], false), 'hidden');
  });
});
