// SPDX-License-Identifier: GPL-3.0-or-later
// The pdf:// pictures when the core runs in its own process: each URL read
// back before the core is asked, the call made for the page that asked, on
// its own connection, and only well-formed pictures shown. A refusal tells
// the page nothing but "no picture".
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { CoreClient } from 'offlane-core/client';
import { CoreCallError } from 'offlane-core/client';
import type { CallContext } from 'offlane-core/dist/core.js';
import type { CallOutcome, ErrorCode } from 'offlane-core/shared/core/errors';
import { localOwner, ownerKey } from 'offlane-core/shared/core/owner';
import { appLookBase, lookUrl } from 'offlane-core/shared/pdf/looks';
import { appPageBase, pageUrl } from 'offlane-core/shared/pdf/pageUrl';
import { type PageClient, socketMethods } from '../../../main/ipc/adapter';
import {
  PictureTurns,
  PICTURES_AT_ONCE,
  pictureResponse,
  socketPdfPictures,
} from '../../../main/pdf/protocol';

const id = 'AbCdEfGhIjKlMnOp_123';
const asked = {
  id,
  page: 2,
  width: 640,
  version: 3,
  priority: 'visible',
} as const;
const picture = pageUrl(asked, appPageBase);
const ticket = 'TiCkEt0123456789-_xy';
const before = lookUrl(appLookBase, ticket, 'before');

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]);

type Seen = { name: string; ctx: CallContext; params: unknown };

/** A method table that answers from `answer`, sending its bytes first. */
function fakeTable(
  answer: (name: string) => { outcome: CallOutcome; bytes?: Uint8Array },
) {
  const seen: Seen[] = [];
  return {
    seen,
    call: async (name: string, ctx: CallContext, params: unknown) => {
      seen.push({ name, ctx, params });
      const { outcome, bytes } = answer(name);
      if (bytes) ctx.binary?.(bytes);
      return outcome;
    },
  };
}

const drawn = () =>
  fakeTable((name) =>
    name === 'pdf.picture'
      ? {
          outcome: {
            result: { binary: true, type: 'image/jpeg', width: 640, size: 4 },
          },
          bytes: jpeg,
        }
      : {
          outcome: { result: { binary: true, type: 'image/png', size: 5 } },
          bytes: png,
        },
  );

const get = (url: string, init?: RequestInit) => new Request(url, init);

const bytesOf = async (response: Response) =>
  new Uint8Array(await response.arrayBuffer());

describe('a PDF’s pictures from the core', () => {
  test('a page’s picture is asked for that page, and shown as sent', async () => {
    const table = drawn();
    const request = get(picture);
    const response = await socketPdfPictures(table)(request, localOwner(7));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
    assert.equal(response.headers.get('Content-Length'), '4');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(await bytesOf(response), jpeg);
    const [{ name, ctx, params }] = table.seen;
    assert.equal(name, 'pdf.picture');
    assert.deepEqual(params, asked);
    assert.equal(ctx.owner, localOwner(7));
    assert.deepEqual(ctx.principal, { kind: 'app' });
  });

  test('a comparison’s picture is asked for by its ticket and side', async () => {
    const table = drawn();
    const response = await socketPdfPictures(table)(get(before), localOwner(7));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/png');
    assert.deepEqual(await bytesOf(response), png);
    assert.equal(table.seen[0].name, 'pdf.lookPicture');
    assert.deepEqual(table.seen[0].params, { ticket, side: 'before' });
  });

  test('a request the page gives up on stops the drawing too', async () => {
    const table = drawn();
    const stop = new AbortController();
    await socketPdfPictures(table)(
      get(picture, { signal: stop.signal }),
      localOwner(7),
    );
    const { signal } = table.seen[0].ctx;
    assert.equal(signal.aborted, false);
    stop.abort();
    assert.equal(signal.aborted, true);
  });

  test('no page to draw for, or not one of the app’s own: nothing is asked', async () => {
    const table = drawn();
    const serve = socketPdfPictures(table);
    assert.equal((await serve(get(picture), null)).status, 404);
    assert.equal((await serve(get(picture), ownerKey('c-1', 7))).status, 404);
    assert.equal(
      (await serve(get(picture), ownerKey('local', 'x'))).status,
      404,
    );
    assert.equal(table.seen.length, 0);
  });

  test('anything but GET is refused, unasked', async () => {
    const table = drawn();
    const response = await socketPdfPictures(table)(
      get(picture, { method: 'POST', body: 'x' }),
      localOwner(7),
    );
    assert.equal(response.status, 405);
    assert.equal(table.seen.length, 0);
  });

  test('a URL the shared code wouldn’t have made is refused, unasked', async () => {
    const table = drawn();
    const serve = socketPdfPictures(table);
    const crafted = [
      'pdf://doc/short/2.jpg?w=640&v=3&p=visible',
      `pdf://doc/${id}/2.jpg?w=641&v=3&p=visible`,
      `pdf://doc/${id}/02.jpg?w=640&v=3&p=visible`,
      `pdf://doc/${id}/2.jpg?w=640&v=3&p=visible&x=1`,
      `pdf://doc/${id}/2.jpg?w=640&v=3&p=visible&w=640`,
      `pdf://doc/${id}/2.png?w=640&v=3&p=visible`,
      `pdf://doc/${id}/../2.jpg?w=640&v=3&p=visible`,
      `pdf://other/${id}/2.jpg?w=640&v=3&p=visible`,
      `pdf://look/${ticket}/middle.png`,
      `pdf://look/${ticket}/before.png/x`,
      `pdf://look/bad/before.png`,
      `${picture}${'x'.repeat(400)}`,
    ];
    for (const url of crafted) {
      assert.equal((await serve(get(url), localOwner(7))).status, 404, url);
    }
    assert.equal(table.seen.length, 0);
  });

  test('the core’s refusal is "no picture"; its trouble may be asked again', async () => {
    const answers: [ErrorCode, number][] = [
      [-32602, 404],
      [-32003, 404],
      [-32601, 404],
      [-32001, 404],
      [-32000, 503],
      [-32004, 503],
    ];
    for (const [code, status] of answers) {
      const table = fakeTable(() => ({
        outcome: { error: { code, message: 'That page isn’t open any more.' } },
      }));
      const response = await socketPdfPictures(table)(
        get(picture),
        localOwner(7),
      );
      assert.equal(response.status, status, String(code));
      assert.equal(response.headers.get('Content-Type'), null);
      assert.equal(await response.text(), '');
    }
  });
});

describe('only a well-formed picture is shown', () => {
  const ok = { binary: true, type: 'image/jpeg', width: 640, size: 4 };

  test('as the core sent it', () => {
    assert.equal(
      pictureResponse('pdf.picture', { result: ok }, jpeg).status,
      200,
    );
  });

  test('no bytes, other bytes, or another kind of answer are not shown', () => {
    const refused: [string, unknown, Uint8Array | undefined][] = [
      ['pdf.picture', ok, undefined],
      ['pdf.picture', { ...ok, size: 5 }, jpeg],
      ['pdf.picture', { ...ok, binary: false }, jpeg],
      ['pdf.picture', { ...ok, type: 'text/html' }, jpeg],
      ['pdf.picture', { ...ok, type: 'image/svg+xml' }, jpeg],
      ['pdf.picture', { ...ok, type: undefined }, jpeg],
      ['pdf.lookPicture', { ...ok, type: 'image/jpeg' }, jpeg],
      ['pdf.other', ok, jpeg],
      ['pdf.picture', null, jpeg],
      ['pdf.picture', 'x', jpeg],
    ];
    for (const [method, result, bytes] of refused) {
      const response = pictureResponse(method, { result }, bytes);
      assert.equal(response.status, 503, JSON.stringify(result));
      assert.equal(response.headers.get('Content-Type'), null);
    }
  });
});

describe('over the page’s own connection', () => {
  /** A page's connection that draws every picture it is asked for. */
  class Drawing implements PageClient {
    state: CoreClient['state'] = 'connected';
    readonly calls: { method: string; options: unknown }[] = [];
    call = (async (method: string, _params?: unknown, options?: unknown) => {
      this.calls.push({ method, options });
      if (this.state === 'gone') throw new CoreCallError('closed');
      return {
        result: { binary: true, type: 'image/jpeg', width: 640, size: 4 },
        bytes: jpeg,
      };
    }) as PageClient['call'];
    close() {
      this.state = 'gone';
    }
  }

  const api = {
    methods: new Set(['pdf.picture', 'pdf.lookPicture']),
    binary: new Set(['pdf.picture', 'pdf.lookPicture']),
  };

  test('each page’s pictures come on its own connection, as bytes', async () => {
    const opened: Drawing[] = [];
    const pages = socketMethods({
      api,
      open: async () => {
        const client = new Drawing();
        opened.push(client);
        return client;
      },
    });
    const serve = socketPdfPictures(pages);
    const first = await serve(get(picture), localOwner(3));
    assert.equal(first.status, 200);
    assert.deepEqual(await bytesOf(first), jpeg);
    await serve(get(picture), localOwner(3));
    await serve(get(picture), localOwner(5));
    assert.equal(opened.length, 2);
    assert.equal(opened[0].calls.length, 2);
    assert.equal(opened[1].calls.length, 1);
    assert.equal(
      (opened[0].calls[0].options as { binary?: boolean }).binary,
      true,
    );
  });

  test('a page that goes has the connection its pictures came on closed', async () => {
    const opened: Drawing[] = [];
    const pages = socketMethods({
      api,
      open: async () => {
        const client = new Drawing();
        opened.push(client);
        return client;
      },
    });
    const serve = socketPdfPictures(pages);
    await serve(get(picture), localOwner(3));
    pages.forgetOwner(localOwner(3));
    await new Promise((done) => setImmediate(done));
    assert.equal(opened[0].state, 'gone');
    assert.equal(pages.size, 0);
  });

  test('with the app going, no picture is drawn and no connection opens', async () => {
    let opens = 0;
    const pages = socketMethods({
      api,
      open: async () => {
        opens += 1;
        return new Drawing();
      },
    });
    pages.closeAll();
    const response = await socketPdfPictures(pages)(
      get(picture),
      localOwner(3),
    );
    assert.equal(response.status, 503);
    assert.equal(opens, 0);
  });
});

describe('a page’s turns at the core', () => {
  const live = () => new AbortController().signal;

  test('at most the limit at once; the rest wait, on screen first', async () => {
    const turns = new PictureTurns(2);
    const order: string[] = [];
    const first = await turns.take(2, live());
    const second = await turns.take(2, live());
    const waits = [
      turns.take(2, live()).then((done) => (order.push('rest'), done)),
      turns.take(1, live()).then((done) => (order.push('near'), done)),
      turns.take(0, live()).then((done) => (order.push('visible a'), done)),
      turns.take(0, live()).then((done) => (order.push('visible b'), done)),
    ];
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(order, []);
    first!();
    first!();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(order, ['visible a']);
    second!();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(order, ['visible a', 'visible b']);
    for (const done of await Promise.all(waits.slice(2))) done!();
    const rest = await Promise.all(waits.slice(0, 2));
    assert.deepEqual(order, ['visible a', 'visible b', 'near', 'rest']);
    for (const done of rest) done!();
    assert.equal(turns.idle, true);
  });

  test('one given up while it waits takes no turn', async () => {
    const turns = new PictureTurns(1);
    const held = await turns.take(0, live());
    const stop = new AbortController();
    const gaveUp = turns.take(0, stop.signal);
    const next = turns.take(2, live());
    stop.abort();
    assert.equal(await gaveUp, null);
    held!();
    const done = await next;
    assert.ok(done);
    done();
    assert.equal(turns.idle, true);
    assert.equal(await turns.take(0, stop.signal), null);
  });

  test('too many waiting are refused', async () => {
    const turns = new PictureTurns(1, 2);
    const held = await turns.take(0, live());
    const a = turns.take(0, live());
    const b = turns.take(0, live());
    assert.equal(await turns.take(0, live()), null);
    held!();
    (await a)!();
    (await b)!();
    assert.equal(turns.idle, true);
  });

  test('a long board never has more pictures asked for at once than the limit', async () => {
    let running = 0;
    let most = 0;
    const gates: (() => void)[] = [];
    const table = {
      call: async (_name: string, ctx: CallContext) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise<void>((done) => gates.push(done));
        running -= 1;
        ctx.binary?.(jpeg);
        return {
          result: { binary: true, type: 'image/jpeg', width: 640, size: 4 },
        };
      },
    };
    const serve = socketPdfPictures(table);
    const asks = Array.from({ length: 100 }, (_, page) =>
      serve(get(pageUrl({ ...asked, page }, appPageBase)), localOwner(7)),
    );
    while (gates.length < PICTURES_AT_ONCE) {
      await new Promise((done) => setImmediate(done));
    }
    await new Promise((done) => setImmediate(done));
    assert.equal(running, PICTURES_AT_ONCE);
    let answered = 0;
    const counted = asks.map((ask) => ask.then((r) => ((answered += 1), r)));
    while (answered < asks.length) {
      gates.shift()?.();
      await new Promise((done) => setImmediate(done));
    }
    for (const response of await Promise.all(counted)) {
      assert.equal(response.status, 200);
    }
    assert.equal(most, PICTURES_AT_ONCE);
  });
});
