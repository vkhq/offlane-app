// SPDX-License-Identifier: GPL-3.0-or-later
// The screen work main does for a PDF after its method has answered: a link
// opened, a file shown in the Finder, pages dragged or copied out, and what a
// page had open let go of when it goes. The methods are the core's (its own
// tests cover them); here they are stand-ins in the core's real table, so
// what is tested is only what the app does with their answers.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Method } from 'offlane-core/dist/core.js';
import { PDF_IPC } from 'offlane-core/shared/pdf/types';
import { ipcAdapter } from '../../../main/ipc/adapter';
import {
  OUT_REFUSED,
  type PdfIpcDeps,
  type PdfPage,
  registerPdfIpc,
} from '../../../main/pdf/ipc';
import { builtCore } from '../builtCore';

const origin = 'app://bundle/main_window';

type Handler = (page: PdfPage, ...args: unknown[]) => Promise<unknown>;

/** A page of the app's window, that can be made to go. */
class FakePage implements PdfPage {
  private listeners = new Map<string, (() => void)[]>();
  constructor(readonly id: number) {}
  once(event: string, listener: () => void) {
    return this.on(event, listener);
  }
  on(event: string, listener: () => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }
  emit(event: string) {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }
}

/** The PDF channels over stand-in methods, and what each was asked. */
function wired(more: Partial<PdfIpcDeps> = {}, link: string | null = null) {
  const { Registry } = builtCore();
  const registry = new Registry();
  const asked: string[] = [];
  const method = (name: string, run: (params: unknown) => unknown) =>
    registry.add({
      name,
      scope: 'pdf.docs',
      params: (raw: unknown) => raw,
      run: (_ctx: unknown, params: unknown) => {
        asked.push(name);
        return run(params);
      },
    } as Method<unknown, unknown>);
  // Every other channel's method answers with nothing: they are only
  // passed through.
  for (const name of [
    'open',
    'close',
    'unlock',
    'setSecret',
    'setSecrets',
    'outline',
    'text',
    'search',
    'fields',
    'links',
    'ink',
    'weights',
    'metadata',
    'onDisk',
    'reload',
    'locale',
  ]) {
    method(`pdf.${name}`, () => null);
  }
  method('pdf.linkToOpen', () => link);
  method('pdf.filePath', () => '/Users/someone/a.pdf');
  method('pdf.makePages', () => ({ made: 'm1' }));
  method('pdf.madeFile', () => '/private/tmp/out/pages.pdf');
  method('pdf.discardMade', () => null);
  const dropped: string[] = [];
  const handlers = new Map<string, Handler>();
  const ipcMain = { handle: () => {} };
  const ipc = registerPdfIpc({
    registry,
    methods: {
      dropOwner: (owner) => void dropped.push(owner),
      forgetConnection: () => {},
    },
    looks: false,
    out: true,
    ipcHandle: ipcAdapter({
      ipcMain: ipcMain as never,
      registry,
      appOrigin: origin,
    }),
    handleFrom: (channel, fn) => handlers.set(channel, fn as Handler),
    ...more,
  });
  const call = (channel: string, page: PdfPage, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`No handler for ${channel}`);
    return handler(page, ...args);
  };
  return { call, ipc, asked, dropped };
}

describe('a PDF’s screen work', () => {
  test('a link is opened only when the method gave its address', async () => {
    const opened: string[] = [];
    const openAddress = async (address: string) => void opened.push(address);
    const allowed = wired({ openAddress }, 'https://example.com/');
    assert.equal(
      await allowed.call(PDF_IPC.openLink, new FakePage(1), 'd1', 0, 0),
      true,
    );
    assert.deepEqual(opened, ['https://example.com/']);
    // Refused, or too soon after the last: nothing is opened.
    const refused = wired({ openAddress }, null);
    assert.equal(
      await refused.call(PDF_IPC.openLink, new FakePage(1), 'd1', 0, 0),
      false,
    );
    assert.deepEqual(opened, ['https://example.com/']);
  });

  test('a file is shown in the Finder, and the page is told nothing of it', async () => {
    const shown: string[] = [];
    const { call } = wired({ reveal: (file) => void shown.push(file) });
    assert.equal(await call(PDF_IPC.reveal, new FakePage(1), 'd1'), null);
    assert.deepEqual(shown, ['/Users/someone/a.pdf']);
  });

  test('pages copied out are put on the clipboard, and kept', async () => {
    const copied: string[] = [];
    const { call, asked } = wired({
      copy: async (file) => void copied.push(file),
    });
    assert.equal(
      await call(PDF_IPC.pagesOut, new FakePage(1), [], 'copy'),
      'copied',
    );
    assert.deepEqual(copied, ['/private/tmp/out/pages.pdf']);
    assert.ok(!asked.includes('pdf.discardMade'));
  });

  test('pages dragged once the button was let go of are removed at once', async () => {
    const started = wired({ drag: async () => true });
    assert.equal(
      await started.call(PDF_IPC.pagesOut, new FakePage(1), [], 'drag'),
      'started',
    );
    assert.ok(!started.asked.includes('pdf.discardMade'));
    const late = wired({ drag: async () => false });
    assert.equal(
      await late.call(PDF_IPC.pagesOut, new FakePage(1), [], 'drag'),
      'let-go',
    );
    assert.ok(late.asked.includes('pdf.discardMade'));
  });

  test('a copy that fails removes what was made, and says why', async () => {
    const { call, asked } = wired({
      copy: () => Promise.reject(new Error('The clipboard is busy.')),
    });
    await assert.rejects(
      call(PDF_IPC.pagesOut, new FakePage(1), [], 'copy'),
      /The clipboard is busy/,
    );
    assert.ok(asked.includes('pdf.discardMade'));
  });

  test('a way out that isn’t one is refused before anything is made', async () => {
    const { call, asked } = wired({ copy: async () => {} });
    for (const how of ['print', null, { how: 'copy' }]) {
      await assert.rejects(
        call(PDF_IPC.pagesOut, new FakePage(1), [], how),
        (error: Error) => error.message === OUT_REFUSED,
      );
    }
    assert.deepEqual(asked, []);
  });

  test('a page that goes lets go of its PDFs, however often it was watched', () => {
    const { ipc, dropped } = wired();
    const page = new FakePage(4);
    ipc.watch(page);
    ipc.watch(page);
    page.emit('did-navigate');
    assert.equal(dropped.length, 1);
    page.emit('render-process-gone');
    page.emit('destroyed');
    assert.equal(dropped.length, 3);
    assert.equal(new Set(dropped).size, 1);
  });
});
