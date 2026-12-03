import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  notReadyNote,
  readyOnly,
  soonLast,
} from '../../renderer/toolkit/readiness';
import { readyToolIds } from 'offlane-core/shared/launcher/fileTools';

const tools = [
  { id: 'merge-pdfs' },
  { id: 'compress-video' },
  { id: 'download-video', enabledBy: 'ytdlp' as const },
  { id: 'trim-video' },
];

describe('tools that can’t run yet', () => {
  test('come after the ready ones, marked, each keeping its order', () => {
    const ready = new Set(
      readyToolIds(tools, ['compress-video', 'trim-video']),
    );
    assert.deepEqual(
      soonLast(tools, ready).map(({ tool, soon }) => [tool.id, soon]),
      [
        ['compress-video', false],
        ['download-video', false],
        ['trim-video', false],
        ['merge-pdfs', true],
      ],
    );
  });

  test('until it is known, nothing is marked or moved', () => {
    assert.deepEqual(
      soonLast(tools, null).map(({ tool, soon }) => [tool.id, soon]),
      tools.map((tool) => [tool.id, false]),
    );
    assert.equal(readyOnly(tools, null).length, tools.length);
  });

  test('are left out where only ready ones are offered', () => {
    const ready = new Set(['trim-video']);
    assert.deepEqual(
      readyOnly(tools, ready).map((tool) => tool.id),
      ['trim-video'],
    );
  });

  test('say so in words that never blame a connection', () => {
    const note = notReadyNote('Merge PDFs');
    assert.match(note, /^Merge PDFs isn’t ready yet/);
    assert.doesNotMatch(note, /connected/);
  });
});
