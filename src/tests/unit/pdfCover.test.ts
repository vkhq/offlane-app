// SPDX-License-Identifier: GPL-3.0-or-later
// A PDF result card's picture: the first page of the first PDF a run made,
// opened by token and always closed again.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readPageUrl } from 'offlane-core/shared/pdf/pageUrl';
import type { PdfInfo, PdfOpened } from 'offlane-core/shared/pdf/types';
import { type CoverApi, coverOf } from '../../renderer/pdf/cover';

const ID = 'abcdefghijklmnop1234';

const info = (pages: number): PdfInfo => ({
  id: ID,
  name: 'notes.pdf',
  bytes: 1000,
  version: 3,
  pages: Array.from({ length: pages }, (_, at) => ({
    width: 595,
    height: 842,
    turn: 0,
    label: String(at + 1),
  })),
  outline: false,
  forms: false,
  signed: false,
  xfa: false,
  attachments: 0,
  repaired: false,
  limits: { print: true, copy: true, edit: true },
  encrypted: 'no',
});

/** A fake app that answers `opened` for any token, and notes what was
 *  asked of it. */
function fake(opened: PdfOpened, loads: 'ok' | 'fail' = 'ok') {
  const asked = {
    outputs: [] as [string, number][],
    tokens: [] as string[],
    closed: [] as string[],
    loaded: [] as string[],
  };
  const api: CoverApi = {
    outputFile: async (id, index) => {
      asked.outputs.push([id, index]);
      return { token: `token-${id}` };
    },
    open: async (token) => {
      asked.tokens.push(token);
      return opened;
    },
    close: (id) => asked.closed.push(id),
    load: async (url) => {
      asked.loaded.push(url);
      if (loads === 'fail') throw new Error('No picture');
    },
  };
  return { api, asked };
}

describe('a PDF result card’s picture', () => {
  test('is the first page of the run’s first PDF, and lets it go', async () => {
    const { api, asked } = fake({ state: 'ready', info: info(4) });
    const url = await coverOf(api, 'job-1', 160);
    assert.deepEqual(asked.outputs, [['job-1', 0]]);
    assert.deepEqual(asked.tokens, ['token-job-1']);
    assert.deepEqual(readPageUrl(url ?? ''), {
      id: ID,
      page: 0,
      width: 160,
      version: 3,
      priority: 'visible',
    });
    assert.deepEqual(asked.loaded, [url]);
    assert.deepEqual(asked.closed, [ID]);
  });

  test('is none for a locked PDF, which is closed', async () => {
    const { api, asked } = fake({ state: 'locked', id: ID, name: 'x.pdf' });
    assert.equal(await coverOf(api, 'job-1', 160), null);
    assert.deepEqual(asked.closed, [ID]);
    assert.deepEqual(asked.loaded, []);
  });

  test('is none for one that couldn’t be opened', async () => {
    const { api, asked } = fake({
      state: 'failed',
      name: 'x.pdf',
      reason: 'damaged',
    });
    assert.equal(await coverOf(api, 'job-1', 160), null);
    assert.deepEqual(asked.closed, []);
  });

  test('is none for one with no pages, which is closed', async () => {
    const { api, asked } = fake({ state: 'ready', info: info(0) });
    assert.equal(await coverOf(api, 'job-1', 160), null);
    assert.deepEqual(asked.closed, [ID]);
  });

  test('closes the PDF when its picture doesn’t come', async () => {
    const { api, asked } = fake({ state: 'ready', info: info(1) }, 'fail');
    await assert.rejects(coverOf(api, 'job-1', 160));
    assert.deepEqual(asked.closed, [ID]);
  });
});
