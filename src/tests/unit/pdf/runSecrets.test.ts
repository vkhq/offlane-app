// A run from a PDF screen on several files, some locked: one ticket names
// all their passwords, in the run's order, and each job takes those of its
// own files once. Over the real engine, with made-up documents and
// passwords.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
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
import { NOT_OPEN, type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import type { WorkerHandle } from '../../../main/pdf/pool';
import { PdfReader } from '../../../main/pdf/reader';
import {
  PdfSecrets,
  TICKET_GONE,
  takeFileSecrets,
} from '../../../main/pdf/secrets';
import { serveReader } from '../../../main/pdf/worker/serve';
import { localOwner } from '../../../shared/core/owner';
import { PDF_IPC, type PdfOpened } from '../../../shared/pdf/types';
import { isSecretTicket } from '../../../shared/tools';
import * as made from './documents';

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-run-secrets-')));
after(() => rmSync(dir, { recursive: true, force: true }));

const windowA = 1;
const windowB = 2;
/** The two windows, as what they own is named. */
const ownerA = localOwner(windowA);
const ownerB = localOwner(windowB);

describe('a ticket for a run’s files', () => {
  const files = [
    { path: '/made/up/One.pdf', password: 'first, made up' },
    { path: '/made/up/Two.pdf', password: '' },
    { path: '/made/up/One.pdf', password: 'first, made up' },
  ];

  test('holds each file’s password, taken once, job by job', () => {
    const secrets = new PdfSecrets();
    const ticket = secrets.ticketForFiles(ownerA, files);
    assert.ok(isSecretTicket(ticket));
    assert.ok(!ticket.includes('made up'));
    // Not before a run claims it, and only in its own window.
    assert.equal(secrets.takeFiles(ticket, ['/made/up/Two.pdf']), null);
    assert.equal(secrets.claim(ownerB, ticket), false);
    assert.equal(secrets.claim(ownerA, ticket), true);
    // A plain take is not for it: it stands for files.
    assert.equal(secrets.take(ticket), null);
    // One job each: the second file first, then the first twice.
    assert.deepEqual(secrets.takeFiles(ticket, ['/made/up/Two.pdf']), ['']);
    assert.deepEqual(secrets.takeFiles(ticket, ['/made/up/Two.pdf']), null);
    assert.deepEqual(secrets.takeFiles(ticket, ['/made/up/One.pdf']), [
      'first, made up',
    ]);
    assert.deepEqual(secrets.takeFiles(ticket, ['/made/up/One.pdf']), [
      'first, made up',
    ]);
    // All taken: it is gone.
    assert.equal(secrets.takeFiles(ticket, ['/made/up/One.pdf']), null);
    assert.deepEqual(secrets.counts(), { kept: 0, tickets: 0 });
  });

  test('one job with all of them takes them in its order', () => {
    const secrets = new PdfSecrets();
    const ticket = secrets.ticketForFiles(ownerA, files);
    secrets.claim(ownerA, ticket);
    assert.deepEqual(
      secrets.takeFiles(ticket, [
        '/made/up/One.pdf',
        '/made/up/Two.pdf',
        '/made/up/One.pdf',
      ]),
      ['first, made up', '', 'first, made up'],
    );
    assert.deepEqual(secrets.counts(), { kept: 0, tickets: 0 });
  });

  test('a file it doesn’t name takes nothing', () => {
    const secrets = new PdfSecrets();
    const ticket = secrets.ticketForFiles(ownerA, files);
    secrets.claim(ownerA, ticket);
    assert.equal(
      secrets.takeFiles(ticket, ['/made/up/Two.pdf', '/made/up/Three.pdf']),
      null,
    );
    // Nothing was taken by the refused try.
    assert.deepEqual(secrets.takeFiles(ticket, ['/made/up/Two.pdf']), ['']);
    assert.throws(
      () => takeFileSecrets(ticket, ['/made/up/Three.pdf'], secrets),
      { message: TICKET_GONE },
    );
    // A single password's ticket isn't one for files.
    const single = secrets.ticket(ownerA, 'made up');
    secrets.claim(ownerA, single);
    assert.equal(secrets.takeFiles(single, ['/made/up/One.pdf']), null);
  });
});

/** A reader whose worker is the worker's own code, in this process. */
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

class FakePage extends EventEmitter implements PdfPage {
  constructor(readonly id: number) {
    super();
  }
}

function setUp() {
  const secrets = new PdfSecrets({ wait: async () => {} });
  const tokens = new Map<string, string>();
  const reader = new PdfReader({ fork: inProcessWorker });
  const docs = new PdfDocs({
    reader: () => reader,
    resolve: (token) => tokens.get(token) ?? null,
    secrets,
  });
  const handlers = new Map<
    string,
    (page: PdfPage, ...args: unknown[]) => unknown
  >();
  registerPdfIpc({
    handleFrom: (channel, fn) => {
      handlers.set(channel, fn as never);
    },
    docs,
    secrets,
  });
  const call = async (channel: string, page: PdfPage, ...args: unknown[]) =>
    handlers.get(channel)!(page, ...args);
  let next = 0;
  const give = (name: string, bytes: Uint8Array) => {
    const file = path.join(dir, `${next}-${name}`);
    writeFileSync(file, bytes);
    const token = `token-${next++}`;
    tokens.set(token, file);
    return { token, file };
  };
  return { secrets, call, give, stop: () => reader.stop() };
}

async function said(work: Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await work);
  } catch (error) {
    return (error as Error).message;
  }
}

describe('one ticket for a run on locked and plain files', () => {
  test('names each file’s password, and the path a run is given finds it', async () => {
    const { secrets, call, give, stop } = setUp();
    try {
      const page = new FakePage(windowA);
      const password = 'Crème, brûlée 🔑';
      const locked = give('Locked.pdf', await made.locked(password));
      const plain = give('Plain.pdf', await made.text(2));
      const opened = (await call(PDF_IPC.open, page, locked.token)) as {
        id: string;
      };
      const unlocked = (await call(
        PDF_IPC.unlock,
        page,
        opened.id,
        password,
      )) as PdfOpened;
      assert.equal(unlocked.state, 'ready');
      const other = (await call(PDF_IPC.open, page, plain.token)) as PdfOpened;
      assert.equal(other.state, 'ready');
      const plainId = (other as Extract<PdfOpened, { state: 'ready' }>).info.id;

      // In the run's order, the locked file twice.
      const ticket = (await call(PDF_IPC.setSecrets, page, [
        opened.id,
        plainId,
        opened.id,
      ])) as string;
      assert.ok(isSecretTicket(ticket));
      assert.ok(!ticket.includes(password));
      assert.ok(secrets.claim(ownerA, ticket));
      // The run is given the file through a link: it is the same file.
      const link = path.join(dir, 'Link to Locked.pdf');
      symlinkSync(locked.file, link);
      assert.deepEqual(
        takeFileSecrets(ticket, [plain.file, link, locked.file], secrets),
        ['', password, password],
      );
      assert.throws(() => takeFileSecrets(ticket, [plain.file], secrets), {
        message: TICKET_GONE,
      });
    } finally {
      stop();
    }
  });

  test('a file still locked, another window’s, or not a list, is refused', async () => {
    const { call, give, stop } = setUp();
    try {
      const page = new FakePage(windowA);
      const locked = give('Locked.pdf', await made.locked('made up'));
      const opened = (await call(PDF_IPC.open, page, locked.token)) as {
        id: string;
      };
      assert.equal(
        await said(call(PDF_IPC.setSecrets, page, [opened.id])),
        NOT_OPEN,
      );
      await call(PDF_IPC.unlock, page, opened.id, 'made up');
      assert.equal(
        await said(
          call(PDF_IPC.setSecrets, new FakePage(windowB), [opened.id]),
        ),
        NOT_OPEN,
      );
      for (const odd of [
        opened.id,
        [],
        null,
        [42],
        ['../x'],
        Array(1001).fill(opened.id),
      ]) {
        const answer = await said(call(PDF_IPC.setSecrets, page, odd));
        assert.equal(answer, NOT_OPEN);
      }
      // Its own, unlocked: a ticket, and nothing of the password said.
      const answer = await said(call(PDF_IPC.setSecrets, page, [opened.id]));
      assert.ok(isSecretTicket(JSON.parse(answer)));
      assert.ok(!answer.includes('made up'));
    } finally {
      stop();
    }
  });
});
