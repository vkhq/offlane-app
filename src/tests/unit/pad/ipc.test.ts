import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { registerPadIpc } from '../../../main/pad/ipc';
import { PAGE_CHANNELS } from '../../../main/ipc/pages';
import { PAD_IPC } from '../../../shared/pad/window';

type Listener = (event: unknown, ...args: unknown[]) => unknown;

const padOrigin = 'app://bundle/pad_window';
const forbidden = { ok: false, error: { message: 'Forbidden' } };

function wired() {
  const handlers = new Map<string, Listener>();
  const asked: { method: string; params: unknown }[] = [];
  const opened: string[] = [];
  let hidden = 0;
  registerPadIpc({
    ipcMain: {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    } as never,
    registry: {
      has: (name: string) => name.startsWith('pad.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        return { result: { method } };
      },
    },
    padOrigin,
    hide: () => {
      hidden++;
    },
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  const invoke = (channel: string, url: string, ...args: unknown[]) => {
    const fn = handlers.get(channel);
    if (!fn) throw new Error(`No handler: ${channel}`);
    return fn({ senderFrame: { url }, sender: { id: 3 } }, ...args);
  };
  const fromPad = (channel: string, ...args: unknown[]) =>
    invoke(channel, `${padOrigin}/index.html`, ...args);
  return {
    handlers,
    asked,
    opened,
    invoke,
    fromPad,
    get hidden() {
      return hidden;
    },
  };
}

describe('Pad’s page and main', () => {
  test('every channel the page sends has a handler, and is Pad’s alone', () => {
    const { handlers } = wired();
    const sent = Object.values(PAD_IPC).filter(
      (channel) => channel !== PAD_IPC.open,
    );
    assert.deepEqual([...handlers.keys()].sort(), sent.sort());
    for (const channel of sent) {
      assert.equal(PAGE_CHANNELS[channel].page, 'pad', channel);
    }
  });

  test('each channel reaches its pad method, with the page’s params as they came', async () => {
    const { fromPad, asked } = wired();
    const params = { id: 'a'.repeat(32), text: 'Hello', updated: 5 };
    assert.deepEqual(await fromPad(PAD_IPC.update, params), {
      ok: true,
      value: { method: 'pad.update' },
    });
    assert.deepEqual(asked, [{ method: 'pad.update', params }]);
  });

  test('no other page reaches them', async () => {
    const { invoke, asked } = wired();
    for (const url of [
      'app://bundle/main_window/settings',
      'app://bundle/launcher_window/index.html',
      'app://bundle/pad_window2/index.html',
      'https://example.com/',
    ]) {
      assert.deepEqual(await invoke(PAD_IPC.get, url, { id: 'x' }), forbidden);
      assert.deepEqual(await invoke(PAD_IPC.hide, url), forbidden);
    }
    assert.deepEqual(asked, []);
  });

  test('the page can put its window away', async () => {
    const pad = wired();
    assert.deepEqual(await pad.fromPad(PAD_IPC.hide), {
      ok: true,
      value: undefined,
    });
    assert.equal(pad.hidden, 1);
  });

  test('a page’s link opens in the browser only when it is a web or mail address', async () => {
    const { fromPad, opened } = wired();
    const answer = (href: unknown) =>
      fromPad(PAD_IPC.openLink, href) as Promise<{ ok: boolean }>;
    assert.equal((await answer('https://example.com')).ok, true);
    for (const href of ['file:///etc/hosts', 'javascript:alert(1)', 42]) {
      assert.equal((await answer(href)).ok, false, String(href));
    }
    assert.deepEqual(opened, ['https://example.com']);
  });
});
