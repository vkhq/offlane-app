// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { quitChosen, quitQuestion, tasksRunning } from '../../main/quitting';

test('quitting asks only with tool jobs under way, Cancel first', () => {
  assert.equal(quitQuestion(tasksRunning([])), null);
  assert.equal(
    quitQuestion(
      tasksRunning([
        { status: 'done' },
        { status: 'failed' },
        { status: 'cancelled' },
      ]),
    ),
    null,
  );
  const two = quitQuestion(
    tasksRunning([
      { status: 'running' },
      { status: 'queued' },
      { status: 'done' },
    ]),
  );
  assert.equal(two?.message, 'Quit and stop 2 tasks?');
  assert.deepEqual(two?.buttons, ['Cancel', 'Quit']);
  assert.equal(two?.defaultId, 0);
  assert.equal(two?.cancelId, 0);
  assert.equal(quitQuestion(1)?.message, 'Quit and stop 1 task?');
  // Only Quit quits: Cancel, Esc and closing the dialog don't.
  assert.equal(quitChosen(1), true);
  assert.equal(quitChosen(0), false);
});
