// The rows of runs that ended lately offer Dismiss in ⌘K, as the core gives
// them: the launcher adds nothing of its own for it, so this holds it to
// the core it pins.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type FinishedRun,
  finishedItem,
} from 'offlane-core/shared/launcher/finished';

const run = (more: Partial<FinishedRun>): FinishedRun => ({
  id: '00000000-0000-4000-8000-000000000000',
  title: 'Compressed a.pdf',
  detail: 'Saved as a.pdf',
  state: 'done',
  made: 1,
  endedAt: 0,
  carded: false,
  seen: false,
  retry: false,
  ...more,
});

describe('a Just Finished row', () => {
  test('can be dismissed, however it ended', () => {
    for (const ended of [
      run({}),
      run({ made: 3 }),
      run({ made: 0 }),
      run({ state: 'failed', made: 0, retry: true }),
    ]) {
      const { actions } = finishedItem(ended);
      assert.ok(actions.includes('dismiss'), JSON.stringify(ended));
    }
  });
});
