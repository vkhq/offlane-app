// The Desk: how each file it is given stands, what it says about each, when
// its main button can be pressed, and the calls on window.pdf it makes to
// main about a file changing on disk, opening it again and showing it in
// the Finder.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

// The type check reaches the stories through these, though a test can't
// draw them.
import type {} from '../../../../scripts/pdf-bench/stories/desk';
import type {} from '../../../../scripts/pdf-bench/stories/desk-empty';
import type {} from '../../../../scripts/pdf-bench/stories/desk-failed';
import type {} from '../../../../scripts/pdf-bench/stories/desk-locked';
import type {} from '../../../../scripts/pdf-bench/stories/desk-notices';
import type {} from '../../../../scripts/pdf-bench/stories/desk-opening';
import type {} from '../../../../scripts/pdf-bench/stories/desk-several';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import { createBench } from '../../../../scripts/pdf-bench/service';
import { PdfDocs } from '../../../main/pdf/docs';
import { NOT_OPEN, type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import { PdfError } from '../../../main/pdf/messages';
import type { WorkerHandle } from '../../../main/pdf/pool';
import { PdfReader } from '../../../main/pdf/reader';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { serveReader } from '../../../main/pdf/worker/serve';
import {
  type DeskDoc,
  DRAWER_BELOW,
  MAX_SAVE_BYTES,
  REPAIRED,
  SIGNED,
  TOO_BIG_TO_SAVE,
  XFA,
  counted,
  deskNotices,
  deskTitle,
  docFrom,
  factsLine,
  failedWords,
  idOf,
  infosOf,
  keepsWork,
  mainReason,
  openingDoc,
  panelMode,
  readyDocs,
  replaceDoc,
  signedToWarn,
  tooBigToSave,
  unchangedLine,
} from '../../../shared/pdf/desk';
import type { IpcResult } from '../../../shared/ipc';
import {
  PDF_IPC,
  type PdfInfo,
  type PdfOpened,
} from '../../../shared/pdf/types';
import * as made from './documents';

const id1 = 'AAAAAAAAAAAAAAAAAAAAAAAA';
const id2 = 'BBBBBBBBBBBBBBBBBBBBBBBB';

function info(over: Partial<PdfInfo> = {}): PdfInfo {
  return {
    id: id1,
    name: 'Lease.pdf',
    bytes: 3_400_000,
    version: 1,
    pages: Array.from({ length: 12 }, (_, i) => ({
      width: 595,
      height: 842,
      turn: 0 as const,
      label: String(i + 1),
    })),
    outline: false,
    forms: false,
    signed: false,
    xfa: false,
    attachments: 0,
    repaired: false,
    limits: { print: false, copy: false, edit: false },
    encrypted: 'no',
    ...over,
  };
}

const ready = (key: string, over: Partial<PdfInfo> = {}): DeskDoc =>
  docFrom(key, { state: 'ready', info: info(over) });

const locked = (key: string, name = 'Locked.pdf'): DeskDoc =>
  docFrom(key, { state: 'locked', id: id2, name });

const failed = (
  key: string,
  reason: Extract<PdfOpened, { state: 'failed' }>['reason'] = 'not-pdf',
  name = 'Notes.pdf',
): DeskDoc => docFrom(key, { state: 'failed', name, reason });

const size = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

describe('how a file stands', () => {
  test('main’s answer becomes the file’s state, under the Desk’s key', () => {
    const open = ready('a');
    assert.equal(open.state, 'ready');
    assert.equal(open.key, 'a');
    assert.equal(open.name, 'Lease.pdf');
    assert.equal(open.state === 'ready' && open.disk, 'same');
    assert.equal(open.state === 'ready' && open.reloading, false);
    assert.equal(idOf(open), id1);

    const shut = locked('b');
    assert.deepEqual(shut, {
      key: 'b',
      name: 'Locked.pdf',
      state: 'locked',
      id: id2,
      wrong: false,
      trying: false,
    });
    assert.equal(idOf(shut), id2);

    const bad = failed('c', 'damaged');
    assert.deepEqual(bad, {
      key: 'c',
      name: 'Notes.pdf',
      state: 'failed',
      reason: 'damaged',
    });
    assert.equal(idOf(bad), null);
    assert.equal(idOf(openingDoc('d', 'x.pdf')), null);
  });

  test('still locked after a password was tried means it was wrong', () => {
    const after = docFrom(
      'b',
      { state: 'locked', id: id2, name: 'Locked.pdf' },
      true,
    );
    assert.equal(after.state === 'locked' && after.wrong, true);
  });

  test('the Board is given only the files that opened', () => {
    const docs = [ready('a'), locked('b'), failed('c'), openingDoc('d', 'x')];
    assert.deepEqual(
      readyDocs(docs).map((doc) => doc.key),
      ['a'],
    );
    assert.deepEqual([...infosOf(docs).keys()], [id1]);
  });

  test('a file put back in its place keeps its place; one gone is left', () => {
    const docs = [ready('a'), locked('b'), failed('c')];
    const swapped = replaceDoc(docs, ready('b', { id: id2 }));
    assert.deepEqual(
      swapped.map((doc) => `${doc.key}:${doc.state}`),
      ['a:ready', 'b:ready', 'c:failed'],
    );
    assert.equal(replaceDoc(docs, ready('z')), docs);
  });

  test('work on a file opened again stays only with as many pages', () => {
    assert.equal(keepsWork(info(), info({ version: 2 })), true);
    assert.equal(
      keepsWork(info(), info({ pages: info().pages.slice(0, 11) })),
      false,
    );
  });
});

describe('what the bar says', () => {
  test('counts, singular and plural', () => {
    assert.equal(counted(1, 'Page'), '1 Page');
    assert.equal(counted(12, 'Page'), '12 Pages');
    assert.equal(counted(0, 'Page'), '0 Pages');
    assert.equal(counted(3, 'PDF'), '3 PDFs');
    assert.equal(counted(2, 'match'), '2 matches');
    assert.equal(counted(12_000, 'page'), '12,000 pages');
  });

  test('one file: its pages and size', () => {
    assert.equal(factsLine([ready('a')], size), '12 pages · 3.4 MB');
    assert.equal(
      factsLine([ready('a', { pages: info().pages.slice(0, 1) })], size),
      '1 page · 3.4 MB',
    );
  });

  test('several: how many, then the pages and size of those open', () => {
    const docs = [
      ready('a'),
      ready('b', { id: id2, bytes: 600_000, pages: info().pages.slice(0, 4) }),
      locked('c'),
    ];
    assert.equal(factsLine(docs, size), '3 PDFs · 16 pages · 4.0 MB');
  });

  test('nothing open: nothing said', () => {
    assert.equal(factsLine([locked('a')], size), '');
    assert.equal(factsLine([], size), '');
  });

  test('its title: the file, or the first and how many others', () => {
    assert.equal(deskTitle([]), '');
    assert.equal(deskTitle([ready('a')]), 'Lease.pdf');
    assert.equal(deskTitle([ready('a'), locked('b')]), 'Lease.pdf and 1 other');
    assert.equal(
      deskTitle([ready('a'), locked('b'), failed('c')]),
      'Lease.pdf and 2 others',
    );
  });
});

describe('a file that can’t be opened', () => {
  test('each reason is said in one line, naming the file', () => {
    const reasons = ['not-pdf', 'damaged', 'too-big', 'gone', 'busy'] as const;
    const said = reasons.map((reason) => failedWords('Notes.pdf', reason));
    for (const words of said) {
      assert.ok(words.includes('Notes.pdf'), words);
      assert.ok(!words.includes('\n'));
      assert.match(words, /\.$/);
    }
    assert.equal(new Set(said).size, reasons.length);
    assert.match(failedWords('Notes.pdf', 'gone'), /moved or deleted/);
  });
});

describe('what is said above the work', () => {
  test('a change on disk comes before a repair, and has its button', () => {
    const docs = [
      { ...ready('a', { repaired: true }), disk: 'changed' as const },
    ] as DeskDoc[];
    const said = deskNotices(docs);
    assert.deepEqual(
      said.map((notice) => notice.kind),
      ['changed', 'repaired'],
    );
    assert.equal(said[0].words, 'Lease.pdf changed since it was opened.');
    assert.deepEqual(said[0].action, { title: 'Reload', does: 'reload' });
    assert.equal(said[0].dismissible, false);
    assert.equal(said[1].words, REPAIRED);
    assert.equal(said[1].dismissible, true);
  });

  test('a file that went asks for it to be chosen again', () => {
    const docs = [{ ...ready('a'), disk: 'gone' as const }] as DeskDoc[];
    const [said] = deskNotices(docs);
    assert.equal(said.words, 'Lease.pdf was moved or deleted.');
    assert.deepEqual(said.action, { title: 'Choose Again', does: 'choose' });
  });

  test('a form of its own kind is said; with several files, which', () => {
    assert.equal(deskNotices([ready('a', { xfa: true })])[0].words, XFA);
    const several = deskNotices([
      ready('a'),
      ready('b', { id: id2, name: 'Form.pdf', xfa: true }),
    ]);
    assert.equal(several[0].words, `Form.pdf: ${XFA}`);
  });

  test('dismissed stays dismissed, until the file is opened again', () => {
    const docs = [ready('a', { repaired: true })];
    const [said] = deskNotices(docs);
    assert.deepEqual(deskNotices(docs, new Set([said.id])), []);
    const again = [ready('a', { repaired: true, version: 2 })];
    assert.equal(deskNotices(again, new Set([said.id])).length, 1);
  });

  test('files that are locked, failed or opening say nothing here', () => {
    assert.deepEqual(
      deskNotices([locked('a'), failed('b'), openingDoc('c', 'c.pdf')]),
      [],
    );
  });
});

describe('the main button', () => {
  test('with no file, it asks for one', () => {
    assert.equal(mainReason({ docs: [] }), 'Add a PDF first.');
  });

  test('every file must be open and as it was on disk', () => {
    assert.equal(
      mainReason({ docs: [openingDoc('a', 'Lease.pdf')] }),
      'Lease.pdf is still opening.',
    );
    assert.equal(
      mainReason({ docs: [ready('a'), locked('b')] }),
      'Unlock Locked.pdf first.',
    );
    assert.match(mainReason({ docs: [failed('a')] }), /^Notes\.pdf couldn’t/);
    const changed = { ...ready('a'), disk: 'changed' } as DeskDoc;
    assert.equal(mainReason({ docs: [changed] }), 'Reload Lease.pdf first.');
    const gone = { ...ready('a'), disk: 'gone' } as DeskDoc;
    assert.equal(
      mainReason({ docs: [gone] }),
      'Lease.pdf was moved or deleted.',
    );
    const reloading = { ...ready('a'), reloading: true } as DeskDoc;
    assert.equal(
      mainReason({ docs: [reloading] }),
      'Lease.pdf is opening again.',
    );
  });

  test('the Desk’s reasons come before the tool’s, which come last', () => {
    assert.equal(
      mainReason({ docs: [locked('a')], toolReason: 'Choose a page.' }),
      'Unlock Locked.pdf first.',
    );
    assert.equal(
      mainReason({ docs: [ready('a')], toolReason: 'Choose a page.' }),
      'Choose a page.',
    );
    assert.equal(mainReason({ docs: [ready('a')] }), '');
  });

  test('a save over 300 MB is refused, with a way to split it', () => {
    assert.equal(tooBigToSave(MAX_SAVE_BYTES), false);
    assert.equal(tooBigToSave(MAX_SAVE_BYTES + 1), true);
    assert.equal(tooBigToSave(Number.NaN), false);
    assert.equal(
      mainReason({ docs: [ready('a')], saveBytes: MAX_SAVE_BYTES + 1 }),
      'The file would be over 300 MB.',
    );
    assert.match(TOO_BIG_TO_SAVE, /Split it first\.$/);
  });

  test('a signed file is warned of once, and again after reopening', () => {
    const docs = [ready('a', { signed: true }), ready('b', { id: id2 })];
    assert.deepEqual(
      signedToWarn(docs, new Set()).map((doc) => doc.key),
      ['a'],
    );
    assert.deepEqual(signedToWarn(docs, new Set(['a'])), []);
    assert.match(SIGNED, /signature invalid\.$/);
  });

  test('the line under it says the files given aren’t changed', () => {
    assert.equal(unchangedLine([]), '');
    assert.equal(unchangedLine([ready('a')]), 'Lease.pdf isn’t changed.');
    assert.equal(
      unchangedLine([ready('a'), locked('b')]),
      'Lease.pdf and Locked.pdf aren’t changed.',
    );
    assert.equal(
      unchangedLine([ready('a'), locked('b'), failed('c')]),
      'The 3 PDFs aren’t changed.',
    );
  });
});

describe('where the panel goes', () => {
  test('beside the work in a wide window, a drawer in a narrow one', () => {
    assert.equal(panelMode(1220), 'side');
    assert.equal(panelMode(DRAWER_BELOW), 'side');
    assert.equal(panelMode(DRAWER_BELOW - 1), 'drawer');
    assert.equal(panelMode(940), 'drawer');
  });
});

// Main's side: a page asks whether its PDF changed, opens it again, and has
// it shown in the Finder, all by id, and only for its own PDFs.

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-desk-')));
after(() => rmSync(dir, { recursive: true, force: true }));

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

function registered() {
  const tokens = new Map<string, string>();
  const reader = new PdfReader({ fork: inProcessWorker });
  const docs = new PdfDocs({
    reader: () => reader,
    resolve: (token) => tokens.get(token) ?? null,
  });
  const revealed: string[] = [];
  const handlers = new Map<
    string,
    (page: PdfPage, ...args: unknown[]) => unknown
  >();
  registerPdfIpc({
    handleFrom: (channel, fn) => {
      handlers.set(channel, fn as never);
    },
    docs,
    secrets: new PdfSecrets(),
    reveal: (file) => revealed.push(file),
  });
  let next = 0;
  const give = (name: string, bytes: Uint8Array) => {
    const file = path.join(dir, `${next}-${name}`);
    writeFileSync(file, bytes);
    const token = `token-${next++}`;
    tokens.set(token, file);
    return { token, file };
  };
  const call = async (channel: string, page: PdfPage, ...args: unknown[]) =>
    handlers.get(channel)!(page, ...args);
  return { call, give, revealed, reader };
}

const openInfo = (opened: unknown) => {
  const answer = opened as PdfOpened;
  assert.equal(answer.state, 'ready', JSON.stringify(answer));
  return (answer as Extract<PdfOpened, { state: 'ready' }>).info;
};

describe('main’s answers about a file', () => {
  test('changed, opened again as the next version, and the same after', async () => {
    const { call, give } = registered();
    const page = new FakePage(1);
    const { token, file } = give('Changing.pdf', await made.text(2));
    const first = openInfo(await call(PDF_IPC.open, page, token));
    assert.equal(await call(PDF_IPC.onDisk, page, first.id), 'same');
    rmSync(file);
    writeFileSync(file, await made.text(5));
    assert.equal(await call(PDF_IPC.onDisk, page, first.id), 'changed');
    const again = openInfo(await call(PDF_IPC.reload, page, first.id));
    assert.equal(again.id, first.id);
    assert.equal(again.version, 2);
    assert.equal(again.pages.length, 5);
    assert.equal(await call(PDF_IPC.onDisk, page, first.id), 'same');
  });

  test('gone: said, and opening it again says why it can’t', async () => {
    const { call, give } = registered();
    const page = new FakePage(1);
    const { token, file } = give('Moving.pdf', await made.text(2));
    const { id } = openInfo(await call(PDF_IPC.open, page, token));
    rmSync(file);
    assert.equal(await call(PDF_IPC.onDisk, page, id), 'gone');
    const answer = (await call(PDF_IPC.reload, page, id)) as PdfOpened;
    assert.equal(answer.state, 'failed');
    assert.equal(answer.state === 'failed' && answer.reason, 'gone');
    await assert.rejects(call(PDF_IPC.onDisk, page, id), PdfError);
  });

  test('shown in the Finder by main, which keeps the path', async () => {
    const { call, give, revealed } = registered();
    const page = new FakePage(1);
    const { token, file } = give('Shown.pdf', await made.text(1));
    const { id } = openInfo(await call(PDF_IPC.open, page, token));
    assert.equal(await call(PDF_IPC.reveal, page, id), null);
    assert.deepEqual(revealed, [file]);
  });

  test('another window’s PDF, or no PDF, is refused without a word of it', async () => {
    const { call, give, revealed } = registered();
    const mine = new FakePage(1);
    const theirs = new FakePage(2);
    const { token, file } = give('Private.pdf', await made.text(1));
    const { id } = openInfo(await call(PDF_IPC.open, mine, token));
    for (const channel of [PDF_IPC.onDisk, PDF_IPC.reload, PDF_IPC.reveal]) {
      for (const asked of [id, 'not an id', 42, null, `${id}/../x`]) {
        await assert.rejects(
          (async () => call(channel, theirs, asked))(),
          (error: unknown) => {
            assert.ok(error instanceof PdfError);
            assert.ok(!error.message.includes(dir));
            assert.ok(!error.message.includes(file));
            return true;
          },
          `${channel} ${String(asked)}`,
        );
      }
    }
    assert.deepEqual(revealed, []);
    // Still open, and still the same, for the window that opened it.
    assert.equal(await call(PDF_IPC.onDisk, mine, id), 'same');
  });

  test('a repaired file says so when it opens', async () => {
    const { call, give } = registered();
    const page = new FakePage(1);
    const { token } = give('Truncated.pdf', await made.truncated());
    const opened = openInfo(await call(PDF_IPC.open, page, token));
    assert.equal(opened.repaired, true);
    assert.equal(
      deskNotices([docFrom('a', { state: 'ready', info: opened })])[0].kind,
      'repaired',
    );
  });

  test('the error said for a PDF not open is plain', () => {
    assert.equal(NOT_OPEN, 'That PDF isn’t open any more.');
  });
});

describe('the bench', () => {
  test('answers the same calls, opening a file again as the next version', async () => {
    const bench = createBench();
    try {
      const opened = (await bench.call('open', [
        'text-3',
      ])) as IpcResult<PdfOpened>;
      assert.ok(opened.ok && opened.value.state === 'ready');
      const { id } = opened.value.info;
      assert.deepEqual(await bench.call('onDisk', [id]), {
        ok: true,
        value: 'same',
      });
      const again = (await bench.call('reload', [id])) as IpcResult<PdfOpened>;
      assert.ok(again.ok && again.value.state === 'ready');
      assert.equal(again.value.info.id, id);
      assert.equal(again.value.info.version, 2);
      assert.deepEqual(await bench.call('reveal', [id]), {
        ok: true,
        value: null,
      });
      assert.equal((await bench.call('onDisk', ['nothing'])).ok, false);
    } finally {
      bench.closeAll();
    }
  });

  test('a locked file opened again stays unlocked', async () => {
    const bench = createBench();
    try {
      const opened = (await bench.call('open', [
        'locked',
      ])) as IpcResult<PdfOpened>;
      assert.ok(opened.ok && opened.value.state === 'locked');
      const { id } = opened.value;
      const unlocked = (await bench.call('unlock', [
        id,
        'Bench Password',
      ])) as IpcResult<PdfOpened>;
      assert.ok(unlocked.ok && unlocked.value.state === 'ready');
      const again = (await bench.call('reload', [id])) as IpcResult<PdfOpened>;
      assert.ok(again.ok && again.value.state === 'ready');
    } finally {
      bench.closeAll();
    }
  });

  test('its stories build, without any list only webpack reads', async () => {
    for (const story of [
      'desk',
      'desk-empty',
      'desk-failed',
      'desk-locked',
      'desk-notices',
      'desk-opening',
      'desk-several',
    ]) {
      const built = await buildStory(story);
      assert.ok(built.has('story.js'), story);
    }
  });
});
