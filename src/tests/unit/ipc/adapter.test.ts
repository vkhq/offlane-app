import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CallContext } from '../../../main/api/method';
import { defineMethod } from '../../../main/api/method';
import { Registry } from '../../../main/api/registry';
import { ProbeError } from '../../../main/engine/probe';
import { callForPage, ipcAdapter } from '../../../main/ipc/adapter';

const origin = 'app://offlane/';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

/** An ipcMain that keeps each handler, and an invoke that calls it as a
 *  page at `url` with window number `id` would. */
function fakeIpc() {
  const handlers = new Map<string, Handler>();
  const ipcMain = {
    handle: (channel: string, handler: Handler) => {
      if (handlers.has(channel)) throw new Error(`Twice: ${channel}`);
      handlers.set(channel, handler);
    },
  };
  const invoke = (
    channel: string,
    page: { url?: string; id?: number },
    ...args: unknown[]
  ) => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`No handler: ${channel}`);
    return handler(
      {
        senderFrame: page.url === undefined ? null : { url: page.url },
        sender: { id: page.id ?? 1 },
      },
      ...args,
    );
  };
  return { ipcMain, invoke };
}

function setup() {
  const seen: { ctx: CallContext; params: unknown }[] = [];
  const registry = new Registry({ hidden: ['/Users/someone'] });
  registry.add(
    defineMethod({
      name: 'test.echo',
      scope: 'downloads',
      params: (raw) => raw,
      run: (ctx, params) => {
        seen.push({ ctx, params });
        return params;
      },
    }),
  );
  registry.add(
    defineMethod({
      name: 'test.probe',
      scope: 'downloads',
      params: () => null,
      run: () => {
        throw new ProbeError({
          category: 'geo_blocked',
          message: 'This video isn’t available in your country.',
          raw: 'ERROR: geo',
          action: 'set_proxy',
          retryable: false,
        });
      },
    }),
  );
  registry.add(
    defineMethod({
      name: 'test.leak',
      scope: 'downloads',
      params: () => null,
      run: () => {
        throw new Error('No file at /Users/someone/Movies/clip.mp4');
      },
    }),
  );
  const ipc = fakeIpc();
  const handle = ipcAdapter({
    ipcMain: ipc.ipcMain as never,
    registry,
    appOrigin: origin,
  });
  return { ...ipc, handle, registry, seen };
}

test('a channel answers the app’s page in the envelope', async () => {
  const { handle, invoke, seen } = setup();
  handle('test:echo', 'test.echo', (a, b) => ({ a, b }));
  assert.deepEqual(
    await invoke('test:echo', { url: `${origin}index.html`, id: 4 }, 'x', 2),
    { ok: true, value: { a: 'x', b: 2 } },
  );
  assert.equal(seen.length, 1);
  const [{ ctx }] = seen;
  assert.deepEqual(ctx.principal, { kind: 'app' });
  assert.equal(ctx.owner, 'local:4');
  assert.equal(ctx.scopes.has('downloads'), true);
  assert.equal(ctx.scopes.has('files.granted'), false);
});

test('with no params given, the method gets none of the page’s arguments', async () => {
  const { handle, invoke, seen } = setup();
  handle('test:echo', 'test.echo');
  await invoke('test:echo', { url: origin }, { anything: true });
  assert.equal(seen[0].params, undefined);
});

test('a page that isn’t the app’s is refused and nothing runs', async () => {
  const { handle, invoke, seen } = setup();
  handle('test:echo', 'test.echo', (a) => a);
  for (const url of [
    undefined,
    '',
    'https://example.com/',
    'app://offlane.evil/',
    'file:///Users/someone/page.html',
  ]) {
    assert.deepEqual(await invoke('test:echo', { url }, 'x'), {
      ok: false,
      error: { message: 'Forbidden' },
    });
  }
  assert.equal(seen.length, 0);
});

test('a page whose window number can’t name an owner is refused', async () => {
  const { handle, invoke, seen } = setup();
  handle('test:echo', 'test.echo', (a) => a);
  for (const id of [-1, 1.5, Number.NaN]) {
    assert.deepEqual(await invoke('test:echo', { url: origin, id }, 'x'), {
      ok: false,
      error: { message: 'Forbidden' },
    });
  }
  assert.equal(seen.length, 0);
});

test('a failure keeps the page’s button and loses any path', async () => {
  const { handle, invoke } = setup();
  handle('test:probe', 'test.probe');
  handle('test:leak', 'test.leak');
  assert.deepEqual(await invoke('test:probe', { url: origin }), {
    ok: false,
    error: {
      message: 'This video isn’t available in your country.',
      category: 'geo_blocked',
      action: 'set_proxy',
    },
  });
  assert.deepEqual(await invoke('test:leak', { url: origin }), {
    ok: false,
    error: { message: 'No file at clip.mp4' },
  });
});

test('a channel must name a method that exists', () => {
  const { handle } = setup();
  assert.throws(() => handle('test:nope', 'test.nope'), /names no method/);
});

test('the app’s own code calls a method for a page, and gets its error', async () => {
  const { registry, seen } = setup();
  assert.equal(
    await callForPage<string>(registry, { id: 3 }, 'test.echo', 'hi'),
    'hi',
  );
  assert.equal(seen[0].ctx.owner, 'local:3');
  await assert.rejects(
    callForPage(registry, { id: 3 }, 'test.probe'),
    (error: Error & { category?: string; action?: string }) =>
      error.message === 'This video isn’t available in your country.' &&
      error.category === 'geo_blocked' &&
      error.action === 'set_proxy',
  );
  await assert.rejects(
    callForPage(registry, { id: 3 }, 'test.nope'),
    /No such method/,
  );
});

test('bytes a method sends after its answer reach the page as the answer', async () => {
  const { handle, invoke, registry } = setup();
  const bytes = new Uint8Array([1, 2, 3]);
  registry.add(
    defineMethod({
      name: 'test.bytes',
      scope: 'downloads',
      params: () => null,
      run: (ctx) => {
        if (!ctx.binary) throw new Error('No binary answer');
        ctx.binary(bytes);
        return { binary: true, size: bytes.byteLength };
      },
    }),
  );
  handle('test:bytes', 'test.bytes');
  assert.deepEqual(await invoke('test:bytes', { url: origin }), {
    ok: true,
    value: bytes,
  });
  assert.deepEqual(await callForPage(registry, { id: 2 }, 'test.bytes'), bytes);
});

test('a method that fails after sending bytes still fails', async () => {
  const { handle, invoke, registry } = setup();
  registry.add(
    defineMethod({
      name: 'test.halfway',
      scope: 'downloads',
      params: () => null,
      run: (ctx) => {
        ctx.binary?.(new Uint8Array([9]));
        throw new Error('Stopped');
      },
    }),
  );
  handle('test:halfway', 'test.halfway');
  assert.deepEqual(await invoke('test:halfway', { url: origin }), {
    ok: false,
    error: { message: 'Stopped' },
  });
});
