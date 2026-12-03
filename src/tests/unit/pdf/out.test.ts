// Pages taken out of a PDF screen as a PDF of their own: which pages the
// page asks for and what the file is called; main's check of what a page
// sends; and the file made for real by the job worker in this process,
// dragged or copied, refused when it can't be, and swept after a day.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { truncate } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import type { OpenDoc } from '../../../main/pdf/docs';
import { type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import { CANCELLED, PdfError } from '../../../main/pdf/messages';
import {
  OUT_KEPT_MS,
  OUT_NOT_OPEN,
  OUT_REFUSED,
  type OutDeps,
  PdfOut,
  readOutPages,
} from '../../../main/pdf/out';
import {
  type JobOptions,
  PdfJobs,
  type PdfJobRunner,
  type WorkerHandle,
} from '../../../main/pdf/pool';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { openPdf } from '../../../main/pdf/worker/engine';
import { serveJob } from '../../../main/pdf/worker/serve';
import {
  LOCAL_CONNECTION,
  localOwner,
  type OwnerKey,
  ownerKey,
} from '../../../shared/core/owner';
import { boardOf } from '../../../shared/pdf/board';
import type { PdfJob } from '../../../shared/pdf/jobs';
import {
  OUT_MAX_BYTES,
  OUT_MAX_PAGES,
  type OutPage,
  TOO_BIG_OUT,
  TOO_MANY_OUT,
  anyFromPdf,
  copiedWords,
  outName,
  outPages,
  outsideWindow,
} from '../../../shared/pdf/out';
import { PDF_IPC } from '../../../shared/pdf/types';
import * as made from './documents';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'pages-out-')));
after(() => rmSync(root, { recursive: true, force: true }));

const ID = 'aaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbb';
const LOCKED = 'cccccccccccccccc';

const page = (doc: string | null, at: number, turn = 0): OutPage => ({
  doc,
  page: at,
  turn: turn as OutPage['turn'],
  size: [595, 842],
});

describe('the pages asked for', () => {
  const board = {
    ...boardOf([
      { key: 'a', doc: ID, page: 0, turn: 0, size: [595, 842] },
      { key: 'b', doc: null, page: 0, turn: 90, size: [595, 842] },
      { key: 'c', doc: ID, page: 2, turn: 180, size: [842, 595] },
    ]),
  };

  test('are in the Board’s order, each once, whatever order they were chosen in', () => {
    assert.deepEqual(outPages(board, ['c', 'a', 'c']), [
      { doc: ID, page: 0, turn: 0, size: [595, 842] },
      { doc: ID, page: 2, turn: 180, size: [842, 595] },
    ]);
  });

  test('take blank pages too, and none that aren’t there', () => {
    assert.equal(outPages(board, ['b', 'gone']).length, 1);
    assert.deepEqual(outPages(board, ['gone']), []);
  });

  test('copies of the sizes, so changing them leaves the Board alone', () => {
    const [first] = outPages(board, ['a']);
    first.size[0] = 1;
    assert.equal(board.pages[0].size[0], 595);
  });
});

describe('a file’s name', () => {
  test('one page, a run, and pages apart', () => {
    assert.equal(outName('Lease', [page(ID, 2)]), 'Lease, page 3');
    assert.equal(
      outName('Lease', [page(ID, 2), page(ID, 3), page(ID, 4)]),
      'Lease, pages 3-5',
    );
    assert.equal(
      outName('Lease', [page(ID, 0), page(ID, 4)]),
      'Lease, 2 pages',
    );
  });

  test('pages from two PDFs, or a blank among them, are counted', () => {
    assert.equal(
      outName('Lease', [page(ID, 0), page(OTHER, 1)]),
      'Lease, 2 pages',
    );
    assert.equal(
      outName('Lease', [page(ID, 0), page(null, 0)]),
      'Lease, 2 pages',
    );
  });

  test('blank pages alone are counted, and aren’t from a PDF', () => {
    assert.equal(outName('Lease', [page(null, 0)]), 'Lease, 1 page');
    assert.equal(anyFromPdf([page(null, 0), page(null, 0)]), false);
    assert.equal(anyFromPdf([page(null, 0), page(ID, 0)]), true);
  });
});

describe('words and places', () => {
  test('what a copy says', () => {
    assert.match(copiedWords(1), /^Copied the page as a PDF\./);
    assert.match(copiedWords(3), /^Copied 3 pages as a PDF\./);
  });

  test('outside the window is past any of its edges', () => {
    const size = { width: 800, height: 600 };
    assert.equal(outsideWindow({ x: 0, y: 0 }, size), false);
    assert.equal(outsideWindow({ x: 799, y: 599 }, size), false);
    assert.equal(outsideWindow({ x: -1, y: 10 }, size), true);
    assert.equal(outsideWindow({ x: 10, y: -1 }, size), true);
    assert.equal(outsideWindow({ x: 800, y: 10 }, size), true);
    assert.equal(outsideWindow({ x: 10, y: 600 }, size), true);
  });

  test('the limits say what they are', () => {
    assert.match(TOO_MANY_OUT, new RegExp(`Up to ${OUT_MAX_PAGES} pages`));
    assert.equal(OUT_MAX_BYTES, 20 * 1024 * 1024);
    assert.match(TOO_BIG_OUT, /20 MB/);
  });
});

describe('what a page sends, checked by main', () => {
  test('pages of open PDFs and blank pages are taken, built afresh', () => {
    const sent = [
      { doc: ID, page: 1, turn: 90, size: [1, 1], extra: 'x' },
      { doc: null, page: 7, turn: 0, size: [300, 400] },
    ];
    assert.deepEqual(readOutPages(sent), [
      { doc: ID, page: 1, turn: 90, size: [3, 3] },
      { doc: null, page: 0, turn: 0, size: [300, 400] },
    ]);
  });

  test('more than can be taken out is said to be', () => {
    const many = Array.from({ length: OUT_MAX_PAGES + 1 }, (_, at) =>
      page(ID, at),
    );
    assert.equal(readOutPages(many), 'too-many');
    assert.equal(readOutPages(many.slice(1))?.length, OUT_MAX_PAGES);
  });

  test('anything else is refused', () => {
    const throwing = new Proxy(
      {},
      {
        get() {
          throw new Error('no');
        },
      },
    );
    for (const [at, sent] of [
      null,
      'pages',
      [],
      {},
      [null],
      [throwing],
      [{ ...page(ID, 0), doc: '../etc/passwd' }],
      [{ ...page(ID, 0), doc: 'short' }],
      [{ ...page(ID, 0), page: -1 }],
      [{ ...page(ID, 0), page: 1.5 }],
      [{ ...page(ID, 0), page: '1' }],
      [{ ...page(ID, 0), turn: 45 }],
      [{ ...page(null, 0), size: [2, 400] }],
      [{ ...page(null, 0), size: [400, 1e9] }],
      [{ ...page(null, 0), size: [400, Number.NaN] }],
      [{ ...page(null, 0), size: [400] }],
      [{ ...page(null, 0), size: 'A4' }],
    ].entries()) {
      assert.equal(readOutPages(sent), null, `case ${at}`);
    }
  });
});

/** The job worker, in this process, as compressLook's tests run it. */
function inProcess(): WorkerHandle {
  const events = new EventEmitter();
  const take = serveJob((message) =>
    setImmediate(() => events.emit('message', structuredClone(message))),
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

const realJobs = new PdfJobs({ fork: inProcess });

let folders = 0;
/** A PdfOut over the files given, each with its id, for the window 1. */
function setUp(
  files: Record<string, { file: string; pages: number; password?: string }>,
  extra: Partial<OutDeps> = {},
) {
  const dir = path.join(root, `out-${++folders}`);
  const copied: string[] = [];
  const dragged: string[] = [];
  let held = true;
  const out = new PdfOut({
    docs: () => ({
      find: (owner, id) => {
        const found = owner === localOwner(1) ? files[id as string] : undefined;
        if (!found) return null;
        const doc: OpenDoc = {
          path: found.file,
          token: 't',
          version: 1,
          locked: id === LOCKED,
          pages: found.pages,
        };
        return doc;
      },
    }),
    passwordOf: (owner, id) =>
      owner === localOwner(1) ? (files[id]?.password ?? null) : null,
    jobs: () => realJobs,
    dir,
    drag: async (_owner, file) => {
      if (!held) return false;
      dragged.push(file);
      return true;
    },
    copy: async (file) => {
      copied.push(file);
    },
    ...extra,
  });
  return {
    out,
    dir,
    copied,
    dragged,
    letGo: () => {
      held = false;
    },
  };
}

const write = (name: string, bytes: Uint8Array) => {
  const file = path.join(root, name);
  writeFileSync(file, bytes);
  return file;
};
/** One PDF of one page, for tests about what happens around the file. */
let plain: string | null = null;
const onePage = async () => {
  plain ??= write('Plain.pdf', await made.text(1));
  return { [ID]: { file: plain, pages: 1 } };
};

const hashOf = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

async function wordsOf(file: string) {
  const pdf = await openPdf(readFileSync(file));
  const words: string[] = [];
  for (let at = 0; at < pdf.countPages(); at++) {
    words.push(pdf.loadPage(at).toStructuredText('').asText().trim());
  }
  return words;
}

describe('pages taken out, made for real', () => {
  test('copied: a PDF of those pages, in order, named after its PDF', async () => {
    const file = write('Lease.pdf', await made.text(6));
    const before = hashOf(file);
    const { out, copied } = setUp({ [ID]: { file, pages: 6 } });
    const done = await out.out(
      localOwner(1),
      [page(ID, 1), page(ID, 2), page(ID, 3)],
      'copy',
    );
    assert.equal(done, 'copied');
    assert.equal(copied.length, 1);
    assert.equal(path.basename(copied[0]), 'Lease, pages 2-4.pdf');
    assert.deepEqual(await wordsOf(copied[0]), ['Page 2', 'Page 3', 'Page 4']);
    // The person's own file is only read.
    assert.equal(hashOf(file), before);
    assert.equal(out.busy, 0);
  });

  test('pages of two PDFs, a turn and a blank page between', async () => {
    const one = write('One.pdf', await made.text(3));
    const two = write('Two.pdf', await made.text(2));
    const { out, copied } = setUp({
      [ID]: { file: one, pages: 3 },
      [OTHER]: { file: two, pages: 2 },
    });
    await out.out(
      localOwner(1),
      [page(ID, 2), page(null, 0, 90), page(OTHER, 0, 90)],
      'copy',
    );
    assert.equal(path.basename(copied[0]), 'One, 3 pages.pdf');
    const pdf = await openPdf(readFileSync(copied[0]));
    assert.equal(pdf.countPages(), 3);
    assert.equal(
      pdf.loadPage(0).toStructuredText('').asText().trim(),
      'Page 3',
    );
    assert.equal(
      pdf.loadPage(2).toStructuredText('').asText().trim(),
      'Page 1',
    );
    // Both turned: the blank page by its sides changing, the other by its
    // turn; A4 standing becomes A4 lying down.
    for (const at of [1, 2]) {
      const [x0, y0, x1, y1] = pdf.loadPage(at).getBounds();
      assert.ok(x1 - x0 > y1 - y0, `page ${at + 1} lies on its side`);
    }
  });

  test('a PDF opened with its password gives its pages', async () => {
    const file = write('Locked.pdf', await made.locked('made-up 1'));
    const { out, copied } = setUp({
      [ID]: { file, pages: 1, password: 'made-up 1' },
    });
    assert.equal(await out.out(localOwner(1), [page(ID, 0)], 'copy'), 'copied');
    assert.equal((await openPdf(readFileSync(copied[0]))).countPages(), 1);
  });

  test('dragged: kept for the drop; let go of first: nothing is left', async () => {
    const file = write('Drag.pdf', await made.text(2));
    const { out, dir, dragged, letGo } = setUp({ [ID]: { file, pages: 2 } });
    assert.equal(
      await out.out(localOwner(1), [page(ID, 0)], 'drag'),
      'started',
    );
    assert.equal(path.basename(dragged[0]), 'Drag, page 1.pdf');
    assert.ok(existsSync(dragged[0]));
    letGo();
    assert.equal(await out.out(localOwner(1), [page(ID, 1)], 'drag'), 'let-go');
    // Only the first drag's folder is there.
    assert.deepEqual(readdirSync(dir), [
      path.basename(path.dirname(dragged[0])),
    ]);
  });

  test('a name that would be a folder part is made safe', async () => {
    const file = write('a:b.pdf', await made.text(1));
    const { out, copied } = setUp({ [ID]: { file, pages: 1 } });
    await out.out(localOwner(1), [page(ID, 0)], 'copy');
    assert.equal(path.basename(copied[0]), 'a-b, page 1.pdf');
  });
});

describe('pages that can’t be taken out', () => {
  test('of a PDF the window doesn’t have open, or locked, or past its end', async () => {
    const file = write('Mine.pdf', await made.text(2));
    const { out, dir } = setUp({
      [ID]: { file, pages: 2 },
      [LOCKED]: { file, pages: 2 },
    });
    for (const [owner, pages] of [
      [2, [page(ID, 0)]],
      [1, [page(OTHER, 0)]],
      [1, [page(LOCKED, 0)]],
      [1, [page(ID, 2)]],
    ] as const) {
      await assert.rejects(
        out.out(localOwner(owner), pages, 'copy'),
        (error: Error) =>
          error instanceof PdfError && error.message === OUT_NOT_OPEN,
      );
    }
    // The same page number on another connection is another owner.
    await assert.rejects(
      out.out(ownerKey('c7', 1), [page(ID, 0)], 'copy'),
      (error: Error) =>
        error instanceof PdfError && error.message === OUT_NOT_OPEN,
    );
    assert.equal(existsSync(dir), false, 'nothing was made');
  });

  test('too many, a bad list, or a way out that isn’t one', async () => {
    const { out } = setUp({});
    const many = Array.from({ length: OUT_MAX_PAGES + 1 }, () => page(null, 0));
    await assert.rejects(out.out(localOwner(1), many, 'copy'), {
      message: TOO_MANY_OUT,
    });
    await assert.rejects(out.out(localOwner(1), 'all', 'copy'), {
      message: OUT_REFUSED,
    });
    await assert.rejects(out.out(localOwner(1), [page(null, 0)], 'print'), {
      message: OUT_REFUSED,
    });
    // Blank pages alone have nothing on them to take out.
    await assert.rejects(
      out.out(localOwner(1), [page(null, 0), page(null, 0)], 'copy'),
      {
        message: OUT_REFUSED,
      },
    );
  });

  test('a file over 20 MB is refused and removed', async () => {
    const big: PdfJobRunner = {
      run: async (_job: PdfJob, { dir }: JobOptions) => {
        const file = path.join(dir, 'Big.pdf');
        writeFileSync(file, '');
        await truncate(file, OUT_MAX_BYTES + 1);
        return { files: [file] };
      },
    };
    const { out, dir, copied } = setUp(await onePage(), { jobs: () => big });
    await assert.rejects(out.out(localOwner(1), [page(ID, 0)], 'copy'), {
      message: TOO_BIG_OUT,
    });
    assert.deepEqual(copied, []);
    assert.deepEqual(readdirSync(dir), []);
  });

  test('a job that says it made a file elsewhere is not believed', async () => {
    const elsewhere: PdfJobRunner = {
      run: async () => ({ files: [path.join(root, 'Lease.pdf')] }),
    };
    const { out, copied } = setUp(await onePage(), { jobs: () => elsewhere });
    await assert.rejects(out.out(localOwner(1), [page(ID, 0)], 'copy'));
    assert.deepEqual(copied, []);
  });
});

/** A runner whose jobs wait until stopped. */
function waiting(): PdfJobRunner & { started: number } {
  const runner = {
    started: 0,
    run: (_job: PdfJob, { signal }: JobOptions) => {
      runner.started += 1;
      return new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(new PdfError(CANCELLED)));
      });
    },
  };
  return runner;
}

describe('one at a time', () => {
  test('asking again stops what the window was making', async () => {
    const runner = waiting();
    const { out, dir } = setUp(await onePage(), { jobs: () => runner });
    const first = out.out(localOwner(1), [page(ID, 0)], 'drag');
    const firstEnds = assert.rejects(first, { message: CANCELLED });
    // Waits until the first job has started.
    while (runner.started < 1) await new Promise((go) => setImmediate(go));
    const second = out.out(localOwner(1), [page(ID, 0)], 'drag');
    await firstEnds;
    while (runner.started < 2) await new Promise((go) => setImmediate(go));
    out.dropOwner(localOwner(1));
    await assert.rejects(second, { message: CANCELLED });
    assert.equal(out.busy, 0);
    assert.deepEqual(readdirSync(dir), [], 'their folders are gone');
  });

  test('a connection closing stops what its pages were making, and only those', async () => {
    const runner = waiting();
    const { out, dir } = setUp(await onePage(), { jobs: () => runner });
    const making = out.out(localOwner(1), [page(ID, 0)], 'drag');
    const stopped = assert.rejects(making, { message: CANCELLED });
    while (runner.started < 1) await new Promise((go) => setImmediate(go));
    // Another connection, even one whose name starts the same, leaves it.
    out.forgetConnection('loc');
    out.forgetConnection('c7');
    assert.equal(out.busy, 1);
    out.forgetConnection(LOCAL_CONNECTION);
    await stopped;
    assert.equal(out.busy, 0);
    assert.deepEqual(readdirSync(dir), [], 'its folder is gone');
  });
});

describe('kept a day', () => {
  test('older folders go when more is taken out; newer ones stay', async () => {
    const now = Date.now();
    const { out, dir } = setUp(await onePage(), { now: () => now });
    const old = path.join(dir, 'old');
    const fresh = path.join(dir, 'fresh');
    mkdirSync(old, { recursive: true });
    mkdirSync(fresh);
    writeFileSync(path.join(old, 'Old.pdf'), 'x');
    const then = (now - OUT_KEPT_MS - 60_000) / 1000;
    utimesSync(old, then, then);
    await out.out(localOwner(1), [page(ID, 0)], 'copy');
    const left = readdirSync(dir);
    assert.ok(!left.includes('old'));
    assert.ok(left.includes('fresh'));
    assert.equal(left.length, 2);
    assert.ok(statSync(fresh).isDirectory());
  });

  test('a sweep with nothing taken out yet does nothing', async () => {
    const { out, dir } = setUp({});
    await out.sweep();
    assert.equal(existsSync(dir), false);
  });
});

describe('over IPC', () => {
  test('a page takes out its own pages; its going stops what it was making', async () => {
    const handlers = new Map<
      string,
      (page: PdfPage, ...args: unknown[]) => unknown
    >();
    const asked: unknown[][] = [];
    const dropped: OwnerKey[] = [];
    const events = new EventEmitter();
    const sender = Object.assign(events, { id: 7 }) as unknown as PdfPage;
    registerPdfIpc({
      handleFrom: (channel, fn) => void handlers.set(channel, fn as never),
      docs: { closeAll: () => {} } as never,
      secrets: new PdfSecrets(),
      out: {
        out: async (...args: unknown[]) => {
          asked.push(args);
          return 'copied';
        },
        dropOwner: (owner) => void dropped.push(owner),
        forgetConnection: () => {},
      },
    });
    const sent = [page(null, 0)];
    assert.equal(
      await handlers.get(PDF_IPC.pagesOut)!(sender, sent, 'copy'),
      'copied',
    );
    assert.deepEqual(asked, [[localOwner(7), sent, 'copy']]);
    events.emit('destroyed');
    assert.deepEqual(dropped, [localOwner(7)]);
  });
});
