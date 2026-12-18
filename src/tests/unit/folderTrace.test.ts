// SPDX-License-Identifier: GPL-3.0-or-later
// The folder screens' trace: off unless asked for, and only the moments the
// page knows, each with a word of the app's own, so nothing typed or named
// by the person, and no path, is ever written through it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkFolderTrace,
  FOLDER_TRACE_EVENTS,
  FOLDER_TRACE_PREFIX,
  folderTraceLine,
  folderTraceOn,
} from '../../shared/folderTrace';

describe('the folder screens’ trace', () => {
  test('is on only when the app is started with OFFLANE_TRACE=folder', () => {
    assert.equal(folderTraceOn({}), false);
    assert.equal(folderTraceOn({ OFFLANE_TRACE: 'launcher' }), false);
    assert.equal(folderTraceOn({ OFFLANE_TRACE: '' }), false);
    assert.equal(folderTraceOn({ OFFLANE_TRACE: 'folder' }), true);
    assert.equal(folderTraceOn({ OFFLANE_TRACE: ' folder\n' }), true);
  });

  test('takes each moment the page knows, with or without a word', () => {
    for (const event of FOLDER_TRACE_EVENTS) {
      assert.deepEqual(checkFolderTrace({ event }), { event });
    }
    assert.deepEqual(
      checkFolderTrace({ event: 'settings.group', detail: 'folder' }),
      { event: 'settings.group', detail: 'folder' },
    );
    assert.deepEqual(
      checkFolderTrace({ event: 'steps.done', detail: 'needs-check' }),
      { event: 'steps.done', detail: 'needs-check' },
    );
  });

  test('refuses anything else the page sends', () => {
    for (const value of [
      null,
      'steps.mount',
      [],
      {},
      { event: 'steps.everything' },
      { event: 'steps.mount', detail: 7 },
      // A path, a name, words with spaces, or too long a word.
      { event: 'steps.screen', detail: '/Users/someone/Offlane' },
      { event: 'steps.screen', detail: '~/Offlane' },
      { event: 'steps.screen', detail: 'Studio Mac' },
      { event: 'steps.screen', detail: 'a'.repeat(41) },
      { event: 'steps.screen', detail: '' },
    ]) {
      assert.equal(checkFolderTrace(value), null, JSON.stringify(value));
    }
    // What isn't one of the moments is never written.
    assert.equal(folderTraceLine({ event: 'nope' }, 1), null);
  });

  test('writes one line: the prefix, then the moment and when', () => {
    const line = folderTraceLine(
      { event: 'steps.screen', detail: 'open', extra: 'dropped' },
      1_700_000_000_000.4,
    );
    assert.equal(
      line,
      `${FOLDER_TRACE_PREFIX}{"event":"steps.screen","detail":"open","at":1700000000000}`,
    );
    assert.equal(line?.includes('\n'), false);
  });
});
