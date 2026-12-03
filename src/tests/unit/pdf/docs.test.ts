// Main's open PDFs: ids by window, tokens looked up, files that change, and
// what a page is told. The reader is the real one, its worker's code run in
// this process over the real engine.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { PdfDocs } from '../../../main/pdf/docs';
import { type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import { PdfError } from '../../../main/pdf/messages';
import type { WorkerHandle } from '../../../main/pdf/pool';
import { PdfReader } from '../../../main/pdf/reader';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { heldCounts } from '../../../main/pdf/worker/open';
import { serveReader } from '../../../main/pdf/worker/serve';
import {
  LOCAL_CONNECTION,
  localOwner,
  ownerKey,
} from '../../../shared/core/owner';
import { PDF_IPC, type PdfOpened } from '../../../shared/pdf/types';
import * as made from './documents';
import { tick } from './fakeWorker';

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-docs-')));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A reader whose worker is the worker's own code, in this process, with
 *  every message copied as it would be between processes. */
function inProcessWorker(): WorkerHandle {
  const events = new EventEmitter();
  const take = serveReader(
    (message) =>
      setImmediate(() => events.emit('message', structuredClone(message))),
    () => 1,
  );
  return {
    postMessage: (message) => take(structuredClone(message)),
    kill: () => {
      setImmediate(() => events.emit('exit', 0));
      return true;
    },
    on: events.on.bind(events) as WorkerHandle['on'],
  };
}

/** Tokens the test hands out, as the session store does, and where each
 *  file is. */
function setUp(options: { perWindow?: number } = {}) {
  const tokens = new Map<string, string>();
  const reader = new PdfReader({ fork: inProcessWorker });
  const docs = new PdfDocs({
    reader: () => reader,
    resolve: (token) => tokens.get(token) ?? null,
    perWindow: options.perWindow,
  });
  let next = 0;
  /** Writes `bytes` as `name` and gives its token. */
  const give = (name: string, bytes: Uint8Array) => {
    const file = path.join(dir, `${next}-${name}`);
    writeFileSync(file, bytes);
    const token = `token-${next++}`;
    tokens.set(token, file);
    return { token, file };
  };
  return { docs, reader, tokens, give };
}

const ready = (opened: PdfOpened) => {
  assert.equal(opened.state, 'ready', JSON.stringify(opened));
  return (opened as Extract<PdfOpened, { state: 'ready' }>).info;
};

const windowA = 1;
const windowB = 2;
/** The two windows, as what they own is named. */
const ownerA = localOwner(windowA);
const ownerB = localOwner(windowB);

describe('opening by token', () => {
  test('a page gets an id and what the file holds, with no path', async () => {
    const { docs, give } = setUp();
    const { token } = give('Lease.pdf', await made.text(3));
    const opened = await docs.open(ownerA, token);
    const info = ready(opened);
    assert.match(info.id, /^[A-Za-z0-9_-]{16,64}$/);
    assert.equal(info.name, '0-Lease.pdf');
    assert.equal(info.pages.length, 3);
    assert.equal(info.version, 1);
    assert.ok(!JSON.stringify(opened).includes('/'));
    assert.ok(docs.find(ownerA, info.id));
  });

  test('every test document opens, and nothing told has a path in it', async () => {
    const { docs, give } = setUp();
    const password = 'Made Up, “Words”';
    const documents: [string, Uint8Array, PdfOpened['state']][] = [
      ['text.pdf', await made.text(2), 'ready'],
      ['mixed.pdf', await made.mixedSizes(), 'ready'],
      ['turned.pdf', await made.turned(), 'ready'],
      ['labelled.pdf', await made.labelled(), 'ready'],
      ['outline.pdf', await made.withOutline(), 'ready'],
      ['links.pdf', await made.withLinks(), 'ready'],
      ['form.pdf', await made.withForm(), 'ready'],
      ['signed.pdf', await made.signedLooking(), 'ready'],
      ['scan.pdf', await made.scan(1), 'ready'],
      ['pictures.pdf', await made.pictures(), 'ready'],
      ['blank.pdf', await made.blankPages(), 'ready'],
      ['locked.pdf', await made.locked(password), 'locked'],
      ['limited.pdf', await made.limited(password), 'ready'],
      ['truncated.pdf', await made.truncated(), 'ready'],
      ['notes.pdf', made.notPdf(), 'failed'],
      ['huge.pdf', await made.huge(200), 'ready'],
      ['cropped.pdf', await made.cropped(), 'ready'],
      ['attachments.pdf', await made.attachments(), 'ready'],
      ['secret.pdf', await made.secretEverywhere(), 'ready'],
    ];
    for (const [name, bytes, state] of documents) {
      const opened = await docs.open(ownerA, give(name, bytes).token);
      assert.equal(opened.state, state, name);
      const told = JSON.stringify(opened);
      assert.ok(!told.includes('/'), `${name}: ${told}`);
      assert.ok(!told.includes(password), name);
    }
    assert.equal(docs.count(ownerA), documents.length - 1);
  });

  test('a token that isn’t one, or stands for nothing, is refused', async () => {
    const { docs } = setUp();
    for (const token of [undefined, 3, '', 'a/b', 'x'.repeat(65), {}]) {
      await assert.rejects(docs.open(ownerA, token), PdfError);
    }
    await assert.rejects(docs.open(ownerA, 'unknown'), /Choose it again/);
  });

  test('a folder isn’t a PDF; a file that went is gone', async () => {
    const { docs, tokens } = setUp();
    const folder = path.join(dir, 'Folder.pdf');
    mkdirSync(folder);
    tokens.set('folder', folder);
    assert.deepEqual(await docs.open(ownerA, 'folder'), {
      state: 'failed',
      name: 'Folder.pdf',
      reason: 'not-pdf',
    });
    tokens.set('went', path.join(dir, 'Went.pdf'));
    assert.deepEqual(await docs.open(ownerA, 'went'), {
      state: 'failed',
      name: 'Went.pdf',
      reason: 'gone',
    });
    assert.equal(docs.count(ownerA), 0);
  });

  test('a link opens the file it leads to, by the link’s name', async () => {
    const { docs, give, tokens } = setUp();
    const { file } = give('Real.pdf', await made.text(2));
    const link = path.join(dir, 'Shortcut.pdf');
    symlinkSync(file, link);
    tokens.set('link', link);
    const info = ready(await docs.open(ownerA, 'link'));
    assert.equal(info.name, 'Shortcut.pdf');
    assert.equal(info.pages.length, 2);
    assert.equal(docs.find(ownerA, info.id)?.path, file);
  });

  test('a window may only have so many open', async () => {
    const { docs, give } = setUp({ perWindow: 2 });
    const bytes = await made.text(1);
    ready(await docs.open(ownerA, give('a.pdf', bytes).token));
    ready(await docs.open(ownerA, give('b.pdf', bytes).token));
    assert.deepEqual(await docs.open(ownerA, give('c.pdf', bytes).token), {
      state: 'failed',
      name: '2-c.pdf',
      reason: 'busy',
    });
    // Another window has its own.
    ready(await docs.open(ownerB, give('d.pdf', bytes).token));
  });
});

describe('ids belong to a window', () => {
  test('another window can’t use or close an id', async () => {
    const { docs, give } = setUp();
    const { token } = give('Mine.pdf', await made.text(1));
    const { id } = ready(await docs.open(ownerA, token));
    assert.equal(docs.find(ownerB, id), null);
    assert.equal(docs.onDisk(ownerB, id), null);
    await assert.rejects(docs.reload(ownerB, id));
    docs.close(ownerB, id);
    assert.ok(docs.find(ownerA, id));
  });

  test('the same token in two windows is two ids', async () => {
    const { docs, give } = setUp();
    const { token } = give('Shared.pdf', await made.text(1));
    const a = ready(await docs.open(ownerA, token)).id;
    const b = ready(await docs.open(ownerB, token)).id;
    assert.notEqual(a, b);
    docs.close(ownerA, a);
    assert.equal(docs.find(ownerA, a), null);
    assert.ok(docs.find(ownerB, b));
  });

  test('closing lets go of it here and in the reader', async () => {
    const { docs, give } = setUp();
    const { token } = give('Closing.pdf', await made.text(1));
    const before = heldCounts().known;
    const { id } = ready(await docs.open(ownerA, token));
    assert.equal(heldCounts().known, before + 1);
    docs.close(ownerA, id);
    await tick();
    await tick();
    assert.equal(docs.find(ownerA, id), null);
    assert.equal(heldCounts().known, before);
  });

  test('a window’s ids all go with it', async () => {
    const { docs, give } = setUp();
    const bytes = await made.text(1);
    ready(await docs.open(ownerA, give('a.pdf', bytes).token));
    ready(await docs.open(ownerA, give('b.pdf', bytes).token));
    const kept = ready(await docs.open(ownerB, give('c.pdf', bytes).token));
    docs.closeAll(ownerA);
    assert.equal(docs.count(ownerA), 0);
    assert.ok(docs.find(ownerB, kept.id));
  });

  test('the same page number on another connection is another owner', async () => {
    const { docs, give } = setUp();
    const { token } = give('Theirs.pdf', await made.text(1));
    const { id } = ready(await docs.open(ownerA, token));
    const elsewhere = ownerKey('c7', windowA);
    assert.equal(docs.find(elsewhere, id), null);
    assert.equal(docs.onDisk(elsewhere, id), null);
    await assert.rejects(docs.read(elsewhere, { do: 'outline', doc: id }));
    await assert.rejects(docs.reload(elsewhere, id));
    docs.close(elsewhere, id);
    docs.closeAll(elsewhere);
    assert.ok(docs.find(ownerA, id));
  });

  test('a connection closing lets go of every PDF on it, and only those', async () => {
    const { docs, give } = setUp();
    const bytes = await made.text(1);
    const one = ownerKey('c7', 1);
    const two = ownerKey('c7', 2);
    const a = ready(await docs.open(one, give('a.pdf', bytes).token)).id;
    const b = ready(await docs.open(two, give('b.pdf', bytes).token)).id;
    const kept = ready(await docs.open(ownerA, give('c.pdf', bytes).token)).id;
    const near = ready(
      await docs.open(ownerKey('c70', 1), give('d.pdf', bytes).token),
    ).id;
    docs.forgetConnection('c7');
    assert.equal(docs.find(one, a), null);
    assert.equal(docs.find(two, b), null);
    assert.ok(docs.find(ownerA, kept));
    assert.ok(docs.find(ownerKey('c70', 1), near));
  });

  test('closed while it opens, it stays closed', async () => {
    const { docs, give } = setUp();
    const { token } = give('Quick.pdf', await made.text(1));
    const opening = docs.open(ownerA, token);
    docs.closeAll(ownerA);
    assert.deepEqual(await opening, {
      state: 'failed',
      name: '0-Quick.pdf',
      reason: 'busy',
    });
    assert.equal(docs.count(ownerA), 0);
  });
});

describe('a file that changes', () => {
  test('replaced while open: noticed, and reloaded as the next version', async () => {
    const { docs, give } = setUp();
    const { token, file } = give('Changing.pdf', await made.text(2));
    const first = ready(await docs.open(ownerA, token));
    assert.equal(docs.onDisk(ownerA, first.id), 'same');
    rmSync(file);
    writeFileSync(file, await made.text(5));
    assert.equal(docs.onDisk(ownerA, first.id), 'changed');
    const again = ready(await docs.reload(ownerA, first.id));
    assert.equal(again.id, first.id);
    assert.equal(again.version, 2);
    assert.equal(again.pages.length, 5);
    assert.equal(docs.onDisk(ownerA, first.id), 'same');
  });

  test('moved away while open: gone, and reloading says so', async () => {
    const { docs, give } = setUp();
    const { token, file } = give('Moving.pdf', await made.text(2));
    const { id } = ready(await docs.open(ownerA, token));
    rmSync(file);
    assert.equal(docs.onDisk(ownerA, id), 'gone');
    assert.deepEqual(await docs.reload(ownerA, id), {
      state: 'failed',
      name: '0-Moving.pdf',
      reason: 'gone',
    });
    assert.equal(docs.find(ownerA, id), null);
  });
});

describe('the calls a page makes', () => {
  /** A page, as much of one as the handlers use. */
  class FakePage extends EventEmitter implements PdfPage {
    constructor(readonly id: number) {
      super();
    }
  }

  function registered() {
    const handlers = new Map<
      string,
      (page: PdfPage, ...args: unknown[]) => unknown
    >();
    const setup = setUp();
    const secrets = new PdfSecrets();
    const ipc = registerPdfIpc({
      handleFrom: (channel, fn) => {
        handlers.set(channel, fn as never);
      },
      docs: setup.docs,
      secrets,
    });
    const call = (channel: string, page: PdfPage, ...args: unknown[]) =>
      handlers.get(channel)!(page, ...args);
    return { ...setup, call, ipc, secrets };
  }

  test('open and close are answered for the page that asked', async () => {
    const { call, docs, give } = registered();
    const page = new FakePage(windowA);
    const { token } = give('Asked.pdf', await made.text(1));
    const opened = ready((await call(PDF_IPC.open, page, token)) as PdfOpened);
    assert.ok(docs.find(ownerA, opened.id));
    assert.equal(call(PDF_IPC.close, new FakePage(windowB), opened.id), null);
    assert.ok(docs.find(ownerA, opened.id));
    call(PDF_IPC.close, page, opened.id);
    assert.equal(docs.find(ownerA, opened.id), null);
  });

  test('a page that goes lets go of all it opened', async () => {
    for (const event of ['destroyed', 'did-navigate', 'render-process-gone']) {
      const { call, docs, give } = registered();
      const page = new FakePage(windowA);
      const bytes = await made.text(1);
      await call(PDF_IPC.open, page, give('a.pdf', bytes).token);
      await call(PDF_IPC.open, page, give('b.pdf', bytes).token);
      assert.equal(docs.count(ownerA), 2);
      page.emit(event);
      assert.equal(docs.count(ownerA), 0, event);
    }
  });

  test('the app’s own connection closing lets go of every page’s PDFs and tickets', async () => {
    const { call, docs, give, ipc, secrets } = registered();
    const bytes = await made.text(1);
    const one = ready(
      (await call(
        PDF_IPC.open,
        new FakePage(windowA),
        give('a.pdf', bytes).token,
      )) as PdfOpened,
    );
    await call(PDF_IPC.open, new FakePage(windowB), give('b.pdf', bytes).token);
    const ticket = secrets.ticket(ownerA, 'unclaimed');
    ipc.forgetConnection('c7');
    assert.equal(docs.count(ownerA) + docs.count(ownerB), 2);
    ipc.forgetConnection(LOCAL_CONNECTION);
    assert.equal(docs.count(ownerA) + docs.count(ownerB), 0);
    assert.equal(docs.find(ownerA, one.id), null);
    assert.equal(secrets.claim(ownerA, ticket), false);
  });
});
