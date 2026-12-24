// History counts the files a session's runs were on, not the runs: one file
// run twice reads as one file.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import type {
  SessionMeta,
  SessionStatus,
  SessionSummary,
} from 'offlane-core/shared/types';
import { statusLabel } from '../../renderer/components/historyWords';
import { statusOf } from '../../renderer/sessions';

/** What History says of a session whose runs stand as `states`. */
function said(
  states: SessionStatus[],
  meta: SessionMeta = {},
  progress: (number | null)[] = [],
) {
  const session: SessionSummary = {
    id: 'one',
    toolId: 'extract-text',
    title: 'scan.pdf',
    summary: '',
    meta: {
      jobs: Object.fromEntries(states.map((state, at) => [`run-${at}`, state])),
      doing: 'Extracting text',
      done: 'Extracted text',
      ...meta,
    },
    createdAt: 0,
    updatedAt: 0,
  };
  return statusLabel(
    session,
    statusOf(session.meta.jobs),
    new Map(progress.map((value, at) => [`run-${at}`, value])),
  );
}

describe('what History says of one file', () => {
  test('run twice is what it says of it run once', () => {
    assert.equal(said(['done']), 'Extracted text');
    assert.equal(said(['done', 'done'], { files: 1 }), 'Extracted text');
  });

  test('run twice, however the runs ended, has no count', () => {
    const one = { files: 1 };
    assert.equal(said(['failed', 'failed'], one), 'Failed');
    assert.equal(said(['failed', 'done'], one), 'Extracted text');
    assert.equal(said(['done', 'cancelled'], one), 'Cancelled');
    assert.equal(said(['done', 'paused'], one), 'Paused');
    assert.equal(
      said(['done', 'running'], one, [null, 45]),
      'Extracting text 45%',
    );
  });
});

describe('what History says of several files', () => {
  test('run once each counts them', () => {
    assert.equal(said(['done', 'done']), 'All 2 extracted text');
  });

  test('some of them run again counts each once', () => {
    const two = { files: 2 };
    assert.equal(said(['done', 'done', 'done'], two), 'All 2 extracted text');
    assert.equal(said(['failed', 'failed', 'failed'], two), 'All 2 failed');
    assert.equal(
      said(['done', 'running', 'failed'], two),
      'Extracting text · 1 of 2 extracted text · 1 failed',
    );
  });

  test('never reads as if all worked when a run did not', () => {
    // One file run twice and well both times, the other not: the runs are
    // counted, as which file each was on can't be told.
    const two = { files: 2 };
    assert.equal(
      said(['done', 'done', 'failed'], two),
      '2 of 3 extracted text · 1 failed',
    );
    assert.equal(
      said(['done', 'failed', 'done', 'done'], two),
      '3 of 4 extracted text · 1 failed',
    );
    assert.equal(
      said(['done', 'cancelled', 'done'], two),
      'Cancelled · 2 of 3 extracted text',
    );
    assert.equal(
      said(['done', 'done', 'cancelled', 'failed'], two),
      'Cancelled · 2 of 4 extracted text · 1 failed',
    );
    assert.equal(
      said(['paused', 'done', 'done', 'failed'], two),
      'Paused · 2 of 4 extracted text · 1 failed',
    );
    assert.equal(
      said(['running', 'done', 'done', 'failed'], two),
      'Extracting text · 2 of 4 extracted text · 1 failed',
    );
  });

  test('never says more of them than there are', () => {
    assert.equal(
      said(['done', 'failed', 'failed', 'failed'], { files: 2 }),
      '1 of 2 extracted text · 1 failed',
    );
  });
});

describe('a session with no count of its files', () => {
  test('counts its runs, as before', () => {
    assert.equal(said([]), 'Draft');
    assert.equal(said(['done', 'done', 'done']), 'All 3 extracted text');
    assert.equal(
      said(['done', 'done', 'failed']),
      '2 of 3 extracted text · 1 failed',
    );
    assert.equal(said(['failed', 'failed']), 'All 2 failed');
  });

  test('of a playlist counts its videos, as before', () => {
    const playlist = { playlist: 6, doing: 'Downloading', done: 'Downloaded' };
    assert.equal(said([], playlist), 'Draft · 6 videos');
    assert.equal(said(['done'], playlist), '1 downloaded');
    assert.equal(said(['failed'], playlist), 'Failed · 0 of 1 downloaded');
    assert.equal(
      said(['done', 'done', 'cancelled', 'paused'], playlist),
      'Paused · 2 of 4 downloaded · 1 cancelled',
    );
  });
});

test('a download stopped reads Cancelled on its card, as in History', () => {
  // The card is drawn from the live downloads, so its source is read.
  const card = readFileSync(
    path.join(
      import.meta.dirname,
      '../../tools/video/download-video/DownloadList.tsx',
    ),
    'utf8',
  );
  assert.match(card, /case 'canceled':\s*return 'Cancelled';/);
  assert.doesNotMatch(card, /Canceled/);
});
