// Delete Pages from end to end: pages marked by a typed range and by clicks,
// the run its page makes of them, and the file the queue saves through the
// real job worker, run in this process over the real engine. Documents and
// passwords are made up.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';

import { PdfJobs, type WorkerHandle, setPdfJobs } from '../../../main/pdf/pool';
import { TICKET_GONE, pdfSecrets } from '../../../main/pdf/secrets';
import { openPdf } from '../../../main/pdf/worker/engine';
import { serveJob } from '../../../main/pdf/worker/serve';
import { pageText } from '../../../main/pdf/worker/text';
import { ToolQueue, type ToolHandler } from '../../../main/tools/queue';
import { localOwner } from 'offlane-core/shared/core/owner';
import { type BoardPage, boardOf } from 'offlane-core/shared/pdf/board';
import { parsePlan } from 'offlane-core/shared/pdf/plan';
import { click, selectWhich } from '../../../shared/pdf/select';
import {
  type ToolJob,
  onlyTickets,
  parseValues,
  summarizeOptions,
  withoutSecrets,
} from 'offlane-core/shared/tools';
import handler from '../../../tools/pdf/delete-pages/handler';
import { options } from 'offlane-core/tools/pdf/delete-pages/options';
import {
  ALL_MARKED,
  NONE_MARKED,
  ONLY_DELETES,
  blankToMark,
  deleteReason,
  markedBy,
  nameFor,
  onlyLeavesOut,
  planOf,
  runOf,
  textOf,
  withMarks,
} from '../../../tools/pdf/delete-pages/work';
import * as made from './documents';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'delete-pages-')));
after(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => setPdfJobs(null));

const LEASE = 'lease-id-0000000000';

/** Every page of a file, as the Board starts with it. */
const pagesOf = (count: number): BoardPage[] =>
  Array.from({ length: count }, (_, page) => ({
    key: `${LEASE}-${page}`,
    doc: LEASE,
    page,
    turn: 0 as const,
    size: [595, 842] as [number, number],
  }));

const plain = (count: number) => ({ count });

describe('what the page makes of its marks', () => {
  test('"1-3, last" and clicks give one plan', () => {
    const board = boardOf(pagesOf(12));
    const typed = markedBy('1-3, last', plain(12));
    assert.deepEqual(typed, { ok: true, pages: [0, 1, 2, 11] });
    // The same pages clicked, in another order, as a click marks on its
    // own Board.
    const clicked = [11, 1, 0, 2].reduce(
      (now, at) =>
        click(now, board.pages[at].key, { meta: true, shift: false }),
      board,
    );
    const text = textOf(clicked, plain(12));
    assert.equal(text, '1-3, 12');
    const back = markedBy(text, plain(12));
    assert.deepEqual(back, typed);
    assert.ok(typed.ok && back.ok);
    const fromTyped = runOf(12, typed.pages, '');
    const fromClicks = runOf(12, back.pages, '');
    assert.ok(fromTyped && fromClicks);
    assert.equal(fromTyped.values.plan, fromClicks.values.plan);
    assert.deepEqual(JSON.parse(fromTyped.values.plan), {
      v: 1,
      parts: [
        {
          name: '',
          pages: [3, 4, 5, 6, 7, 8, 9, 10].map((page) => ['p', 0, page, 0]),
        },
      ],
    });
    // The Board shows the typed range as its choice.
    assert.deepEqual(
      withMarks(board, typed.pages).selected,
      [0, 1, 2, 11].map((at) => board.pages[at].key),
    );
  });

  test('a click on a marked page unmarks it, as on its Board', () => {
    const board = boardOf(pagesOf(4));
    const key = board.pages[2].key;
    const on = click(board, key, { meta: true, shift: false });
    const off = click(on, key, { meta: true, shift: false });
    assert.equal(textOf(on, plain(4)), '3');
    assert.equal(textOf(off, plain(4)), '');
    assert.deepEqual(markedBy('', plain(4)), { ok: true, pages: [] });
  });

  test('marks keep the focus where it was, and change nothing unasked', () => {
    const board = {
      ...boardOf(pagesOf(6)),
      focus: `${LEASE}-4`,
      anchor: `${LEASE}-4`,
    };
    const marked = withMarks(board, [5, 0, 0, 99, -1, 1.5]);
    assert.deepEqual(marked.selected, [`${LEASE}-0`, `${LEASE}-5`]);
    assert.equal(marked.focus, `${LEASE}-4`);
    assert.equal(marked.anchor, `${LEASE}-4`);
    assert.equal(withMarks(marked, [0, 5]), marked);
  });

  test('labels are read first, and "#" names a page by its place', () => {
    const context = { count: 4, labels: ['i', 'ii', '1', '2'] };
    assert.deepEqual(markedBy('i-ii', context), { ok: true, pages: [0, 1] });
    assert.deepEqual(markedBy('1', context), { ok: true, pages: [2] });
    assert.deepEqual(markedBy('#1', context), { ok: true, pages: [0] });
    const board = withMarks(boardOf(pagesOf(4)), [0, 1, 3]);
    assert.equal(markedBy(textOf(board, context), context).ok, true);
    assert.deepEqual(markedBy(textOf(board, context), context), {
      ok: true,
      pages: [0, 1, 3],
    });
  });

  test('the button says why it is off', () => {
    assert.equal(deleteReason(markedBy('', plain(5)), 5), NONE_MARKED);
    assert.equal(deleteReason(markedBy('1-5', plain(5)), 5), ALL_MARKED);
    assert.equal(deleteReason(markedBy('all', plain(5)), 5), ALL_MARKED);
    assert.equal(deleteReason(markedBy('2, 4', plain(5)), 5), '');
    const wrong = markedBy('2, 9', plain(5));
    assert.equal(wrong.ok, false);
    assert.ok(!wrong.ok);
    assert.equal(wrong.message, 'There’s no page 9: the last is 5.');
    assert.equal('2, 9'.slice(wrong.from, wrong.to), '9');
    assert.equal(deleteReason(wrong, 5), wrong.message);
  });

  test('every page marked, or none, makes no run', () => {
    assert.equal(runOf(3, [], ''), null);
    assert.equal(runOf(3, [0, 1, 2], ''), null);
    assert.equal(runOf(0, [], ''), null);
    // Pages past the end are not pages, so mark nothing.
    assert.equal(runOf(3, [7], ''), null);
    const run = runOf(3, [1], '  Mine  ');
    assert.ok(run);
    assert.equal(run.values.name, 'Mine');
  });

  test('what it makes is a plan this tool accepts, and only that', () => {
    const plan = planOf(6, [0, 4]);
    assert.ok(plan);
    assert.equal(onlyLeavesOut(plan), true);
    assert.deepEqual(parsePlan(plan, 1), plan);
    const one = (pages: unknown[]) => ({
      v: 1 as const,
      parts: [{ name: '', pages: pages as never }],
    });
    // Moved, duplicated, turned, blank, another file's, or none.
    for (const pages of [
      [
        ['p', 0, 1, 0],
        ['p', 0, 0, 0],
      ],
      [
        ['p', 0, 1, 0],
        ['p', 0, 1, 0],
      ],
      [['p', 0, 1, 90]],
      [['b', 595, 842]],
      [['p', 1, 0, 0]],
      [],
    ]) {
      assert.equal(onlyLeavesOut(one(pages)), false, JSON.stringify(pages));
    }
    assert.equal(
      onlyLeavesOut({
        v: 1,
        parts: [
          { name: 'a', pages: [['p', 0, 0, 0]] },
          { name: 'b', pages: [['p', 0, 1, 0]] },
        ],
      }),
      false,
    );
  });

  test('blank pages are offered once, and only those not marked', () => {
    assert.deepEqual(blankToMark([4, 1, 3, 1], [3]), [1, 4]);
    assert.deepEqual(blankToMark([1], [1]), []);
    assert.deepEqual(blankToMark([], [0]), []);
  });

  test('marking odd pages from the menu writes the range', () => {
    const board = boardOf(pagesOf(5));
    assert.equal(textOf(selectWhich(board, 'odd'), plain(5)), '1, 3, 5');
  });

  test('names after the file, and its password is never kept', () => {
    assert.equal(nameFor('Lease.pdf'), 'Lease-pages-deleted');
    assert.equal(nameFor(undefined), 'PDF-pages-deleted');
    const values = parseValues(options, {
      plan: '{"v":1}',
      name: 'Mine',
      password: 'made-up password',
    });
    assert.equal(onlyTickets(options, values).password, '');
    assert.deepEqual(summarizeOptions(options, values), ['Mine']);
    assert.equal('password' in withoutSecrets(options, values), false);
  });
});

/** A worker whose code runs in this process, every message copied as it
 *  would be between processes. */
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

/** The real job runner, in this process. */
function useWorker() {
  const runner = new PdfJobs({ fork: inProcess });
  setPdfJobs({ run: (job, jobOptions) => runner.run(job, jobOptions) });
}

let places = 0;
/** A file saved in a folder of its own, and an empty folder to save in. */
function setup(name: string, bytes: Uint8Array) {
  const at = path.join(root, `case-${places++}`);
  const save = path.join(at, 'save');
  mkdirSync(save, { recursive: true });
  const input = path.join(at, name);
  writeFileSync(input, bytes);
  return { save, input };
}

/** The job's end, however it ends. */
function ended(queue: ToolQueue, id: string): Promise<ToolJob> {
  return new Promise((resolve) => {
    const look = (job: ToolJob) => {
      if (job.id !== id) return;
      if (['done', 'failed', 'cancelled'].includes(job.status)) {
        queue.off('job-updated', look);
        resolve(job);
      }
    };
    queue.on('job-updated', look);
  });
}

/** Runs the tool on `file` with `values`, saving in `save`. */
async function runTool(
  file: string,
  save: string,
  values: Record<string, unknown>,
) {
  const queue = new ToolQueue({
    handlers: new Map([['delete-pages', handler as ToolHandler]]),
    getFfmpeg: () => null,
    getOutputDir: () => save,
  });
  const jobs = queue.run('delete-pages', { files: [file], links: [], values });
  assert.equal(jobs.length, 1);
  return ended(queue, jobs[0].id);
}

/** Each page's words, of a saved file. */
async function wordsOf(file: string, password = '') {
  const document = await openPdf(readFileSync(file));
  if (document.needsPassword()) {
    assert.ok(document.authenticatePassword(password));
  }
  const pdf = document.asPDF();
  assert.ok(pdf);
  return Array.from({ length: pdf.countPages() }, (_, i) =>
    pdf.loadPage(i).toStructuredText('').asText().trim(),
  );
}

const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

describe('saving through the queue', () => {
  test('the pages marked are gone, the rest kept in order', async () => {
    useWorker();
    const { save, input } = setup('Lease.pdf', await made.text(8));
    const before = hash(input);
    const marked = markedBy('1-3, last', plain(8));
    assert.ok(marked.ok);
    const run = runOf(8, marked.pages, '');
    assert.ok(run);
    const done = await runTool(input, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(readdirSync(save), ['Lease-pages-deleted.pdf']);
    assert.deepEqual(
      await wordsOf(path.join(save, 'Lease-pages-deleted.pdf')),
      [4, 5, 6, 7].map((page) => made.pageWords(page)),
    );
    assert.equal(hash(input), before);
  });

  test('pages found to look blank, marked, are what goes', async () => {
    useWorker();
    const bytes = await made.blankPages();
    const { save, input } = setup('Blank Pages.pdf', bytes);
    // Looked at as the page asks the reader, one page at a time.
    const document = await openPdf(bytes);
    const blank: number[] = [];
    for (let page = 0; page < document.countPages(); page++) {
      if ((await pageText(document, page)).blank) blank.push(page);
    }
    assert.deepEqual(blank, made.blankAt);
    const run = runOf(5, blankToMark(blank, []), 'Without blanks');
    assert.ok(run);
    const done = await runTool(input, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(await wordsOf(path.join(save, 'Without blanks.pdf')), [
      made.pageWords(1),
      made.pageWords(3),
    ]);
  });

  test('a locked file stays locked, with the same password', async () => {
    useWorker();
    const password = 'made-up, “quoted” é';
    const { save, input } = setup('Locked.pdf', await made.locked(password));
    const count = (await wordsOf(input, password)).length;
    const run = runOf(count, [0], '');
    assert.ok(run);
    const secrets = pdfSecrets();
    const ticket = secrets.ticketForFiles(localOwner(7), [
      { path: input, password },
    ]);
    assert.ok(secrets.claim(localOwner(7), ticket));
    const done = await runTool(input, save, {
      ...run.values,
      password: ticket,
    });
    assert.equal(done.status, 'done', done.error ?? '');
    assert.ok(!JSON.stringify(done).includes(password));
    assert.deepEqual(
      await wordsOf(path.join(save, 'Locked-pages-deleted.pdf'), password),
      [made.pageWords(2)],
    );
    const again = await runTool(input, save, {
      ...run.values,
      password: ticket,
    });
    assert.equal(again.status, 'failed');
    assert.equal(again.error, TICKET_GONE);
  });

  test('a plan that moves, turns or adds pages is refused', async () => {
    useWorker();
    const { save, input } = setup('Lease.pdf', await made.text(3));
    const planText = (pages: unknown[]) =>
      JSON.stringify({ v: 1, parts: [{ name: '', pages }] });
    for (const pages of [
      [
        ['p', 0, 2, 0],
        ['p', 0, 0, 0],
      ],
      [['p', 0, 0, 180]],
      [
        ['p', 0, 0, 0],
        ['b', 595, 842],
      ],
    ]) {
      const done = await runTool(input, save, {
        plan: planText(pages),
        name: '',
      });
      assert.equal(done.status, 'failed', JSON.stringify(pages));
      assert.equal(done.error, ONLY_DELETES);
    }
    // A page of a second file, or past the end, never reaches the worker
    // either.
    for (const pages of [[['p', 1, 0, 0]], [['p', 0, 9, 0]]]) {
      const done = await runTool(input, save, {
        plan: planText(pages),
        name: '',
      });
      assert.equal(done.status, 'failed', JSON.stringify(pages));
    }
    assert.deepEqual(readdirSync(save), []);
  });
});
