// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  jobRoute,
  SHOW_JOB_ARG,
  showJobArg,
  showJobEvent,
} from '../../main/showJob';

const id = '3f1c2b9e-1111-4222-8333-944455556666';

test('the job to show is read from the arguments the core starts the app with', () => {
  assert.equal(showJobArg(['Offlane', SHOW_JOB_ARG, id]), id);
  assert.equal(showJobArg(['Offlane']), null);
  assert.equal(showJobArg(['Offlane', SHOW_JOB_ARG]), null);
  // Only an id: never a path, an option or something long.
  assert.equal(showJobArg(['Offlane', SHOW_JOB_ARG, '../x']), null);
  assert.equal(showJobArg(['Offlane', SHOW_JOB_ARG, '--core']), null);
  assert.equal(showJobArg(['Offlane', SHOW_JOB_ARG, 'a'.repeat(65)]), null);
});

test('the job to show is read from the core’s event, as untrusted', () => {
  assert.equal(showJobEvent({ job: id }), id);
  for (const bad of [null, 'x', {}, { job: 1 }, { job: '/etc' }, [id]]) {
    assert.equal(showJobEvent(bad), null);
  }
});

test('a job shows on its tool’s page, a download in History, nothing else at all', () => {
  const tools = [{ id, toolId: 'compress-video' }];
  const downloads = [{ id: 'dl-1' }];
  assert.equal(jobRoute(id, tools, downloads), '/compress-video');
  assert.equal(jobRoute('dl-1', tools, downloads), '/history');
  // One the core doesn't have now shows nothing.
  assert.equal(jobRoute('gone', tools, downloads), null);
  // A tool id that isn't one never becomes a route.
  assert.equal(jobRoute(id, [{ id, toolId: '../settings' }], downloads), null);
  assert.equal(jobRoute(id, [{ id, toolId: 'a/b' }], downloads), null);
});
