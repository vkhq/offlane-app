// SPDX-License-Identifier: GPL-3.0-or-later
// Bytes carried in pieces the core's socket takes: a recording's piece as
// base64 text of at most 512 KB a call, in order, and a GIF asked for whole
// put together from the pieces the core sends, refusing any piece that
// doesn't fit the ones before it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { CallOutcome } from 'offlane-core/shared/core/errors';
import type { CallContext } from 'offlane-core/dist/core.js';
import {
  appContext,
  callForPage,
  type MethodTable,
} from '../../../main/ipc/adapter';
import {
  base64Pieces,
  bytesOf,
  checkGifPiece,
  inPieces,
  MAX_GIF_BYTES,
  RECORDING_PIECE_BYTES,
} from '../../../main/ipc/pieces';
import { PREVIEW_UNREADABLE } from '../../../shared/previewBytes';

/** Bytes that differ from place to place, so a misplaced piece shows. */
const bytesOfLength = (length: number) =>
  Uint8Array.from({ length }, (_, i) => (i * 7 + (i >> 8)) % 256);

type Call = { name: string; params: unknown };

/** A table that records what was called and answers with `answer`. */
function recording(
  answer: (call: Call, ctx: CallContext) => CallOutcome = () => ({
    result: null,
  }),
) {
  const calls: Call[] = [];
  const table: MethodTable = {
    has: (name) => name !== 'nothing',
    call: async (name, ctx, params) => {
      const call = { name, params };
      calls.push(call);
      return answer(call, ctx);
    },
  };
  return { calls, table };
}

describe('a recording’s pieces', () => {
  test('bytes are read from what the page sends, and nothing else', () => {
    const buffer = new Uint8Array([1, 2, 3, 4]).buffer;
    assert.deepEqual(bytesOf(buffer), new Uint8Array([1, 2, 3, 4]));
    assert.deepEqual(
      bytesOf(new Uint8Array(buffer, 1, 2)),
      new Uint8Array([2, 3]),
    );
    assert.equal(bytesOf('AAAA'), null);
    assert.equal(bytesOf({ byteLength: 3 }), null);
    assert.equal(bytesOf(null), null);
  });

  test('cut to the most the core takes, in order, each base64', () => {
    const bytes = bytesOfLength(RECORDING_PIECE_BYTES * 2 + 10);
    const pieces = base64Pieces(bytes);
    assert.equal(pieces.length, 3);
    for (const piece of pieces) {
      assert.ok(
        Buffer.from(piece, 'base64').byteLength <= RECORDING_PIECE_BYTES,
      );
      assert.ok(piece.length <= Math.ceil(RECORDING_PIECE_BYTES / 3) * 4);
    }
    assert.deepEqual(
      Buffer.concat(pieces.map((piece) => Buffer.from(piece, 'base64'))),
      Buffer.from(bytes),
    );
    assert.deepEqual(base64Pieces(new Uint8Array(0)), ['']);
    assert.deepEqual(base64Pieces(new Uint8Array([1, 2, 3])), ['AQID']);
  });

  test('a page’s piece goes as base64 calls, one after another', async () => {
    const { calls, table } = recording();
    const id = '0b5c4ad3-8a59-4d84-9e5c-0f1d2b6a7c11';
    const bytes = bytesOfLength(RECORDING_PIECE_BYTES + 1);
    const outcome = await inPieces(table).call(
      'recordings.append',
      appContext({ id: 4 }),
      { id, data: bytes.buffer },
    );
    assert.deepEqual(outcome, { result: null });
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.name, 'recordings.append');
      assert.equal((call.params as { id: string }).id, id);
      assert.equal(typeof (call.params as { data: unknown }).data, 'string');
    }
    assert.deepEqual(
      Buffer.concat(
        calls.map((call) =>
          Buffer.from((call.params as { data: string }).data, 'base64'),
        ),
      ),
      Buffer.from(bytes),
    );
  });

  test('the first piece that fails ends it, and nothing after it is sent', async () => {
    let n = 0;
    const { calls, table } = recording(() =>
      ++n === 2
        ? { error: { code: -32000, message: 'The disk is full.' } }
        : { result: null },
    );
    const outcome = await inPieces(table).call(
      'recordings.append',
      appContext({ id: 4 }),
      {
        id: '0b5c4ad3-8a59-4d84-9e5c-0f1d2b6a7c11',
        data: bytesOfLength(RECORDING_PIECE_BYTES * 3).buffer,
      },
    );
    assert.ok('error' in outcome);
    assert.equal(outcome.error.message, 'The disk is full.');
    assert.equal(calls.length, 2);
  });

  test('what isn’t bytes goes as it was sent, for the core to refuse', async () => {
    const { calls, table } = recording();
    const params = { id: 'x', data: { not: 'bytes' } };
    await inPieces(table).call(
      'recordings.append',
      appContext({ id: 4 }),
      params,
    );
    await inPieces(table).call('recordings.append', appContext({ id: 4 }), 7);
    assert.deepEqual(calls, [
      { name: 'recordings.append', params },
      { name: 'recordings.append', params: 7 },
    ]);
  });
});

describe('a meeting’s pieces', () => {
  test('cut as a recording’s, each part placed where the last ended', async () => {
    const { calls, table } = recording();
    const id = '0b5c4ad3-8a59-4d84-9e5c-0f1d2b6a7c11';
    const bytes = bytesOfLength(RECORDING_PIECE_BYTES * 2 + 6);
    const outcome = await inPieces(table).call(
      'meetings.append',
      appContext({ id: 4 }),
      { id, source: 'system', at: 48_000, data: bytes },
    );
    assert.deepEqual(outcome, { result: null });
    type Sent = { id: string; source: string; at: number; data: string };
    const sent = calls.map((call) => call.params as Sent);
    assert.deepEqual(
      sent.map(({ at }) => at),
      [
        48_000,
        48_000 + RECORDING_PIECE_BYTES / 2,
        48_000 + RECORDING_PIECE_BYTES,
      ],
    );
    for (const each of sent) {
      assert.equal(each.id, id);
      assert.equal(each.source, 'system');
    }
    assert.deepEqual(
      Buffer.concat(sent.map(({ data }) => Buffer.from(data, 'base64'))),
      Buffer.from(bytes),
    );
  });

  test('without bytes or a place, it goes as it was sent, for the core to refuse', async () => {
    const { calls, table } = recording();
    const params = {
      id: 'x',
      source: 'system',
      at: '0',
      data: new Uint8Array(2),
    };
    await inPieces(table).call(
      'meetings.append',
      appContext({ id: 4 }),
      params,
    );
    assert.deepEqual(calls, [{ name: 'meetings.append', params }]);
  });
});

describe('a GIF’s pieces', () => {
  /** A core that sends `file` in pieces of `most` bytes, as it does. */
  const gifCore = (
    file: Uint8Array,
    most: number,
    change?: (start: number) => Uint8Array,
  ) =>
    recording((call, ctx) => {
      const { start } = call.params as { start?: number };
      if (start === undefined)
        return { error: { code: -32000, message: 'whole' } };
      const now = change?.(start) ?? file;
      const piece = now.subarray(start, start + most);
      ctx.binary?.(piece);
      return {
        result: {
          binary: true,
          size: now.byteLength,
          start,
          length: piece.byteLength,
        },
      };
    });

  test('asked for whole, it comes in pieces and is handed on whole', async () => {
    const file = bytesOfLength(2500);
    const { calls, table } = gifCore(file, 1000);
    const bytes = await callForPage<Uint8Array>(
      inPieces(table),
      { id: 4 },
      'jobs.gifBytes',
      { id: 'job' },
    );
    assert.deepEqual(Buffer.from(bytes), Buffer.from(file));
    assert.deepEqual(
      calls.map((call) => call.params),
      [
        { id: 'job', start: 0 },
        { id: 'job', start: 1000 },
        { id: 'job', start: 2000 },
      ],
    );
  });

  test('an empty GIF is one call', async () => {
    const { calls, table } = gifCore(new Uint8Array(0), 1000);
    const bytes = await callForPage<Uint8Array>(
      inPieces(table),
      { id: 4 },
      'jobs.gifBytes',
      { id: 'job' },
    );
    assert.equal(bytes.byteLength, 0);
    assert.equal(calls.length, 1);
  });

  test('a GIF that changes while it is read is refused, not mixed', async () => {
    const first = bytesOfLength(2500);
    const second = bytesOfLength(3000);
    const { table } = gifCore(first, 1000, (start) =>
      start === 0 ? first : second,
    );
    const outcome = await inPieces(table).call(
      'jobs.gifBytes',
      appContext({ id: 4 }),
      {
        id: 'job',
      },
    );
    assert.ok('error' in outcome);
  });

  test('a piece that makes no headway is refused rather than asked for forever', async () => {
    const { calls, table } = recording((call, ctx) => {
      ctx.binary?.(new Uint8Array(0));
      const { start } = call.params as { start: number };
      return { result: { binary: true, size: 10, start, length: 0 } };
    });
    const outcome = await inPieces(table).call(
      'jobs.gifBytes',
      appContext({ id: 4 }),
      {
        id: 'job',
      },
    );
    assert.ok('error' in outcome);
    assert.equal(calls.length, 1);
  });

  test('the core’s error is the page’s', async () => {
    const { table } = recording(() => ({
      error: { code: -32000, message: 'This isn’t a GIF.' },
    }));
    const outcome = await inPieces(table).call(
      'jobs.gifBytes',
      appContext({ id: 4 }),
      {
        id: 'job',
      },
    );
    assert.ok('error' in outcome);
    assert.equal(outcome.error.message, 'This isn’t a GIF.');
  });

  test('a piece is checked against what was asked and what came', () => {
    const bytes = new Uint8Array(10);
    const piece = { binary: true, size: 100, start: 20, length: 10 };
    assert.deepEqual(checkGifPiece(piece, 20, bytes), {
      size: 100,
      start: 20,
      length: 10,
    });
    assert.equal(checkGifPiece(piece, 0, bytes), null);
    assert.equal(checkGifPiece(piece, 20, undefined), null);
    assert.equal(checkGifPiece(piece, 20, new Uint8Array(9)), null);
    assert.equal(checkGifPiece({ ...piece, binary: false }, 20, bytes), null);
    assert.equal(checkGifPiece({ ...piece, size: 25 }, 20, bytes), null);
    assert.equal(checkGifPiece({ ...piece, size: -1 }, 20, bytes), null);
    assert.equal(
      checkGifPiece({ ...piece, size: MAX_GIF_BYTES + 1 }, 20, bytes),
      null,
    );
    assert.equal(checkGifPiece({ ...piece, size: '100' }, 20, bytes), null);
    assert.equal(checkGifPiece(null, 20, bytes), null);
  });

  test('a piece asked for by where it starts, and every other method, go as they are', async () => {
    const { calls, table } = recording();
    const pieced = inPieces(table);
    await pieced.call('jobs.gifBytes', appContext({ id: 4 }), {
      id: 'job',
      start: 5,
    });
    await pieced.call('dl.list', appContext({ id: 4 }), undefined);
    assert.deepEqual(calls, [
      { name: 'jobs.gifBytes', params: { id: 'job', start: 5 } },
      { name: 'dl.list', params: undefined },
    ]);
    assert.equal(pieced.has('dl.list'), true);
    assert.equal(pieced.has('nothing'), false);
  });
});

describe('a preview’s bytes', () => {
  /** What the page is answered when the core says `result`, with `beside`
   *  sent as binary, in the envelope's place. */
  const answered = (result: unknown, beside?: Uint8Array) => {
    const { calls, table } = recording((_call, ctx) => {
      if (beside) ctx.binary?.(beside);
      return { result };
    });
    const params = { id: 'one', toolId: 'video-to-gif' };
    return callForPage<{ bytes: Uint8Array; size: number; note?: string }>(
      inPieces(table),
      { id: 4 },
      'jobs.makePreview',
      params,
    ).finally(() =>
      assert.deepEqual(calls, [{ name: 'jobs.makePreview', params }]),
    );
  };
  const file = bytesOfLength(700);
  const throughJson = (value: unknown) =>
    JSON.parse(JSON.stringify(value)) as unknown;

  test('are bytes again after JSON', async () => {
    const made = await answered(
      throughJson({ bytes: file, size: 700, note: 'A sample.' }),
    );
    assert.ok(made.bytes instanceof Uint8Array);
    assert.deepEqual(made, { bytes: file, size: 700, note: 'A sample.' });
  });

  test('pass as they are where they came as bytes', async () => {
    assert.equal((await answered({ bytes: file, size: 700 })).bytes, file);
    // Beside the answer, as a finished GIF's come.
    const made = await answered({ binary: true, size: 700 }, file);
    assert.deepEqual(made, { bytes: file, size: 700 });
  });

  test('anything else is refused', async () => {
    for (const bytes of [
      undefined,
      null,
      'R0lGODlh',
      71,
      [71, 73],
      {},
      { 0: 71, 2: 70 },
      { 0: 71, 1: 256 },
      { 0: 71, 1: -1 },
      { 0: 71, 1: 7.5 },
      { 0: 71, 1: '73' },
      { 0: 71, length: 1 },
    ]) {
      await assert.rejects(answered({ bytes, size: 2 }), {
        message: PREVIEW_UNREADABLE,
      });
    }
    await assert.rejects(answered(null), { message: PREVIEW_UNREADABLE });
    // None at all, sent as bytes.
    const none = new Uint8Array();
    await assert.rejects(answered({ bytes: none, size: 0 }), {
      message: PREVIEW_UNREADABLE,
    });
    await assert.rejects(answered({ binary: true, size: 0 }, none), {
      message: PREVIEW_UNREADABLE,
    });
  });
});
