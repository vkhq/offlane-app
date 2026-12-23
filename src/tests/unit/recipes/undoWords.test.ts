// What Undo of a recipe's run says: what went to the Trash, and why any
// file was left. One that changed since and one another run also made are
// told apart, each counted under its own reason, and a file that is only
// another run's too is never said to have changed.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { undoNote } from 'offlane-core/shared/launcher/undo';
import { runUndoWords } from '../../../shared/recipes/words';

describe('what Undo of a recipe’s run says', () => {
  test('everything moved', () => {
    assert.equal(runUndoWords({ moved: 3, left: 0 }), 'Moved to the Trash.');
  });

  test('some left as changed only, with no count of another run’s', () => {
    assert.equal(
      runUndoWords({ moved: 2, left: 1 }),
      '2 moved to the Trash. 1 changed since, so left as they are.',
    );
    assert.equal(
      runUndoWords({ moved: 0, left: 2 }),
      '0 moved to the Trash. 2 changed since, so left as they are.',
    );
  });

  test('some left as another run’s only, never said to have changed', () => {
    assert.equal(
      runUndoWords({ moved: 1, left: 1, theirs: 1 }),
      '1 moved to the Trash. 1 is also another run’s, so it was left.',
    );
    assert.equal(
      runUndoWords({ moved: 0, left: 2, theirs: 2 }),
      '0 moved to the Trash. 2 are also another run’s, so they were left.',
    );
  });

  test('both at once, each counted under its own reason', () => {
    assert.equal(
      runUndoWords({ moved: 1, left: 3, theirs: 2 }),
      '1 moved to the Trash. 1 changed since, so left as they are. 2 are also another run’s, so they were left.',
    );
  });

  test('a count of none reads as no count, and one too many as all left', () => {
    assert.equal(
      runUndoWords({ moved: 2, left: 1, theirs: 0 }),
      runUndoWords({ moved: 2, left: 1 }),
    );
    assert.equal(
      runUndoWords({ moved: 2, left: 1, theirs: 5 }),
      runUndoWords({ moved: 2, left: 1, theirs: 1 }),
    );
  });

  test('another run’s is said in the words the launcher’s Undo has', () => {
    for (const [theirs, words] of [
      [1, 'is also another run’s, so it was left.'],
      [2, 'are also another run’s, so they were left.'],
    ] as const) {
      assert.ok(
        undoNote(1, theirs, undefined, { count: theirs }).endsWith(words),
      );
      assert.ok(
        runUndoWords({ moved: 1, left: theirs, theirs }).endsWith(words),
      );
    }
  });
});
