// Passwords of PDFs: unlocking once, over the real engine; tickets for runs
// that are good once, in one window, for a minute; tries kept slow; and
// nothing about a password said back.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { PdfDocs } from '../../../main/pdf/docs';
import {
  NOT_A_PASSWORD,
  NO_KEPT_PASSWORD,
  NO_PASSWORD,
  type PdfPage,
  registerPdfIpc,
} from '../../../main/pdf/ipc';
import type { WorkerHandle } from '../../../main/pdf/pool';
import { PdfReader } from '../../../main/pdf/reader';
import {
  CLAIMED_LIFE_MS,
  MAX_TICKETS,
  PdfSecrets,
  TICKET_GONE,
  TICKET_LIFE_MS,
  TOO_FAST,
  TRY_GAP_MS,
  takeSecret,
  pdfSecrets,
} from '../../../main/pdf/secrets';
import { serveReader } from '../../../main/pdf/worker/serve';
import { PDF_IPC, type PdfOpened } from '../../../shared/pdf/types';
import { isSecretTicket } from '../../../shared/tools';
import * as made from './documents';

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-secrets-')));
after(() => rmSync(dir, { recursive: true, force: true }));

const windowA = 1;
const windowB = 2;

/** A clock the test moves by hand. */
function clock() {
  let now = 1_000_000;
  return {
    now: () => now,
    pass: (ms: number) => {
      now += ms;
    },
  };
}

describe('tickets', () => {
  test('a ticket is good for one run, in its own window', () => {
    const secrets = new PdfSecrets();
    const ticket = secrets.ticket(windowA, 'Made-up 1');
    assert.ok(isSecretTicket(ticket));
    assert.ok(!ticket.includes('Made-up'));
    // Not taken before a run claims it.
    assert.equal(secrets.take(ticket), null);
    // Stolen: another window can't claim it.
    assert.equal(secrets.claim(windowB, ticket), false);
    assert.equal(secrets.claim(windowA, ticket), true);
    // Used: a second run can't claim it again.
    assert.equal(secrets.claim(windowA, ticket), false);
    assert.equal(secrets.take(ticket), 'Made-up 1');
    assert.equal(secrets.take(ticket), null);
    assert.deepEqual(secrets.counts(), { kept: 0, tickets: 0 });
  });

  test('an old ticket is worth nothing; a claimed one waits for its run', () => {
    const time = clock();
    const secrets = new PdfSecrets({ now: time.now });
    const old = secrets.ticket(windowA, 'old');
    time.pass(TICKET_LIFE_MS);
    assert.equal(secrets.claim(windowA, old), false);
    const queued = secrets.ticket(windowA, 'queued');
    time.pass(TICKET_LIFE_MS - 1);
    assert.equal(secrets.claim(windowA, queued), true);
    // The run waited its turn behind others, longer than a minute.
    time.pass(TICKET_LIFE_MS * 10);
    assert.equal(secrets.take(queued), 'queued');
    const forgotten = secrets.ticket(windowA, 'forgotten');
    assert.ok(secrets.claim(windowA, forgotten));
    time.pass(CLAIMED_LIFE_MS);
    assert.equal(secrets.take(forgotten), null);
    assert.deepEqual(secrets.counts(), { kept: 0, tickets: 0 });
  });

  test('anything that isn’t a ticket is refused', () => {
    const secrets = new PdfSecrets();
    for (const ticket of [undefined, null, 3, '', 'secret:', 'password', {}]) {
      assert.equal(secrets.claim(windowA, ticket), false);
      assert.equal(secrets.take(ticket), null);
    }
    assert.equal(secrets.claim(windowA, `secret:${'a'.repeat(32)}`), false);
  });

  test('a window going takes its tickets, but not those a run claimed', () => {
    const secrets = new PdfSecrets();
    const waiting = secrets.ticket(windowA, 'one');
    const running = secrets.ticket(windowA, 'two');
    const other = secrets.ticket(windowB, 'three');
    secrets.keep(windowA, 'a'.repeat(16), 'token', 'kept');
    assert.ok(secrets.claim(windowA, running));
    secrets.dropWindow(windowA);
    assert.equal(secrets.claim(windowA, waiting), false);
    assert.equal(secrets.take(running), 'two');
    assert.ok(secrets.claim(windowB, other));
    assert.equal(secrets.forToken(windowA, 'token'), null);
  });

  test('a window holds only so many, the oldest going first', () => {
    const secrets = new PdfSecrets();
    const first = secrets.ticket(windowA, 'first');
    for (let n = 1; n < MAX_TICKETS; n++) secrets.ticket(windowA, `n${n}`);
    const last = secrets.ticket(windowA, 'last');
    assert.equal(secrets.claim(windowA, first), false);
    assert.ok(secrets.claim(windowA, last));
    assert.equal(secrets.counts().tickets, MAX_TICKETS);
  });

  test('a handler takes the password once, in words for the person if not', () => {
    const ticket = pdfSecrets().ticket(windowA, 'for the handler');
    assert.throws(() => takeSecret(ticket), { message: TICKET_GONE });
    const claimed = pdfSecrets().ticket(windowA, 'for the handler');
    assert.ok(pdfSecrets().claim(windowA, claimed));
    assert.equal(takeSecret(claimed), 'for the handler');
    assert.throws(() => takeSecret(claimed), { message: TICKET_GONE });
  });
});

describe('tries', () => {
  test('one try at a time, at most one every 300 ms', async () => {
    const time = clock();
    const waited: number[] = [];
    let release: () => void = () => {};
    const secrets = new PdfSecrets({
      now: time.now,
      wait: (ms) => {
        waited.push(ms);
        return new Promise((resolve) => {
          release = () => {
            time.pass(ms);
            resolve();
          };
        });
      },
    });
    await secrets.pace(windowA);
    assert.deepEqual(waited, []);
    const second = secrets.pace(windowA);
    assert.deepEqual(waited, [TRY_GAP_MS]);
    // Clicking again while one waits is refused, not piled up.
    await assert.rejects(secrets.pace(windowA), { message: TOO_FAST });
    // Another window has its own pace.
    await secrets.pace(windowB);
    release();
    await second;
    // Long after, a try goes at once.
    time.pass(10_000);
    await secrets.pace(windowA);
    assert.deepEqual(waited, [TRY_GAP_MS]);
  });
});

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

/** A page, as much of one as the handlers use. */
class FakePage extends EventEmitter implements PdfPage {
  constructor(readonly id: number) {
    super();
  }
}

/** Main's PDFs and their handlers, over a reader in this process. Tries
 *  of a password aren't slowed, unless a test says so. */
function setUp(secrets = new PdfSecrets({ wait: async () => {} })) {
  const tokens = new Map<string, string>();
  let reader = new PdfReader({ fork: inProcessWorker });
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
  /** Calls a handler as main would, the envelope's error kept as text. */
  const call = async (channel: string, page: PdfPage, ...args: unknown[]) =>
    handlers.get(channel)!(page, ...args);
  let next = 0;
  const give = (name: string, bytes: Uint8Array) => {
    const file = path.join(dir, `${next}-${name}`);
    writeFileSync(file, bytes);
    const token = `token-${next++}`;
    tokens.set(token, file);
    return token;
  };
  /** A reader started afresh, as after a crash. */
  const restart = () => {
    reader.stop();
    reader = new PdfReader({ fork: inProcessWorker });
  };
  return { docs, secrets, call, give, restart };
}

const state = (opened: unknown) => (opened as PdfOpened).state;

/** Whatever was said, as text: an answer or an error's message. */
async function said(work: Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await work);
  } catch (error) {
    return (error as Error).message;
  }
}

describe('unlocking', () => {
  // A password may hold anything a person can type.
  const passwords = [
    'Crème brûlée',
    'one, two, three',
    'say "it" and \'that\'',
    'key 🔑 here',
    'x'.repeat(127),
    'é'.repeat(63),
  ];

  for (const password of passwords) {
    test(`unlocks once with ${JSON.stringify(password.slice(0, 20))}`, async () => {
      const { call, give, secrets } = setUp();
      const page = new FakePage(windowA);
      const token = give('Locked.pdf', await made.locked(password));
      const opened = (await call(PDF_IPC.open, page, token)) as PdfOpened;
      assert.equal(opened.state, 'locked');
      const id = (opened as { id: string }).id;
      const wrong = await call(PDF_IPC.unlock, page, id, password.slice(1));
      assert.deepEqual(wrong, { state: 'locked', id, name: '0-Locked.pdf' });
      const right = (await call(
        PDF_IPC.unlock,
        page,
        id,
        password,
      )) as PdfOpened;
      assert.equal(right.state, 'ready');
      const info = (right as Extract<PdfOpened, { state: 'ready' }>).info;
      assert.equal(info.pages.length, 2);
      assert.equal(info.encrypted, 'password');
      assert.ok(!JSON.stringify(right).includes(password));
      assert.equal(secrets.forDoc(windowA, id), password);
    });
  }

  test('an empty password or a wrong one leaves it locked', async () => {
    const { call, give } = setUp();
    const page = new FakePage(windowA);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    assert.equal(state(await call(PDF_IPC.unlock, page, id, '')), 'locked');
    assert.equal(
      state(await call(PDF_IPC.unlock, page, id, 'made up')),
      'locked',
    );
    assert.equal(
      state(await call(PDF_IPC.unlock, page, id, 'Made up')),
      'ready',
    );
  });

  test('a password too long, or not text, is refused without saying it', async () => {
    const { call, give } = setUp();
    const page = new FakePage(windowA);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    const long = 'Q'.repeat(128);
    const told = await said(call(PDF_IPC.unlock, page, id, long));
    assert.equal(told, NOT_A_PASSWORD);
    assert.equal(
      await said(call(PDF_IPC.unlock, page, id, '🔑'.repeat(32))),
      NOT_A_PASSWORD,
    );
    for (const value of [undefined, 3, ['Made up'], { password: 'x' }]) {
      assert.equal(
        await said(call(PDF_IPC.unlock, page, id, value)),
        NOT_A_PASSWORD,
      );
    }
  });

  test('another window can’t unlock an id, or learn of its password', async () => {
    const { call, give } = setUp();
    const mine = new FakePage(windowA);
    const theirs = new FakePage(windowB);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, mine, token)) as { id: string };
    await assert.rejects(
      async () => call(PDF_IPC.unlock, theirs, id, 'Made up'),
      /isn’t open/,
    );
    assert.equal(
      state(await call(PDF_IPC.unlock, mine, id, 'Made up')),
      'ready',
    );
    await assert.rejects(
      async () => call(PDF_IPC.setSecret, theirs, id, ''),
      /isn’t open/,
    );
  });

  test('the same file opens again in the same window without asking', async () => {
    const { call, give } = setUp();
    const page = new FakePage(windowA);
    const other = new FakePage(windowB);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    await call(PDF_IPC.unlock, page, id, 'Made up');
    assert.equal(state(await call(PDF_IPC.open, page, token)), 'ready');
    // Another window was never told it.
    assert.equal(state(await call(PDF_IPC.open, other, token)), 'locked');
  });

  test('reloading, or a reader started afresh, keeps it unlocked', async () => {
    const { call, docs, give, restart } = setUp();
    const page = new FakePage(windowA);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    await call(PDF_IPC.unlock, page, id, 'Made up');
    const reloaded = await docs.reload(windowA, id);
    assert.equal(reloaded.state, 'ready');
    restart();
    assert.equal(state(await docs.reload(windowA, id)), 'ready');
  });

  test('closing it, or its page going, lets the password go', async () => {
    const { call, give, secrets } = setUp();
    const page = new FakePage(windowA);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const first = (await call(PDF_IPC.open, page, token)) as { id: string };
    await call(PDF_IPC.unlock, page, first.id, 'Made up');
    await call(PDF_IPC.close, page, first.id);
    assert.equal(secrets.counts().kept, 0);
    assert.equal(state(await call(PDF_IPC.open, page, token)), 'locked');

    const second = (await call(PDF_IPC.open, page, token)) as { id: string };
    await call(PDF_IPC.unlock, page, second.id, 'Made up');
    await call(PDF_IPC.setSecret, page, null, 'to set');
    page.emit('destroyed');
    assert.deepEqual(secrets.counts(), { kept: 0, tickets: 0 });
  });

  test('clicking Unlock again while a try is under way says to wait', async () => {
    const { call, give } = setUp();
    const page = new FakePage(windowA);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    const first = call(PDF_IPC.unlock, page, id, 'Made up');
    assert.equal(
      await said(call(PDF_IPC.unlock, page, id, 'Made up')),
      TOO_FAST,
    );
    assert.equal(state(await first), 'ready');
  });

  test('tries from a page are slowed', async () => {
    const waited: number[] = [];
    const time = clock();
    const { call, give } = setUp(
      new PdfSecrets({
        now: time.now,
        wait: async (ms) => {
          waited.push(ms);
          time.pass(ms);
        },
      }),
    );
    const page = new FakePage(windowA);
    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    for (const guess of ['a', 'b', 'c']) {
      await call(PDF_IPC.unlock, page, id, guess);
    }
    assert.equal(waited.length, 2);
    assert.deepEqual(waited, [TRY_GAP_MS, TRY_GAP_MS]);
  });
});

describe('tickets from a page', () => {
  test('a ticket for a password typed, or for the one a PDF opened with', async () => {
    const { call, give, secrets } = setUp();
    const page = new FakePage(windowA);
    const typed = (await call(
      PDF_IPC.setSecret,
      page,
      null,
      'New, “one”',
    )) as string;
    assert.ok(isSecretTicket(typed));
    assert.ok(secrets.claim(windowA, typed));
    assert.equal(secrets.take(typed), 'New, “one”');

    const token = give('Locked.pdf', await made.locked('Made up'));
    const { id } = (await call(PDF_IPC.open, page, token)) as { id: string };
    // Still locked: there is no password to stand for yet.
    assert.equal(
      await said(call(PDF_IPC.setSecret, page, id, '')),
      NO_KEPT_PASSWORD,
    );
    await call(PDF_IPC.unlock, page, id, 'Made up');
    const kept = (await call(PDF_IPC.setSecret, page, id, '')) as string;
    assert.ok(secrets.claim(windowA, kept));
    assert.equal(secrets.take(kept), 'Made up');
    // A stolen one is no good in another window.
    const stolen = (await call(PDF_IPC.setSecret, page, id, '')) as string;
    assert.equal(secrets.claim(windowB, stolen), false);
  });

  test('nothing, or too much, gets no ticket', async () => {
    const { call } = setUp();
    const page = new FakePage(windowA);
    assert.equal(
      await said(call(PDF_IPC.setSecret, page, null, '')),
      NO_PASSWORD,
    );
    assert.equal(
      await said(call(PDF_IPC.setSecret, page, null, 'x'.repeat(128))),
      NOT_A_PASSWORD,
    );
    assert.equal(
      await said(call(PDF_IPC.setSecret, page, null, 42)),
      NOT_A_PASSWORD,
    );
    assert.match(
      await said(call(PDF_IPC.setSecret, page, 'a'.repeat(16), 'x')),
      /isn’t open/,
    );
  });
});
