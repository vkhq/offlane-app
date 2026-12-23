// SPDX-License-Identifier: GPL-3.0-or-later
// Bytes carried in pieces the core's socket takes: a recording's piece as
// base64 text of at most 512 KB a call, in order, and a GIF asked for whole
// or a preview put together from the pieces the core sends, refusing any
// piece that doesn't fit the ones before it.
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
  checkPiece,
  inPieces,
  MAX_GIF_BYTES,
  MAX_PREVIEW_BYTES,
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
    const checkGifPiece = (
      result: unknown,
      asked: number,
      came: Uint8Array | undefined,
    ) => checkPiece(result, asked, came, MAX_GIF_BYTES);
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

describe('a preview from a core that puts it in its answer', () => {
  /** What the page is answered when an older core says `result`. */
  const answered = (result: unknown) => {
    const { calls, table } = recording(() => ({ result }));
    const params = { id: 'one', toolId: 'video-to-gif' };
    return callForPage<{ bytes: Uint8Array; size: number; note?: string }>(
      inPieces(table),
      { id: 4 },
      'jobs.makePreview',
      params,
    ).finally(() => {
      assert.deepEqual(calls[0], {
        name: 'jobs.makePreview',
        params: { ...params, pieces: true },
      });
      // Its bytes came: none are asked for again.
      assert.ok(calls.every(({ name }) => name !== 'jobs.previewBytes'));
    });
  };
  const file = bytesOfLength(700);
  const throughJson = (value: unknown) =>
    JSON.parse(JSON.stringify(value)) as unknown;

  test('is bytes again after JSON', async () => {
    const made = await answered(
      throughJson({ bytes: file, size: 700, note: 'A sample.' }),
    );
    assert.ok(made.bytes instanceof Uint8Array);
    assert.deepEqual(made, { bytes: file, size: 700, note: 'A sample.' });
  });

  test('passes as it is where it came as bytes', async () => {
    assert.equal((await answered({ bytes: file, size: 700 })).bytes, file);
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
      // With no size either, there is nothing to fetch.
      await assert.rejects(answered({ bytes }), {
        message: PREVIEW_UNREADABLE,
      });
    }
    await assert.rejects(answered(null), { message: PREVIEW_UNREADABLE });
    const none = new Uint8Array();
    await assert.rejects(answered({ bytes: none, size: 0 }), {
      message: PREVIEW_UNREADABLE,
    });
  });
});

describe('a preview’s pieces', () => {
  const MB = 1024 * 1024;
  type Asked = { id: string; start?: number };

  /** A core that keeps each preview made, as it does, and sends it in
   *  pieces of 1 MB. `before` runs as each piece is asked for. */
  const previewCore = (
    files: Uint8Array[],
    before: (asked: Asked) => void = () => {},
  ) => {
    const kept = new Map<string, Uint8Array>();
    const gone = {
      error: { code: -32000 as const, message: 'This preview is gone.' },
    };
    const { calls, table } = recording((call, ctx) => {
      const asked = call.params as Asked;
      if (call.name === 'jobs.makePreview') {
        const file = files.shift()!;
        kept.set(asked.id, file);
        return { result: { size: file.byteLength, note: 'A sample.' } };
      }
      if (call.name === 'jobs.cancelPreview') {
        kept.delete(asked.id);
        return { result: null };
      }
      before(asked);
      const file = kept.get(asked.id);
      if (!file) return gone;
      const start = asked.start ?? 0;
      const piece = file.subarray(start, start + MB);
      ctx.binary?.(piece);
      const { byteLength: length } = piece;
      if (start + length === file.byteLength) kept.delete(asked.id);
      return { result: { binary: true, size: file.byteLength, start, length } };
    });
    /** Where each piece asked for of `id` started. */
    const starts = (id: string) =>
      calls
        .filter(({ name }) => name === 'jobs.previewBytes')
        .map(({ params }) => params as Asked)
        .filter((asked) => asked.id === id)
        .map(({ start }) => start);
    const cancels = () =>
      calls.filter(({ name }) => name === 'jobs.cancelPreview').length;
    return { calls, kept, starts, cancels, table: inPieces(table) };
  };

  const make = (table: MethodTable, id: string, page = 4) =>
    callForPage<{ bytes: Uint8Array; size: number; note?: string }>(
      table,
      { id: page },
      'jobs.makePreview',
      { id, toolId: 'video-to-gif' },
    );

  test('one of several MB comes whole, a piece at a time, in order', async () => {
    const file = bytesOfLength(5 * MB + 321);
    const { calls, kept, starts, cancels, table } = previewCore([file]);
    const made = await make(table, 'one');
    assert.ok(made.bytes instanceof Uint8Array);
    // Not compared as one, as a failure would print it all.
    assert.ok(Buffer.from(made.bytes).equals(file));
    assert.equal(made.size, file.byteLength);
    assert.equal(made.note, 'A sample.');
    assert.deepEqual(calls[0]!.params, {
      id: 'one',
      toolId: 'video-to-gif',
      pieces: true,
    });
    assert.deepEqual(
      starts('one'),
      [0, 1, 2, 3, 4, 5].map((at) => at * MB),
    );
    assert.equal(kept.size, 0);
    assert.equal(cancels(), 0);
  });

  test('cancelled half way, no further piece is asked for', async () => {
    const core = previewCore([bytesOfLength(5 * MB)], ({ start }) => {
      if (start !== 2 * MB) return;
      void core.table.call('jobs.cancelPreview', appContext({ id: 4 }), {
        id: 'one',
      });
    });
    await assert.rejects(make(core.table, 'one'), { message: 'Cancelled' });
    assert.deepEqual(core.starts('one'), [0, MB, 2 * MB]);
    assert.equal(core.kept.size, 0);
    // The one cancel is the page's own.
    assert.equal(core.cancels(), 1);
  });

  test('cancelled as its last piece comes, it is still not given', async () => {
    const core = previewCore([bytesOfLength(2 * MB)], ({ start }) => {
      if (start !== MB) return;
      // Told after the piece is read, so the core has nothing left to stop.
      queueMicrotask(
        () =>
          void core.table.call('jobs.cancelPreview', appContext({ id: 4 }), {
            id: 'one',
          }),
      );
    });
    await assert.rejects(make(core.table, 'one'), { message: 'Cancelled' });
  });

  test('another page’s cancel, or another preview’s, stops nothing', async () => {
    const file = bytesOfLength(3 * MB);
    const core = previewCore([file], ({ start }) => {
      if (start !== MB) return;
      // The core has each page's previews apart; this fake has not.
      const kept = core.kept.get('one')!;
      void core.table.call('jobs.cancelPreview', appContext({ id: 9 }), {
        id: 'one',
      });
      core.kept.set('one', kept);
      void core.table.call('jobs.cancelPreview', appContext({ id: 4 }), {
        id: 'two',
      });
    });
    const made = await make(core.table, 'one');
    assert.ok(Buffer.from(made.bytes).equals(file));
  });

  test('replaced half way under its own id, only the new one is given', async () => {
    const second = bytesOfLength(4 * MB + 5).reverse();
    let next: ReturnType<typeof make> | undefined;
    const core = previewCore([bytesOfLength(5 * MB), second], ({ start }) => {
      if (start === MB) next ??= make(core.table, 'one');
    });
    await assert.rejects(make(core.table, 'one'), { message: 'Cancelled' });
    const made = await next!;
    assert.ok(Buffer.from(made.bytes).equals(second));
    // The old one never cancelled the id, which was the new one's by then.
    assert.equal(core.cancels(), 0);
    assert.equal(core.kept.size, 0);
  });

  test('stopped by its caller’s signal, the core is told to let it go', async () => {
    const stop = new AbortController();
    const core = previewCore([bytesOfLength(5 * MB)], ({ start }) => {
      if (start === MB) stop.abort();
    });
    await assert.rejects(
      callForPage(
        core.table,
        { id: 4 },
        'jobs.makePreview',
        { id: 'one' },
        stop.signal,
      ),
      { message: 'Cancelled' },
    );
    assert.deepEqual(core.starts('one'), [0, MB]);
    assert.equal(core.cancels(), 1);
    assert.equal(core.kept.size, 0);
  });

  test('an empty one is still asked for, so its file goes, and refused', async () => {
    const core = previewCore([new Uint8Array()]);
    await assert.rejects(make(core.table, 'one'), {
      message: PREVIEW_UNREADABLE,
    });
    assert.deepEqual(core.starts('one'), [0]);
    assert.equal(core.kept.size, 0);
  });

  test('a piece that isn’t of the file made is refused, and the file let go', async () => {
    for (const size of [99, MAX_PREVIEW_BYTES + 1, -1, 1.5]) {
      const { calls, table } = recording((call, ctx) => {
        if (call.name === 'jobs.makePreview') return { result: { size } };
        if (call.name === 'jobs.cancelPreview') return { result: null };
        ctx.binary?.(new Uint8Array(10));
        return {
          result: {
            binary: true,
            size: size === 99 ? 100 : size,
            start: 0,
            length: 10,
          },
        };
      });
      await assert.rejects(make(inPieces(table), 'one'), {
        message: PREVIEW_UNREADABLE,
      });
      assert.deepEqual(
        calls.map(({ name }) => name),
        ['jobs.makePreview', 'jobs.previewBytes', 'jobs.cancelPreview'],
      );
    }
  });

  test('the core’s error, in making it or in a piece, is the page’s', async () => {
    const core = previewCore([bytesOfLength(3 * MB)], ({ start }) => {
      if (start === MB) core.kept.clear();
    });
    await assert.rejects(make(core.table, 'one'), {
      message: 'This preview is gone.',
    });
    const { calls, table } = recording(() => ({
      error: { code: -32000, message: 'This preview is too large to show.' },
    }));
    await assert.rejects(make(inPieces(table), 'one'), {
      message: 'This preview is too large to show.',
    });
    assert.equal(calls.length, 1);
  });
});
