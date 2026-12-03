// Extract Pages from end to end: pages marked by a typed range and by
// clicks, in page order or the order marked, the run its page makes of
// them, and the files the queue saves through the real job worker, run in
// this process over the real engine. Documents and passwords are made up.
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
import { ToolQueue, type ToolHandler } from '../../../main/tools/queue';
import { localOwner } from 'offlane-core/shared/core/owner';
import { type BoardPage, boardOf } from 'offlane-core/shared/pdf/board';
import {
  markedBy,
  markedPlaces,
  orderedRangeText,
  textOf,
  withMarks,
} from 'offlane-core/shared/pdf/marking';
import { MAX_PLAN_PARTS, parsePlan } from 'offlane-core/shared/pdf/plan';
import { parseRanges } from 'offlane-core/shared/pdf/ranges';
import { click, selectWhich } from '../../../shared/pdf/select';
import {
  onlyTickets,
  parseValues,
  summarizeOptions,
  type ToolJob,
  withoutSecrets,
} from 'offlane-core/shared/tools';
import { MAX_PLAN_BYTES } from 'offlane-core/shared/tools';
import handler from '../../../tools/pdf/extract-pages/handler';
import { options } from 'offlane-core/tools/pdf/extract-pages/options';
import {
  type ExtractChoice,
  FIRST_CHOICE,
  NONE_MARKED,
  ONLY_TAKES,
  TOO_MANY,
  choiceFrom,
  extractReason,
  filesMade,
  nameFor,
  numbersOf,
  onlyTakesOut,
  pageName,
  planOf,
  restOf,
  runOf,
} from '../../../tools/pdf/extract-pages/work';
import * as made from './documents';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'extract-pages-')));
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

/** Clicks on the Board's pages at these places, as its marking does. */
const clicked = (count: number, places: number[]) => {
  const board = boardOf(pagesOf(count));
  return places.reduce(
    (now, at) => click(now, board.pages[at].key, { meta: true, shift: false }),
    board,
  );
};

const choice = (change: Partial<ExtractChoice> = {}): ExtractChoice => ({
  ...FIRST_CHOICE,
  ...change,
});

const source = (count: number, name = '', labels?: string[]) => ({
  count,
  labels,
  file: 'Lease.pdf',
  name,
});

/** The pages of each part of a plan, from 0. */
const partsOf = (plan: ReturnType<typeof planOf>) =>
  plan?.parts.map((part) => part.pages.map((page) => page[2])) ?? [];

describe('marking in the order marked', () => {
  test('clicks and the range keep the order they were made in', () => {
    const board = clicked(12, [7, 1, 2, 11]);
    assert.deepEqual(markedPlaces(board), [7, 1, 2, 11]);
    const text = textOf(board, plain(12), true);
    assert.equal(text, '8, 2-3, 12');
    assert.deepEqual(markedBy(text, plain(12), true), {
      ok: true,
      pages: [7, 1, 2, 11],
    });
    // Lowest first, as Delete Pages keeps them.
    assert.equal(textOf(board, plain(12)), '2-3, 8, 12');
    assert.deepEqual(markedBy(text, plain(12)), {
      ok: true,
      pages: [1, 2, 7, 11],
    });
  });

  test('a typed range is shown as clicked, and a click goes after it', () => {
    const typed = markedBy('5, 1-2', plain(6), true);
    assert.ok(typed.ok);
    const shown = withMarks(boardOf(pagesOf(6)), typed.pages, true);
    assert.deepEqual(
      shown.selected,
      [4, 0, 1].map((at) => `${LEASE}-${at}`),
    );
    const more = click(shown, `${LEASE}-3`, { meta: true, shift: false });
    assert.equal(textOf(more, plain(6), true), '5, 1-2, 4');
    // Clicking a marked page unmarks it, wherever it was in the order.
    const less = click(more, `${LEASE}-0`, { meta: true, shift: false });
    assert.equal(textOf(less, plain(6), true), '5, 2, 4');
    // The same marks, in the same order, change nothing.
    assert.equal(withMarks(shown, [4, 0, 1], true), shown);
  });

  test('a run of pages backwards is written page by page', () => {
    assert.equal(orderedRangeText([4, 3, 2], plain(6)), '5, 4, 3');
    assert.equal(orderedRangeText([0, 1, 2, 5, 3, 4], plain(6)), '1-3, 6, 4-5');
    assert.equal(orderedRangeText([], plain(6)), '');
    // What isn't a page, or is one twice, is left out.
    assert.equal(orderedRangeText([9, -1, 1.5, 2, 2], plain(6)), '3');
  });

  test('labels read back to the same pages, in the same order', () => {
    const context = { count: 4, labels: made.labels };
    const text = orderedRangeText([3, 0, 1], context);
    assert.equal(text, '2, i-ii');
    assert.deepEqual(markedBy(text, context, true), {
      ok: true,
      pages: [3, 0, 1],
    });
  });

  test('any order of any pages reads back as it was', () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    const contexts = [
      plain(30),
      { count: 6, labels: ['i', 'ii', '1', '2', '3', 'A-1'] },
      // Labels that look like other pages' numbers, as a hostile PDF's may.
      { count: 5, labels: ['3', '1', 'last', '2-3', '5'] },
    ];
    for (let round = 0; round < 300; round++) {
      const context = contexts[round % contexts.length];
      const pages = [
        ...new Set(
          Array.from({ length: next() % 8 }, () => next() % context.count),
        ),
      ];
      const text = orderedRangeText(pages, context);
      const read = parseRanges(text, context);
      assert.ok(read.ok, text);
      assert.deepEqual(read.pages, pages, `${JSON.stringify(pages)} ${text}`);
    }
  });

  test('marking odd pages from the menu writes them in order', () => {
    const board = selectWhich(boardOf(pagesOf(5)), 'odd');
    assert.equal(textOf(board, plain(5), true), '1, 3, 5');
  });
});

describe('what the page makes of its marks', () => {
  test('page order by default, or the order marked', () => {
    assert.deepEqual(partsOf(planOf(source(8), [5, 1, 3], choice())), [
      [1, 3, 5],
    ]);
    assert.deepEqual(
      partsOf(planOf(source(8), [5, 1, 3], choice({ order: 'marked' }))),
      [[5, 1, 3]],
    );
    const numbers = numbersOf([5, 1, 3], 'page');
    assert.deepEqual(
      [...numbers],
      [
        [1, 1],
        [3, 2],
        [5, 3],
      ],
    );
    assert.deepEqual(
      [...numbersOf([5, 1, 3], 'marked')],
      [
        [5, 1],
        [1, 2],
        [3, 3],
      ],
    );
  });

  test('"8, 2-3" typed and the same clicks give one plan', () => {
    const typed = markedBy('8, 2-3', plain(9), true);
    assert.ok(typed.ok);
    const board = clicked(9, [7, 1, 2]);
    const fromClicks = markedBy(textOf(board, plain(9), true), plain(9), true);
    assert.ok(fromClicks.ok);
    for (const order of ['page', 'marked'] as const) {
      const a = runOf(source(9), typed.pages, choice({ order }));
      const b = runOf(source(9), fromClicks.pages, choice({ order }));
      assert.ok(a && b);
      assert.equal(a.values.plan, b.values.plan);
    }
  });

  test('one PDF is named as typed, or after the file', () => {
    const plan = planOf(source(4), [2], choice());
    assert.equal(plan?.parts[0].name, 'Lease-extracted');
    assert.equal(
      planOf(source(4, '  Chapter 2  '), [2], choice())?.parts[0].name,
      'Chapter 2',
    );
    assert.equal(nameFor('Lease.PDF'), 'Lease-extracted');
    assert.equal(nameFor(undefined), 'PDF-extracted');
  });

  test('separate PDFs are named by the number under each page', () => {
    // Each is one page, so they go in page order, whatever the order
    // chosen for one PDF.
    const plan = planOf(
      source(4, '', made.labels),
      [3, 0],
      choice({ into: 'separate', order: 'marked' }),
    );
    assert.deepEqual(partsOf(plan), [[0], [3]]);
    assert.deepEqual(
      plan?.parts.map((part) => part.name),
      ['Lease page i', 'Lease page 2'],
    );
    const typed = planOf(source(4, 'Form'), [1], choice({ into: 'separate' }));
    assert.equal(typed?.parts[0].name, 'Form page 2');
  });

  test('a hostile label makes a safe, short name', () => {
    const labels = [
      '../../etc/passwd',
      '‮fdp.exe',
      'x'.repeat(5000),
      '   ',
      ':/.',
    ];
    for (let at = 0; at < labels.length; at++) {
      const name = pageName('Lease', at, labels);
      assert.ok(!name.includes('/'), name);
      assert.ok(!/\p{Cf}/u.test(name), name);
      assert.ok(new TextEncoder().encode(name).length <= 120, name);
      assert.ok(name.startsWith('Lease page '), name);
    }
    assert.equal(pageName('Lease', 3, labels), 'Lease page 4');
  });

  test('the copy without them holds the rest, in order', () => {
    const plan = planOf(source(6), [4, 1], choice({ rest: true }));
    assert.deepEqual(partsOf(plan), [
      [1, 4],
      [0, 2, 3, 5],
    ]);
    assert.equal(plan?.parts[1].name, 'Lease-remaining');
    const separate = planOf(
      source(6),
      [4, 1],
      choice({ rest: true, into: 'separate' }),
    );
    assert.deepEqual(partsOf(separate), [[1], [4], [0, 2, 3, 5]]);
    // With every page taken there is nothing left for a copy.
    const all = planOf(source(3), [0, 1, 2], choice({ rest: true }));
    assert.deepEqual(partsOf(all), [[0, 1, 2]]);
    assert.equal(filesMade(3, [0, 1, 2], choice({ rest: true })), 1);
    assert.deepEqual(restOf(3, [0, 1, 2]), []);
    assert.equal(filesMade(6, [4, 1], choice({ rest: true })), 2);
    assert.equal(filesMade(6, [], choice({ rest: true })), 0);
  });

  test('every page may be taken; none, or none in the PDF, makes no run', () => {
    assert.ok(runOf(source(3), [0, 1, 2], choice()));
    assert.equal(runOf(source(3), [], choice()), null);
    assert.equal(runOf(source(0), [], choice()), null);
    assert.equal(runOf(source(3), [7, -1, 0.5], choice()), null);
    const run = runOf(source(3, '  Mine  '), [1], choice());
    assert.ok(run);
    assert.equal(run.values.name, 'Mine');
    assert.equal(run.files, 1);
  });

  test('the button says why it is off', () => {
    assert.equal(
      extractReason(markedBy('', plain(5)), 5, choice()),
      NONE_MARKED,
    );
    assert.equal(extractReason(markedBy('1-5', plain(5)), 5, choice()), '');
    const wrong = markedBy('2, 9', plain(5), true);
    assert.ok(!wrong.ok);
    assert.equal(extractReason(wrong, 5, choice()), wrong.message);
    assert.equal('2, 9'.slice(wrong.from, wrong.to), '9');
    // More separate PDFs than one save can make.
    const count = MAX_PLAN_PARTS + 1;
    const every = markedBy('all', plain(count));
    assert.equal(
      extractReason(every, count, choice({ into: 'separate' })),
      TOO_MANY,
    );
    assert.equal(extractReason(every, count, choice()), '');
    assert.ok(every.ok);
    assert.equal(
      runOf(source(count), every.pages, choice({ into: 'separate' })),
      null,
    );
  });

  test('the most separate PDFs fit in what a page may send', () => {
    const count = MAX_PLAN_PARTS;
    const pages = Array.from({ length: count }, (_, at) => at);
    const labels = pages.map((at) => `${'é'.repeat(60)}${at}`);
    const run = runOf(
      { count, labels, file: `${'ü'.repeat(200)}.pdf`, name: '' },
      pages,
      choice({ into: 'separate' }),
    );
    assert.ok(run);
    assert.ok(
      new TextEncoder().encode(run.values.plan).length <= MAX_PLAN_BYTES,
    );
    assert.ok(parsePlan(JSON.parse(run.values.plan), 1));
  });

  test('what it makes is a plan this tool accepts, and only that', () => {
    for (const each of [
      choice(),
      choice({ order: 'marked' }),
      choice({ into: 'separate', rest: true }),
      choice({ rest: true, order: 'marked' }),
    ]) {
      const plan = planOf(source(6), [4, 0, 2], each);
      assert.ok(plan);
      assert.equal(onlyTakesOut(plan), true, JSON.stringify(each));
      assert.deepEqual(parsePlan(plan, 1), plan);
    }
    const one = (...parts: unknown[][]) => ({
      v: 1 as const,
      parts: parts.map((pages) => ({ name: '', pages: pages as never })),
    });
    for (const plan of [
      // Turned, repeated, repeated across parts, blank, another file's,
      // or none.
      one([['p', 0, 1, 90]]),
      one([
        ['p', 0, 1, 0],
        ['p', 0, 1, 0],
      ]),
      one([['p', 0, 1, 0]], [['p', 0, 1, 0]]),
      one([['b', 595, 842]]),
      one([['p', 1, 0, 0]]),
      one([]),
      { v: 1 as const, parts: [] },
    ]) {
      assert.equal(onlyTakesOut(plan), false, JSON.stringify(plan));
    }
  });

  test('a choice kept with the tab is checked', () => {
    assert.deepEqual(choiceFrom(undefined), FIRST_CHOICE);
    assert.deepEqual(choiceFrom(null), FIRST_CHOICE);
    assert.deepEqual(choiceFrom('separate'), FIRST_CHOICE);
    assert.deepEqual(
      choiceFrom({ order: 'marked', into: 'separate', rest: true }),
      { order: 'marked', into: 'separate', rest: true },
    );
    assert.deepEqual(
      choiceFrom({ order: 'random', into: 'many', rest: 'yes' }),
      FIRST_CHOICE,
    );
  });

  test('its password is never kept', () => {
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
    handlers: new Map([['extract-pages', handler as ToolHandler]]),
    getFfmpeg: () => null,
    getOutputDir: () => save,
  });
  const jobs = queue.run('extract-pages', {
    files: [file],
    links: [],
    values,
  });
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

/** The words of pages counted from 0. */
const words = (pages: number[]) => pages.map((at) => made.pageWords(at + 1));

describe('saving through the queue', () => {
  test('the pages marked, in the order marked, and the original kept', async () => {
    useWorker();
    const { save, input } = setup('Lease.pdf', await made.text(8));
    const before = hash(input);
    const marked = markedBy('8, 2-3', plain(8), true);
    assert.ok(marked.ok);
    const run = runOf(source(8), marked.pages, choice({ order: 'marked' }));
    assert.ok(run);
    const done = await runTool(input, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(readdirSync(save), ['Lease-extracted.pdf']);
    assert.deepEqual(
      await wordsOf(path.join(save, 'Lease-extracted.pdf')),
      words([7, 1, 2]),
    );
    assert.equal(hash(input), before);
  });

  test('separate PDFs and the copy without them go in one folder', async () => {
    useWorker();
    const { save, input } = setup('Book.pdf', await made.labelled());
    const before = hash(input);
    const run = runOf(
      { count: 4, labels: made.labels, file: 'Book.pdf', name: '' },
      [3, 0],
      choice({ into: 'separate', rest: true }),
    );
    assert.ok(run);
    assert.equal(run.files, 3);
    const done = await runTool(input, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(readdirSync(save), ['Book extracted']);
    const folder = path.join(save, 'Book extracted');
    assert.deepEqual(readdirSync(folder).sort(), [
      'Book page 2.pdf',
      'Book page i.pdf',
      'Book-remaining.pdf',
    ]);
    assert.deepEqual(await wordsOf(path.join(folder, 'Book page i.pdf')), [
      made.pageWords(1),
    ]);
    assert.deepEqual(await wordsOf(path.join(folder, 'Book page 2.pdf')), [
      made.pageWords(4),
    ]);
    assert.deepEqual(
      await wordsOf(path.join(folder, 'Book-remaining.pdf')),
      words([1, 2]),
    );
    assert.equal(hash(input), before);
  });

  test('a link to a page taken still goes to it', async () => {
    useWorker();
    const { save, input } = setup('Links.pdf', await made.withLinks());
    // The first page links to the third; both are taken, the second not.
    const run = runOf(source(3), [0, 2], choice());
    assert.ok(run);
    const done = await runTool(input, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    const document = await openPdf(
      readFileSync(path.join(save, 'Lease-extracted.pdf')),
    );
    const links = document.loadPage(0).getLinks();
    const inside = links.find((link) => link.isExternal() === false);
    assert.ok(inside, 'the link inside the PDF is kept');
    assert.equal(document.resolveLink(inside), 1);
  });

  test('a locked file stays locked, with the same password', async () => {
    useWorker();
    const password = 'made-up, “quoted” é';
    const { save, input } = setup('Locked.pdf', await made.locked(password));
    const count = (await wordsOf(input, password)).length;
    const run = runOf(
      { count, file: 'Locked.pdf', name: '' },
      [count - 1],
      choice(),
    );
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
      await wordsOf(path.join(save, 'Locked-extracted.pdf'), password),
      [made.pageWords(count)],
    );
    const again = await runTool(input, save, {
      ...run.values,
      password: ticket,
    });
    assert.equal(again.status, 'failed');
    assert.equal(again.error, TICKET_GONE);
  });

  test('a plan that turns, repeats or adds pages is refused', async () => {
    useWorker();
    const { save, input } = setup('Lease.pdf', await made.text(3));
    const planText = (...parts: unknown[][]) =>
      JSON.stringify({
        v: 1,
        parts: parts.map((pages) => ({ name: '', pages })),
      });
    for (const plan of [
      planText([['p', 0, 0, 180]]),
      planText([
        ['p', 0, 1, 0],
        ['p', 0, 1, 0],
      ]),
      planText([['p', 0, 0, 0]], [['p', 0, 0, 0]]),
      planText([
        ['p', 0, 0, 0],
        ['b', 595, 842],
      ]),
    ]) {
      const done = await runTool(input, save, { plan, name: '' });
      assert.equal(done.status, 'failed', plan);
      assert.equal(done.error, ONLY_TAKES);
    }
    // A page of a second file, or past the end, never reaches the worker
    // either.
    for (const plan of [
      planText([['p', 1, 0, 0]]),
      planText([['p', 0, 9, 0]]),
    ]) {
      const done = await runTool(input, save, { plan, name: '' });
      assert.equal(done.status, 'failed', plan);
    }
    assert.deepEqual(readdirSync(save), []);
  });
});
