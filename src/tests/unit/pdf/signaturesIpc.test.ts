// SPDX-License-Identifier: GPL-3.0-or-later
// Keeping a new signature, from what the page sends to the call the core
// gets: the core is sent JSON, so the picture's bytes go as base64 text, and
// only once they are known to be a picture of a size a signature can be.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { CallOutcome } from 'offlane-core/shared/core/errors';
import { FRAME_LIMITS, FrameKind } from 'offlane-core/shared/core/wire';
import {
  MAX_SENT_BYTES,
  SIGNATURES_IPC,
} from 'offlane-core/shared/pdf/signatures';
import {
  ipcAdapter,
  type MethodTable,
  screenHandlers,
} from '../../../main/ipc/adapter';
import { registerSignaturesIpc } from '../../../main/pdf/signaturesIpc';
import { MOST_PICTURE_BYTES } from '../../../shared/pdf/signatureSize';

const appOrigin = 'app://bundle/main_window';

/** One chunk of a PNG; its checksum isn't read here. */
function chunk(type: string, data: number[]) {
  const { length } = data;
  const size = [length >> 24, length >> 16, length >> 8, length].map(
    (byte) => byte & 255,
  );
  return [...size, ...Buffer.from(type), ...data, 0, 0, 0, 0];
}
const pngOf = (data: number[]) =>
  Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    // 300 by 120 pixels.
    ...chunk('IHDR', [0, 0, 1, 44, 0, 0, 0, 120, 8, 6, 0, 0, 0]),
    ...chunk('IDAT', data),
    ...chunk('IEND', []),
  ]);
// Bytes that differ between base64 and its URL-safe kind.
const png = pngOf([0xfb, 0xff, 0xfe, 0x3e, 0x3f]);

/** The channels over a table that notes each call as the wire carries it. */
function wired(outcome: CallOutcome = { result: { id: 'made' } }) {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const calls: { name: string; params: unknown }[] = [];
  const registry: MethodTable = {
    has: () => true,
    call: async (name, _ctx, params) => {
      calls.push({ name, params: JSON.parse(JSON.stringify(params ?? null)) });
      return outcome;
    },
  };
  const ipcMain = {
    handle: (channel: string, handler: never) =>
      void handlers.set(channel, handler),
  } as never;
  registerSignaturesIpc({
    ipcHandle: ipcAdapter({ ipcMain, registry, appOrigin }),
    handleFrom: screenHandlers({ ipcMain, appOrigin }).handleFrom,
    registry,
  });
  const add = (sent: unknown, url = `${appOrigin}/sign-pdf`) =>
    handlers.get(SIGNATURES_IPC.add)!(
      { sender: { id: 3 }, senderFrame: { url } },
      sent,
    );
  return { add, calls };
}

const typed = { label: 'Mine', kind: 'typed', png, keep: true };

describe('keeping a signature', () => {
  for (const kind of ['typed', 'drawn', 'picture']) {
    for (const keep of [true, false]) {
      test(`${kind}, ${keep ? 'kept' : 'not kept'}, reaches the core whole`, async () => {
        const { add, calls } = wired();
        assert.deepEqual(await add({ ...typed, kind, keep }), {
          ok: true,
          value: { id: 'made' },
        });
        assert.deepEqual(calls, [
          {
            name: 'signatures.add',
            params: {
              signature: {
                label: 'Mine',
                kind,
                png: Buffer.from(png).toString('base64'),
                keep,
              },
            },
          },
        ]);
        const sent = calls[0]!.params as { signature: { png: string } };
        assert.match(sent.signature.png, /^[A-Za-z0-9+/]+={0,2}$/);
        assert.deepEqual(
          new Uint8Array(Buffer.from(sent.signature.png, 'base64')),
          png,
        );
      });
    }
  }

  test('a view into a larger piece of memory sends only its own bytes', async () => {
    const { add, calls } = wired();
    const large = new Uint8Array(png.length + 20).fill(7);
    large.set(png, 10);
    await add({ ...typed, png: large.subarray(10, 10 + png.length) });
    const sent = calls[0]!.params as { signature: { png: string } };
    assert.equal(sent.signature.png, Buffer.from(png).toString('base64'));
  });

  test('anything but a picture’s bytes is refused, and never sent on', async () => {
    const { add, calls } = wired();
    const refused = [
      undefined,
      null,
      'text',
      { ...typed, png: undefined },
      { ...typed, png: Buffer.from(png).toString('base64') },
      { ...typed, png: [...png] },
      { ...typed, png: { ...png } },
      { ...typed, png: png.buffer },
      { ...typed, png: new Uint8Array() },
      { ...typed, png: Uint8Array.from(Buffer.from('<svg></svg>'.repeat(9))) },
      { ...typed, png: png.subarray(0, 40) },
      { ...typed, kind: 'other' },
      { ...typed, keep: 'yes' },
      { ...typed, label: 7 },
    ];
    for (const sent of refused) {
      const answer = (await add(sent)) as { ok: boolean };
      assert.equal(answer.ok, false);
    }
    assert.deepEqual(calls, []);
  });

  test('one too large is refused in words for the person', async () => {
    const { add, calls } = wired();
    const large = new Uint8Array(MAX_SENT_BYTES + 1);
    large.set(png);
    assert.deepEqual(await add({ ...typed, png: large }), {
      ok: false,
      error: { message: 'This picture is too large to keep.' },
    });
    assert.deepEqual(calls, []);
  });

  test('one the core has no room for is refused, and the largest it takes sent', async () => {
    const { add, calls } = wired();
    const around = pngOf([]).length;
    const sized = (bytes: number) =>
      pngOf(Array.from({ length: bytes - around }, () => 7));
    assert.equal(MOST_PICTURE_BYTES, Math.min(778_240, MAX_SENT_BYTES));
    const most = sized(MOST_PICTURE_BYTES);
    assert.equal(most.length, MOST_PICTURE_BYTES);
    const label = '😀'.repeat(60);
    assert.deepEqual(await add({ ...typed, label, png: most }), {
      ok: true,
      value: { id: 'made' },
    });
    // It fits in one message, with a kilobyte for what names the call.
    const size = Buffer.byteLength(JSON.stringify(calls[0])) + 1024;
    assert.ok(size <= FRAME_LIMITS[FrameKind.json]);
    assert.deepEqual(await add({ ...typed, png: sized(most.length + 1) }), {
      ok: false,
      error: { message: 'This picture is too large to keep.' },
    });
    assert.equal(calls.length, 1);
  });

  test('the core’s own refusal reaches the page in its words', async () => {
    const message = 'This signature is too large once it is made again.';
    const { add } = wired({ error: { code: -32000, message } });
    assert.deepEqual(await add(typed), { ok: false, error: { message } });
  });

  test('another page’s is refused', async () => {
    const { add, calls } = wired();
    assert.deepEqual(await add(typed, 'https://example.com/'), {
      ok: false,
      error: { message: 'Forbidden' },
    });
    assert.deepEqual(calls, []);
  });
});
