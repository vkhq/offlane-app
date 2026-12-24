// SPDX-License-Identifier: GPL-3.0-or-later
// What the core notes of a finished download ("Saved as 3 files, …") is said
// on its card in Download Video's list, and nothing is where there is none,
// or where what came isn't text.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { Job } from 'offlane-core/shared/types';

import { page, settle } from './toolPages';
import { downloadNote, noteDownloads } from '../../renderer/downloads';
import { DownloadResults } from '../../tools/video/download-video/DownloadList';
import type { FakeElement } from './fakeEventPage';

const NOTE = 'Saved as 3 files, as its pieces couldn’t be joined into one.';

let made = 0;
const download = (over: Record<string, unknown> = {}) =>
  ({
    id: `download-${++made}`,
    url: 'https://example.com/film',
    status: 'completed',
    quality: '720',
    subtitles: false,
    outputDir: '/saved',
    outputPath: '/saved/Film.mp4',
    title: 'Film',
    fileSize: 48_000_000,
    createdAt: made,
    updatedAt: made,
    attempts: 1,
    ...over,
  }) as Job;

/** The list of these downloads, as the page draws it. */
async function drawn(...jobs: Job[]) {
  const { createRoot } = await import('react-dom/client');
  const box: FakeElement = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () => {
    noteDownloads(jobs);
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(DownloadResults, { ids: jobs.map(({ id }) => id) }),
      ),
    );
  });
  // The store is there once the list has been drawn.
  await act(async () => noteDownloads(jobs));
  await settle();
  const lines = box.querySelectorAll('p').map((line) => line.textContent);
  const text = box.textContent;
  await act(async () => root.unmount());
  return { lines, text };
}

describe('a finished download’s note', () => {
  test('is a line of its own on its card, in full', async () => {
    const { lines, text } = await drawn(download({ note: ` ${NOTE}\n` }));
    assert.ok(lines.includes(NOTE), text);
    assert.match(text, /MP4 · 720p · 48 MB/);
  });

  test('follows what a finished sound is, as other tools’ sounds have it', async () => {
    const sound = { quality: 'audio', outputPath: '/saved/Song.m4a' };
    const { text } = await drawn(download({ ...sound, note: NOTE }));
    assert.ok(text.includes(`M4A · Audio · 48 MB · ${NOTE}`), text);
    const { text: plain } = await drawn(download(sound));
    assert.ok(plain.includes('M4A · Audio · 48 MB'), plain);
    assert.ok(!plain.includes('48 MB ·'), plain);
  });

  test('without one, nothing is said', async () => {
    const { lines, text } = await drawn(download());
    assert.match(text, /MP4 · 720p · 48 MB/);
    assert.deepEqual(lines, []);
  });

  test('is taken only as text, and only once it is finished', () => {
    assert.equal(downloadNote(download({ note: NOTE })), NOTE);
    for (const note of [undefined, null, '', '  ', 3, ['a'], { text: 'a' }]) {
      assert.equal(downloadNote(download({ note })), undefined);
    }
    for (const status of ['downloading', 'paused', 'failed', 'canceled']) {
      assert.equal(downloadNote(download({ status, note: NOTE })), undefined);
    }
  });
});
