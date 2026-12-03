import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { describe, test } from 'node:test';

import type { CallContext, Method } from 'offlane-core/dist/core.js';
import type { JobError } from 'offlane-core/shared/types';
import { builtCore } from '../builtCore';
import {
  callForPage,
  type ChannelTable,
  ipcAdapter,
  screenHandlers,
} from '../../../main/ipc/adapter';

const origin = 'app://offlane/';

// The core's own table of methods, as the app is given it.
const { Registry } = builtCore();

/** A method, typed as the core's registry takes it. */
const defineMethod = <P, R>(method: Method<P, R>) => method;

/** A failed lookup, as the core throws one: an error carrying its job's
 *  error, and the buttons that come with it. */
const probeError = (jobError: JobError) =>
  Object.assign(new Error(jobError.message), {
    jobError,
    category: jobError.category,
    action: jobError.action,
  });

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

/** The test's own channels, each the main window's, with its method. */
const channels: ChannelTable = Object.fromEntries(
  ['echo', 'probe', 'leak', 'nope', 'bytes', 'halfway'].map((name) => [
    `test:${name}`,
    { page: 'main', method: `test.${name}` },
  ]),
);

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
        throw probeError({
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
    channels,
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

test('a channel answers only with the method the table gives it', () => {
  const { handle, registry } = setup();
  registry.add(
    defineMethod({
      name: 'test.other',
      scope: 'downloads',
      params: () => null,
      run: () => 'other',
    }),
  );
  assert.throws(
    () => handle('test:echo', 'test.other'),
    /doesn’t answer with test.other/,
  );
  assert.throws(() => handle('test:unlisted', 'test.echo'), /No page sends/);
});

test('the real table refuses a channel no page sends', () => {
  const { ipcMain } = fakeIpc();
  const handle = ipcAdapter({
    ipcMain: ipcMain as never,
    registry: new Registry(),
    appOrigin: origin,
  });
  assert.throws(() => handle('test:echo', 'test.echo'), /No page sends/);
  // A real channel with another channel's method.
  assert.throws(() => handle('dl:pause', 'dl.cancel'), /doesn’t answer/);
});

test('an answer is shaped as the page has always had it', async () => {
  const { handle, invoke } = setup();
  handle(
    'test:echo',
    'test.echo',
    (list) => list,
    (result) => (result as { id: string }[]).map(({ id }) => id),
  );
  assert.deepEqual(
    await invoke('test:echo', { url: origin }, [{ id: 'a' }, { id: 'b' }]),
    { ok: true, value: ['a', 'b'] },
  );
});

test('a URL that only starts like the page’s is another page', async () => {
  const page = 'app://bundle/main_window';
  const ipc = fakeIpc();
  const { registry, seen } = setup();
  ipcAdapter({
    ipcMain: ipc.ipcMain as never,
    registry,
    appOrigin: page,
    channels,
  })('test:echo', 'test.echo', (a) => a);
  assert.deepEqual(await ipc.invoke('test:echo', { url: `${page}2/x` }, 'x'), {
    ok: false,
    error: { message: 'Forbidden' },
  });
  assert.equal(seen.length, 0);
  assert.deepEqual(await ipc.invoke('test:echo', { url: `${page}/x` }, 'x'), {
    ok: true,
    value: 'x',
  });
});

describe('the app’s own work for a page', () => {
  function screen() {
    const ipc = fakeIpc();
    const { handleFrom, handle } = screenHandlers({
      ipcMain: ipc.ipcMain as never,
      appOrigin: origin,
      channels,
    });
    return { ...ipc, handleFrom, handle };
  }

  test('is answered in the envelope, told which page asked', async () => {
    const s = screen();
    s.handleFrom('test:echo', (page, word: unknown) => `${page.id}:${word}`);
    assert.deepEqual(
      await s.invoke('test:echo', { url: origin, id: 5 }, 'hi'),
      {
        ok: true,
        value: '5:hi',
      },
    );
  });

  test('refuses another page, and runs nothing for it', async () => {
    const s = screen();
    let ran = 0;
    s.handle('test:echo', () => ++ran);
    for (const url of [undefined, 'https://example.com/', 'app://offlane.x/']) {
      assert.deepEqual(await s.invoke('test:echo', { url }), {
        ok: false,
        error: { message: 'Forbidden' },
      });
    }
    assert.equal(ran, 0);
  });

  test('fails as a method fails: buttons kept, paths cut', async () => {
    const s = screen();
    s.handle('test:probe', () => {
      throw probeError({
        category: 'geo_blocked',
        message: 'Not here.',
        raw: 'ERROR: geo',
        action: 'set_proxy',
        retryable: false,
      });
    });
    s.handle('test:leak', () => {
      throw new Error(`No file at ${homedir()}/Movies/clip.mp4`);
    });
    assert.deepEqual(await s.invoke('test:probe', { url: origin }), {
      ok: false,
      error: {
        message: 'Not here.',
        category: 'geo_blocked',
        action: 'set_proxy',
      },
    });
    assert.deepEqual(await s.invoke('test:leak', { url: origin }), {
      ok: false,
      error: { message: 'No file at clip.mp4' },
    });
  });

  test('can’t be registered for a channel no page sends', () => {
    const s = screen();
    assert.throws(() => s.handle('test:unlisted', () => null), /No page sends/);
  });
});
