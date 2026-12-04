// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  commandQ,
  NOTICE_SEEN_TEXT,
  noticeSeen,
  quitChosen,
  quitPlan,
  quitQuestion,
  tasksRunning,
  workUnderWay,
} from '../../main/quitting';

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

const running = [{ status: 'running' }, { status: 'queued' }];
const downloading = [{ status: 'downloading' }];

test('with the core in its own process, quitting never asks and never stops it', () => {
  for (const noticeSeen of [false, true]) {
    for (const ask of [false, true]) {
      const plan = quitPlan({
        coreInApp: false,
        ask,
        toolJobs: running,
        downloads: downloading,
        noticeSeen,
      });
      assert.equal(plan.question, null);
      assert.equal(plan.stopsCore, false);
    }
  }
});

test('the notice shows once, and only with work under way', () => {
  const first = quitPlan({
    coreInApp: false,
    ask: true,
    toolJobs: running,
    downloads: [],
    noticeSeen: false,
  });
  assert.equal(
    first.notice?.message,
    'Offlane keeps working in the background.',
  );
  assert.equal(
    first.notice?.detail,
    'You can stop it in Settings › Background.',
  );
  assert.equal(first.notice?.checkboxLabel, 'Don’t Show Again');
  assert.equal(first.notice?.checkboxChecked, true);
  // A download alone is work under way too.
  assert.ok(
    quitPlan({
      coreInApp: false,
      ask: true,
      toolJobs: [],
      downloads: downloading,
      noticeSeen: false,
    }).notice,
  );
  // Seen, it isn't shown again; with nothing under way, it isn't shown.
  assert.equal(
    quitPlan({
      coreInApp: false,
      ask: true,
      toolJobs: running,
      downloads: downloading,
      noticeSeen: true,
    }).notice,
    null,
  );
  assert.equal(
    quitPlan({
      coreInApp: false,
      ask: true,
      toolJobs: [{ status: 'done' }],
      downloads: [{ status: 'completed' }, { status: 'paused' }],
      noticeSeen: false,
    }).notice,
    null,
  );
});

test('with the core in this process, quitting stops it and asks as before', () => {
  const plan = quitPlan({
    coreInApp: true,
    ask: true,
    toolJobs: running,
    downloads: downloading,
    noticeSeen: false,
  });
  assert.equal(plan.stopsCore, true);
  assert.equal(plan.notice, null);
  assert.equal(plan.question?.message, 'Quit and stop 2 tasks?');
  assert.equal(
    quitPlan({
      coreInApp: true,
      ask: false,
      toolJobs: running,
      downloads: [],
      noticeSeen: false,
    }).question,
    null,
  );
});

test('whether the notice was seen is read from its file, safely', () => {
  assert.equal(noticeSeen(null), false);
  assert.equal(noticeSeen(''), false);
  assert.equal(noticeSeen('{'), false);
  assert.equal(noticeSeen('{"seen":"yes"}'), false);
  assert.equal(noticeSeen('[true]'), false);
  assert.equal(noticeSeen('null'), false);
  assert.equal(noticeSeen(NOTICE_SEEN_TEXT), true);
});

test('⌘Q puts the launcher away, else closes the window, else quits', () => {
  assert.equal(commandQ({ dismissed: true, reachable: true }), 'launcher-away');
  // The window closes and the app stays, so the launcher's hotkey stays
  // registered.
  assert.equal(commandQ({ dismissed: false, reachable: true }), 'close-window');
  assert.equal(commandQ({ dismissed: false, reachable: false }), 'quit');
});

test('work under way counts tool jobs and downloads going or waiting', () => {
  assert.equal(
    workUnderWay(
      [{ status: 'running' }, { status: 'failed' }],
      [
        { status: 'queued' },
        { status: 'probing' },
        { status: 'processing' },
        { status: 'paused' },
        { status: 'error' },
      ],
    ),
    4,
  );
});
