// SPDX-License-Identifier: GPL-3.0-or-later
// Cut by Words' channels: the words of a file, asked of the core as the
// page that asked, by a reference the core checks; a hearing stopped by its
// ticket, and only that one; and the core's refusals passed on in its own
// words. What a page may not ask is refused before the core is asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pageOf } from 'offlane-core/shared/core/owner';
import { errorCodes } from 'offlane-core/shared/core/errors';
import { CUT_WORDS_IPC } from '../../../shared/cutWords';
import type { MethodTable } from '../../../main/ipc/adapter';
import { registerCutWords } from '../../../main/media/cutWords';

type Call = {
  name: string;
  page: string;
  params: unknown;
  signal: AbortSignal;
};

const ref = { source: 'file', token: 'tok-1' };

/** The channels, over a core whose `media.words` answers with `answer`,
 *  or waits until its call is stopped where `answer` is 'wait'. */
function channels(answer: unknown = null, refusal?: string) {
  const calls: Call[] = [];
  const handlers = new Map<
    string,
    (page: { id: number }, ...args: unknown[]) => Promise<unknown> | unknown
  >();
  const registry: MethodTable = {
    has: () => true,
    call: (name, ctx, params) => {
      calls.push({ name, page: pageOf(ctx.owner), params, signal: ctx.signal });
      if (refusal) {
        return Promise.resolve({
          error: { code: errorCodes.failed, message: refusal },
        });
      }
      if (answer !== 'wait') return Promise.resolve({ result: answer });
      return new Promise((resolve) =>
        ctx.signal.addEventListener('abort', () =>
          resolve({
            error: { code: errorCodes.failed, message: 'Cancelled' },
          }),
        ),
      );
    },
  };
  registerCutWords({
    handleFrom: (channel, fn) =>
      handlers.set(
        channel,
        fn as (page: { id: number }, ...args: unknown[]) => unknown,
      ),
    registry,
  });
  const words = handlers.get(CUT_WORDS_IPC.words)!;
  const stop = handlers.get(CUT_WORDS_IPC.stop)!;
  return { calls, words, stop };
}

describe('Cut by Words’ channels', () => {
  test('asks the core for a page of words, as the page that asked', async () => {
    const page = { language: 'en', words: [], next: null };
    const { calls, words } = channels(page);
    assert.deepEqual(await words({ id: 7 }, ref, 0, false, 'a1'), page);
    assert.equal(calls[0].name, 'media.words');
    assert.equal(calls[0].page, '7');
    assert.deepEqual(calls[0].params, {
      media: { source: 'file', token: 'tok-1' },
      from: 0,
      hear: false,
    });
  });

  test('hears only when the page says so, exactly', async () => {
    const { calls, words } = channels();
    await words({ id: 1 }, ref, 40, 'yes', 't');
    await words({ id: 1 }, ref, 0, true, 't');
    assert.equal((calls[0].params as { hear: boolean }).hear, false);
    assert.equal((calls[1].params as { hear: boolean }).hear, true);
    assert.equal((calls[0].params as { from: number }).from, 40);
  });

  test('Cancel stops the call its ticket names, and no other', async () => {
    const { calls, words, stop } = channels('wait');
    const mine = words({ id: 1 }, ref, 0, true, 'mine');
    const other = words({ id: 1 }, ref, 0, true, 'other');
    const elsewhere = words({ id: 2 }, ref, 0, true, 'mine');
    await stop({ id: 1 }, 'mine');
    await assert.rejects(Promise.resolve(mine), { message: 'Cancelled' });
    assert.ok(calls[0].signal.aborted);
    assert.ok(!calls[1].signal.aborted);
    // Another page's call with the same ticket is its own.
    assert.ok(!calls[2].signal.aborted);
    await stop({ id: 1 }, 'other');
    await stop({ id: 2 }, 'mine');
    await assert.rejects(Promise.resolve(other));
    await assert.rejects(Promise.resolve(elsewhere));
    // Stopping what isn't under way does nothing.
    await stop({ id: 1 }, 'gone');
  });

  test('every refusal of the core’s reaches the page in its own words', async () => {
    for (const said of [
      'FFmpeg isn’t installed yet.',
      'No speech engine is ready to hear it yet.',
      'No words could be heard in this file.',
      'That file is no longer available.',
    ]) {
      const { words } = channels(null, said);
      await assert.rejects(
        Promise.resolve(words({ id: 1 }, ref, 0, true, 't')),
        {
          message: said,
        },
      );
    }
  });

  test('what a page may not ask is refused before the core is asked', async () => {
    const { calls, words, stop } = channels();
    const bad: unknown[][] = [
      [{ source: 'path', path: '/etc/passwd' }, 0, false, 't'],
      [null, 0, false, 't'],
      [ref, -1, false, 't'],
      [ref, 1.5, false, 't'],
      [ref, '0', false, 't'],
      [ref, 0, false, ''],
      [ref, 0, false, 'x'.repeat(65)],
      [ref, 0, false, '../t'],
      [ref, 0, false, 7],
    ];
    for (const args of bad) {
      await assert.rejects(
        Promise.resolve().then(() => words({ id: 1 }, ...args)),
        { message: 'Invalid request' },
        JSON.stringify(args),
      );
    }
    assert.throws(() => stop({ id: 1 }, { ticket: 't' }), {
      message: 'Invalid request',
    });
    assert.equal(calls.length, 0);
  });
});
