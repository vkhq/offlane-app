// Split PDF from end to end: what each way of splitting makes of the test
// documents, read by the worker's own code over the real engine; the sizes
// of pages and parts; the names parts are given; the keys and menus that
// cut; and the files the queue saves through the real job worker, run in
// this process. Documents are made up.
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
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';

import { checkAnswer, checkAsk } from '../../../main/pdf/messages';
import { PdfJobs, type WorkerHandle, setPdfJobs } from '../../../main/pdf/pool';
import { PdfReading } from '../../../main/pdf/reading';
import { type EngineDocument, openPdf } from '../../../main/pdf/worker/engine';
import { outlineOf } from '../../../main/pdf/worker/outline';
import { serveJob } from '../../../main/pdf/worker/serve';
import { pageText } from '../../../main/pdf/worker/text';
import { weightsFrom } from '../../../main/pdf/worker/weights';
import { ToolQueue, type ToolHandler } from '../../../main/tools/queue';
import { localOwner } from 'offlane-core/shared/core/owner';
import { type BoardPage, apply, boardOf } from 'offlane-core/shared/pdf/board';
import { boardKey } from '../../../shared/pdf/boardKeys';
import { menuAction, pageMenu } from '../../../shared/pdf/boardMenu';
import { sizeWords } from 'offlane-core/shared/pdf/compress';
import { gridOf } from '../../../shared/pdf/grid';
import { framesOf, partFirsts } from '../../../shared/pdf/parts';
import { parsePlan } from 'offlane-core/shared/pdf/plan';
import {
  FILE_OVERHEAD,
  MAX_SHARED,
  type PageWeights,
  type WeightsPart,
  checkWeightsPart,
  gatherWeights,
  partBytes,
  sizeCutsOf,
} from 'offlane-core/shared/pdf/weights';
import { type ToolJob, parseValues } from 'offlane-core/shared/tools';
import handler from '../../../tools/pdf/split-pdf/handler';
import { options } from 'offlane-core/tools/pdf/split-pdf/options';
import {
  ALL_BLANK,
  EVERY_TYPED,
  FINDING_BLANKS,
  FIRST_CHOICE,
  FOLDER,
  NO_BLANKS,
  NO_BOOKMARKS,
  ONE_PART,
  OPENING,
  READING_BOOKMARKS,
  SIZE_TYPED,
  type SplitChoice,
  type SplitFacts,
  TOO_MANY,
  WORKING_SIZES,
  choiceFrom,
  mainLabel,
  marksOf,
  namesOf,
  overNote,
  pagesTyped,
  partAtOf,
  renamed,
  runOf,
  sizeTyped,
  splitOf,
} from '../../../tools/pdf/split-pdf/work';
import * as made from './documents';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'split-pdf-')));
after(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => setPdfJobs(null));

const MB = 1024 * 1024;

const choice = (change: Partial<SplitChoice>): SplitChoice => ({
  ...FIRST_CHOICE,
  ...change,
});

const facts = (
  count: number,
  change: Partial<SplitFacts> = {},
): SplitFacts => ({
  count,
  cuts: [],
  marks: [],
  blank: null,
  weights: null,
  ...change,
});

const pagesOfParts = (split: { parts: { pages: number[] }[] }) =>
  split.parts.map((part) => part.pages);

/** Every page's weights, gathered as main gathers them from the reader. */
async function weightsOf(document: EngineDocument): Promise<PageWeights> {
  const count = document.countPages();
  const parts: WeightsPart[] = [];
  let from: number | null = 0;
  while (from !== null) {
    const part = checkWeightsPart(
      await weightsFrom(document, from),
      from,
      count,
    );
    assert.ok(part, 'the reader’s answer passes main’s check');
    parts.push(part);
    from = part.next;
  }
  return gatherWeights(parts, count);
}

describe('the ways of splitting', () => {
  test('my cuts, every page and every few pages', () => {
    const mine = splitOf(
      choice({ by: 'cuts' }),
      facts(6, { cuts: [4, 2, 2, 0, 9] }),
    );
    assert.deepEqual(pagesOfParts(mine), [
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
    assert.deepEqual(mine.cuts, [2, 4]);
    assert.equal(mine.reason, '');
    const none = splitOf(choice({ by: 'cuts' }), facts(6));
    assert.equal(none.reason, ONE_PART);
    const each = splitOf(choice({ by: 'each' }), facts(3));
    assert.deepEqual(pagesOfParts(each), [[0], [1], [2]]);
    const every = splitOf(choice({ by: 'every', every: ' 4 ' }), facts(10));
    assert.deepEqual(every.cuts, [4, 8]);
    for (const typed of ['', '0', 'two', '-1', '1.5'])
      assert.equal(
        splitOf(choice({ by: 'every', every: typed }), facts(10)).reason,
        EVERY_TYPED,
        typed,
      );
    // As many as there are pages, or more, is one part.
    assert.equal(
      splitOf(choice({ by: 'every', every: '10' }), facts(10)).reason,
      ONE_PART,
    );
  });

  test('bookmarks, from the outline the reader gives', async () => {
    const document = await openPdf(await made.withOutline());
    const marks = marksOf(outlineOf(document));
    const top = splitOf(
      choice({ by: 'outline', level: 1 }),
      facts(4, { marks }),
    );
    assert.deepEqual(pagesOfParts(top), [
      [0, 1],
      [2, 3],
    ]);
    assert.deepEqual(
      top.parts.map((part) => part.title),
      ['Part One', 'Part Two'],
    );
    assert.deepEqual(top.cuts, [2]);
    // Two levels down: a chapter on a part's own page keeps the part's name.
    const deeper = splitOf(
      choice({ by: 'outline', level: 2 }),
      facts(4, { marks }),
    );
    assert.deepEqual(pagesOfParts(deeper), [[0], [1], [2], [3]]);
    assert.deepEqual(
      deeper.parts.map((part) => part.title),
      ['Part One', 'Chapter 2', 'Part Two', 'Chapter 3'],
    );
    assert.deepEqual(namesOf(deeper, 'Book.pdf', ['a', 'b', 'c', 'd'], {}), [
      '1 Part One',
      '2 Chapter 2',
      '3 Part Two',
      '4 Chapter 3',
    ]);
    // Pages before the first bookmark have a name of their own.
    const late = splitOf(
      choice({ by: 'outline' }),
      facts(4, { marks: [{ title: 'Late', page: 2, level: 1 }] }),
    );
    assert.deepEqual(
      late.parts.map((part) => part.title),
      [OPENING, 'Late'],
    );
    // None, or not read yet.
    assert.equal(
      splitOf(choice({ by: 'outline' }), facts(4, { marks: [] })).reason,
      NO_BOOKMARKS,
    );
    const waiting = splitOf(
      choice({ by: 'outline' }),
      facts(4, { marks: null }),
    );
    assert.equal(waiting.waiting, READING_BOOKMARKS);
    assert.equal(runOf(waiting, [], 0), null);
  });

  test('odd and even pages are two parts, not runs', () => {
    const split = splitOf(choice({ by: 'odd-even' }), facts(5));
    assert.deepEqual(pagesOfParts(split), [
      [0, 2, 4],
      [1, 3],
    ]);
    assert.deepEqual(split.cuts, []);
    assert.deepEqual(namesOf(split, 'Lease.pdf', ['a', 'b'], {}), [
      'Lease Odd Pages',
      'Lease Even Pages',
    ]);
    assert.deepEqual(partAtOf(5, split.parts), [0, 1, 0, 1, 0]);
    assert.equal(
      splitOf(choice({ by: 'odd-even' }), facts(1)).reason,
      ONE_PART,
    );
  });

  test('blank pages, as the reader finds them, are left out', async () => {
    const document = await openPdf(await made.blankPages());
    const blank: boolean[] = [];
    for (let page = 0; page < document.countPages(); page++)
      blank.push((await pageText(document, page)).blank);
    assert.deepEqual(
      blank.flatMap((is, page) => (is ? [page] : [])),
      made.blankAt,
    );
    const split = splitOf(choice({ by: 'blank' }), facts(5, { blank }));
    assert.deepEqual(pagesOfParts(split), [[0], [2]]);
    assert.deepEqual(split.drop, made.blankAt);
    assert.deepEqual(split.cuts, [1]);
    assert.deepEqual(partAtOf(5, split.parts), [0, null, 1, null, null]);
    // Only at the end: one part, but blanks left out is still a change.
    const end = splitOf(
      choice({ by: 'blank' }),
      facts(3, { blank: [false, false, true] }),
    );
    assert.deepEqual(pagesOfParts(end), [[0, 1]]);
    assert.equal(end.reason, '');
    assert.equal(
      splitOf(choice({ by: 'blank' }), facts(2, { blank: [false, false] }))
        .reason,
      NO_BLANKS,
    );
    assert.equal(
      splitOf(choice({ by: 'blank' }), facts(2, { blank: [true, true] }))
        .reason,
      ALL_BLANK,
    );
    assert.equal(
      splitOf(choice({ by: 'blank' }), facts(2)).waiting,
      FINDING_BLANKS,
    );
  });

  test('more parts than a save can make is said', () => {
    const split = splitOf(choice({ by: 'each' }), facts(2_001));
    assert.equal(split.reason, TOO_MANY);
    assert.equal(runOf(split, [], 0), null);
  });

  test('a kept choice is taken only as far as it is one', () => {
    assert.deepEqual(choiceFrom(null), FIRST_CHOICE);
    assert.deepEqual(
      choiceFrom({ by: 'evil', level: 9, every: 4 }),
      FIRST_CHOICE,
    );
    assert.deepEqual(
      choiceFrom({ by: 'size', level: 2, every: '3', size: '1.5', more: 1 }),
      { by: 'size', level: 2, every: '3', size: '1.5' },
    );
    assert.equal(choiceFrom({ size: 'x'.repeat(21) }).size, FIRST_CHOICE.size);
  });

  test('sizes and counts typed', () => {
    assert.equal(sizeTyped('5'), 5 * MB);
    assert.equal(sizeTyped(' 2,5 MB '), 2.5 * MB);
    assert.equal(sizeTyped('0.1mb'), Math.round(0.1 * MB));
    for (const typed of ['', '0', '0.05', '301', 'five', '5 GB', '1e3'])
      assert.equal(sizeTyped(typed), null, typed);
    assert.equal(pagesTyped('12'), 12);
    assert.equal(pagesTyped('0'), null);
    assert.equal(mainLabel(4), 'Split into 4 PDFs');
    assert.equal(mainLabel(2_000), 'Split into 2,000 PDFs');
    assert.equal(mainLabel(1), 'Split');
  });
});

describe('what pages take of the file', () => {
  test('a page’s own picture is its own; a font all pages use is shared', async () => {
    const scans = await weightsOf(await openPdf(await made.scan(3)));
    assert.equal(scans.pages.length, 3);
    // Each scan is tens of kilobytes, nearly all of it its own picture.
    for (const bytes of scans.pages) assert.ok(bytes > 20_000, String(bytes));
    const texts = await weightsOf(await openPdf(await made.text(12)));
    // Text pages share their font, used from the first page to the last.
    assert.ok(
      texts.shared.some(([, first, last]) => first === 0 && last === 11),
    );
    // A part carries the shared font however few pages it has.
    const one = partBytes(texts, [5]);
    const all = partBytes(
      texts,
      texts.pages.map((_, page) => page),
    );
    assert.ok(one > FILE_OVERHEAD && one < all);
  });

  test('a part’s estimate is near what is saved, and not far under', async () => {
    useWorker();
    const bytes = await made.scan(4);
    const weights = await weightsOf(await openPdf(bytes));
    const split = splitOf(
      choice({ by: 'every', every: '2' }),
      facts(4, { weights }),
    );
    const { save, paths } = setup({ 'Scan.pdf': bytes });
    const run = runOf(split, namesOf(split, 'Scan.pdf', ['a', 'b'], {}), 0);
    assert.ok(run);
    const done = await runTool(paths, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    for (const [index, output] of done.outputs.entries()) {
      const real = statSync(path.join(save, `Scan${FOLDER}`, output)).size;
      const guess = partBytes(weights, split.parts[index].pages);
      assert.ok(guess >= real * 0.95, `${guess} under ${real}`);
      assert.ok(guess <= real * 1.5, `${guess} far over ${real}`);
    }
  });

  test('main takes only answers of the shape asked for', () => {
    const doc = 'abcdefghijklmnop';
    assert.deepEqual(checkAsk({ do: 'weights', doc, from: 3 }), {
      do: 'weights',
      doc,
      from: 3,
    });
    assert.equal(checkAsk({ do: 'weights', doc, from: -1 }), null);
    assert.equal(checkAsk({ do: 'weights', doc, from: 'x' }), null);
    const ask = { do: 'weights' as const, doc, from: 2 };
    const good = { pages: 5, objects: [7, 100, 2, 4], common: 10, next: 3 };
    assert.deepEqual(checkAnswer(ask, good), good);
    const bad: unknown[] = [
      null,
      [],
      { ...good, pages: -1 },
      { ...good, pages: 2 },
      { ...good, objects: [7, 100, 2] },
      { ...good, objects: [7, 100, 1, 4] },
      { ...good, objects: [7, 100, 4, 3] },
      { ...good, objects: [7, 100, 2, 5] },
      { ...good, objects: [0, 100, 2, 4] },
      { ...good, objects: [7, -1, 2, 4] },
      { ...good, objects: [7, 1.5, 2, 4] },
      { ...good, common: Number.NaN },
      { ...good, next: 2 },
      { ...good, next: 5 },
      { ...good, objects: 'many' },
    ];
    for (const raw of bad) assert.equal(checkAnswer(ask, raw), undefined);
  });

  test('main asks in parts until every page is done', async () => {
    const asked: number[] = [];
    const reading = new PdfReading({
      read: (async (_owner: number, ask: { from: number }) => {
        asked.push(ask.from);
        if (ask.from === 0)
          return {
            pages: 3,
            objects: [5, 10, 0, 1, 6, 50, 1, 1],
            common: 7,
            next: 2,
          };
        return {
          pages: 3,
          objects: [5, 10, 2, 2, 8, 20, 2, 2],
          common: 0,
          next: null,
        };
      }) as never,
    });
    const weights = await reading.weights(localOwner(1), 'abcdefghijklmnop');
    assert.deepEqual(asked, [0, 2]);
    // Object 5 is used from page 0 to 2 across both parts: shared.
    assert.deepEqual(weights, {
      pages: [0, 50, 20],
      shared: [[10, 0, 2]],
      common: 7,
    });
    await assert.rejects(reading.weights(localOwner(1), '../x'));
  });

  test('many shared groups are folded, leaning high', () => {
    const objects: number[] = [];
    for (let i = 0; i < MAX_SHARED + 10; i++)
      objects.push(i + 1, i + 1, i % 50, 50 + (i % 30));
    const weights = gatherWeights(
      [{ pages: 100, objects, common: 0, next: null }],
      100,
    );
    assert.ok(weights.shared.length <= MAX_SHARED);
    const total = weights.shared.reduce((sum, [bytes]) => sum + bytes, 0);
    assert.equal(
      total,
      objects.filter((_, i) => i % 4 === 1).reduce((a, b) => a + b, 0),
    );
  });
});

describe('cutting under a size', () => {
  const flat = (
    pages: number[],
    shared: PageWeights['shared'] = [],
  ): PageWeights => ({
    pages,
    shared,
    common: 0,
  });

  test('never a part over, unless it is one page, and those are said', () => {
    const weights = flat([300, 300, 300, 2_000, 300, 100]);
    const limit = FILE_OVERHEAD + 700;
    const { cuts, over } = sizeCutsOf(weights, limit);
    assert.deepEqual(over, [3]);
    const split = splitOf(choice({ by: 'cuts' }), facts(6, { cuts }));
    for (const part of split.parts) {
      const bytes = partBytes(weights, part.pages);
      assert.ok(
        bytes <= limit ||
          (part.pages.length === 1 && over.includes(part.pages[0])),
        `${part.pages} is ${bytes}`,
      );
    }
    assert.deepEqual(pagesOfParts(split), [[0, 1], [2], [3], [4, 5]]);
  });

  test('a shared font counts in every part that uses it', () => {
    // 400 bytes used by every page: each part carries it.
    const weights = flat([100, 100, 100, 100], [[400, 0, 3]]);
    const { cuts } = sizeCutsOf(weights, FILE_OVERHEAD + 600);
    assert.deepEqual(cuts, [2]);
    assert.equal(partBytes(weights, [2, 3]), FILE_OVERHEAD + 600);
  });

  test('random weights never make a part over unless alone', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let round = 0; round < 200; round++) {
      const count = 1 + Math.floor(random() * 40);
      const pages = Array.from({ length: count }, () =>
        Math.floor(random() * 5_000),
      );
      const shared: PageWeights['shared'] = Array.from({ length: 5 }, () => {
        const first = Math.floor(random() * count);
        const last = first + Math.floor(random() * (count - first));
        return [Math.floor(random() * 3_000), first, last];
      });
      const weights = { pages, shared, common: 50 };
      const limit = FILE_OVERHEAD + 2_000 + Math.floor(random() * 10_000);
      const { cuts, over } = sizeCutsOf(weights, limit);
      const split = splitOf(choice({ by: 'cuts' }), facts(count, { cuts }));
      assert.equal(
        split.parts.reduce((sum, part) => sum + part.pages.length, 0),
        count,
      );
      for (const part of split.parts) {
        const bytes = partBytes(weights, part.pages);
        if (bytes > limit) {
          assert.equal(part.pages.length, 1, `round ${round}`);
          assert.ok(over.includes(part.pages[0]), `round ${round}`);
        }
      }
    }
  });

  test('waits for the sizes, and says what to type', () => {
    assert.equal(
      splitOf(choice({ by: 'size' }), facts(3)).waiting,
      WORKING_SIZES,
    );
    assert.equal(
      splitOf(choice({ by: 'size', size: 'big' }), facts(3)).reason,
      SIZE_TYPED,
    );
  });

  test('saved by size, no part of several pages is over, and one alone is said', async () => {
    useWorker();
    const bytes = await made.scan(6);
    const weights = await weightsOf(await openPdf(bytes));
    // Room for about two and a half scans in each.
    const each =
      weights.pages.reduce((a, b) => a + b, 0) / weights.pages.length;
    const limitMb = Math.ceil(((each * 2.5) / MB) * 100) / 100;
    const split = splitOf(
      choice({ by: 'size', size: String(limitMb) }),
      facts(6, { weights }),
    );
    assert.equal(split.reason, '');
    assert.ok(split.parts.length >= 3 && split.parts.length < 6);
    const limit = sizeTyped(String(limitMb)) ?? 0;
    const { save, paths } = setup({ 'Scan.pdf': bytes });
    const names = namesOf(
      split,
      'Scan.pdf',
      split.parts.map((_, i) => `k${i}`),
      {},
    );
    const run = runOf(split, names, limit);
    assert.ok(run);
    const done = await runTool(paths, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    for (const output of done.outputs)
      assert.ok(
        statSync(path.join(save, `Scan${FOLDER}`, output)).size <= limit,
        output,
      );
    assert.equal(done.note ?? '', '');

    // Smaller than any one page: each page alone, and the run says so.
    const small = splitOf(
      choice({ by: 'size', size: '0.1' }),
      facts(6, { weights }),
    );
    assert.equal(small.parts.length, 6);
    assert.equal(small.over.length, 6);
    const again = setup({ 'Scan.pdf': bytes });
    const smallRun = runOf(
      small,
      namesOf(
        small,
        'Scan.pdf',
        small.parts.map((_, i) => `s${i}`),
        {},
      ),
      sizeTyped('0.1') ?? 0,
    );
    assert.ok(smallRun);
    const smallDone = await runTool(again.paths, again.save, smallRun.values);
    assert.equal(smallDone.status, 'done', smallDone.error ?? '');
    assert.equal(
      smallDone.note,
      '6 PDFs are over 102 KB: each is one page bigger than that on its own.',
    );
  });

  test('the note after a run', () => {
    const words = (bytes: number) => sizeWords(bytes);
    assert.equal(overNote([], MB, words), '');
    assert.equal(
      overNote([{ pages: 1, bytes: 2 * MB }], MB, words),
      '1 PDF is over 1.0 MB: it is one page bigger than that on its own.',
    );
    assert.equal(
      overNote(
        [
          { pages: 3, bytes: 2 * MB },
          { pages: 2, bytes: 2 * MB },
        ],
        MB,
        words,
      ),
      '2 PDFs came out over 1.0 MB. Try a smaller size.',
    );
  });
});

describe('names of parts', () => {
  const split = splitOf(choice({ by: 'every', every: '2' }), facts(6));
  const starts = ['p0', 'p2', 'p4'];

  test('made from the PDF’s name, numbered so they list in order', () => {
    assert.deepEqual(namesOf(split, 'Lease.pdf', starts, {}), [
      'Lease 1',
      'Lease 2',
      'Lease 3',
    ]);
  });

  test('a name typed stays with the page its part starts at', () => {
    let typed = renamed({}, 'p2', '  Schedules ', starts);
    assert.deepEqual(namesOf(split, 'Lease.pdf', starts, typed), [
      'Lease 1',
      'Schedules',
      'Lease 3',
    ]);
    // Cut elsewhere: the part still starting at p2 keeps its name.
    const other = splitOf(choice({ by: 'cuts' }), facts(6, { cuts: [2, 5] }));
    assert.deepEqual(namesOf(other, 'Lease.pdf', ['p0', 'p2', 'p5'], typed), [
      'Lease 1',
      'Schedules',
      'Lease 3',
    ]);
    // Typed twice, or a name made safe for the disk, and unique.
    typed = renamed(typed, 'p4', 'Schedules', starts);
    typed = renamed(typed, 'p0', 'a/b:c', starts);
    assert.deepEqual(namesOf(split, 'Lease.pdf', starts, typed), [
      'a-b-c',
      'Schedules',
      'Schedules 2',
    ]);
    // Empty gives the part its own back; names of pages no longer starting
    // a part are let go of.
    typed = renamed(typed, 'p2', '   ', ['p0', 'p2']);
    assert.deepEqual(typed, { p0: 'a/b:c' });
    // A name kept under a key like __proto__ is only a name.
    const hostile = JSON.parse('{"__proto__": "x", "p0": "Mine"}') as Record<
      string,
      string
    >;
    assert.equal(namesOf(split, 'Lease.pdf', starts, hostile)[0], 'Mine');
  });
});

describe('cutting on the Board', () => {
  const pages: BoardPage[] = Array.from({ length: 4 }, (_, page) => ({
    key: `k${page}`,
    doc: 'abcdefghijklmnop',
    page,
    turn: 0,
    size: [595, 842],
  }));
  const press = (key: string, shift = false) => ({
    key,
    shiftKey: shift,
    metaKey: false,
    altKey: false,
    ctrlKey: false,
  });

  test('K cuts before the page with the focus, and again takes it away', () => {
    const board = { ...boardOf(pages), focus: 'k2' };
    const cut = boardKey(press('k'), { board });
    assert.deepEqual(cut, {
      do: 'command',
      command: { do: 'cut', before: 'k2' },
    });
    assert.ok(cut?.do === 'command');
    const after = apply(board, cut.command);
    assert.deepEqual(after.cuts, ['k2']);
    assert.deepEqual(boardKey(press('K'), { board: after }), {
      do: 'command',
      command: { do: 'uncut', before: 'k2' },
    });
    // Not before the first page, nor with no focus, nor with ⇧.
    assert.equal(
      boardKey(press('k'), { board: { ...board, focus: 'k0' } }),
      null,
    );
    assert.equal(
      boardKey(press('k'), { board: { ...board, focus: null } }),
      null,
    );
    assert.equal(boardKey(press('K', true), { board }), null);
  });

  test('the page menu cuts where a tool splits, one page at a time', () => {
    const board = boardOf(pages);
    const cut = new Set(['cut'] as const);
    assert.deepEqual(
      pageMenu(board, ['k1'], cut).filter((line) => line?.id === 'cut'),
      [{ id: 'cut', label: 'Cut Before This Page' }],
    );
    // Not for the first page, several pages, or a tool that doesn't split.
    assert.equal(
      pageMenu(board, ['k0'], cut).some((line) => line?.id === 'cut'),
      false,
    );
    assert.equal(
      pageMenu(board, ['k1', 'k2'], cut).some((line) => line?.id === 'cut'),
      false,
    );
    assert.equal(
      pageMenu(board, ['k1'], new Set()).some((l) => l?.id === 'cut'),
      false,
    );
    assert.deepEqual(menuAction('cut', board, ['k1']), {
      do: 'command',
      command: { do: 'cut', before: 'k1' },
    });
    const after = { ...board, cuts: ['k1'] };
    assert.deepEqual(
      pageMenu(after, ['k1'], cut).filter((line) => line?.id === 'uncut'),
      [{ id: 'uncut', label: 'Remove Cut Before This Page' }],
    );
    assert.equal(menuAction('cut', board, ['k1', 'k2']), null);
  });

  test('frames go round each part in each row, named once', () => {
    // Wide enough for three pages a row: rows [0,1,2] and [3].
    const grid = gridOf(pages, 24 * 2 + 3 * 111 + 2 * 16, 140);
    const rows = grid.rowOf;
    assert.deepEqual(rows, [0, 0, 0, 1]);
    const partAt = [0, 0, 1, 1];
    const frames = framesOf(grid, 0, 4, partAt, partFirsts(partAt));
    assert.deepEqual(
      frames.map(({ part, from, named }) => ({ part, from, named })),
      [
        { part: 0, from: 0, named: true },
        { part: 1, from: 2, named: true },
        { part: 1, from: 3, named: false },
      ],
    );
    // A frame spans its pages, edge to edge.
    const [first] = frames;
    assert.equal(
      first.w,
      grid.boxes[1].x + grid.boxes[1].w - grid.boxes[0].x + 12,
    );
    // Odd and even: each page a frame of its own; pages left out none.
    const odd = [0, 1, 0, null];
    assert.deepEqual(
      framesOf(grid, 0, 4, odd, partFirsts(odd)).map(({ part, named }) => [
        part,
        named,
      ]),
      [
        [0, true],
        [1, true],
        [0, false],
      ],
    );
    // Only the pages drawn get frames.
    assert.deepEqual(
      framesOf(grid, 3, 4, partAt, partFirsts(partAt)).map(({ from }) => from),
      [3],
    );
  });
});

// Saving through the queue, with the real job worker in this process.

/** A job worker that is this process: messages go both ways as they would
 *  between processes. */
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

function useWorker() {
  const runner = new PdfJobs({ fork: inProcess });
  setPdfJobs({ run: (job, jobOptions) => runner.run(job, jobOptions) });
}

let places = 0;
function setup(files: Record<string, Uint8Array>) {
  const at = path.join(root, `case-${places++}`);
  const save = path.join(at, 'save');
  mkdirSync(save, { recursive: true });
  const paths = Object.entries(files).map(([name, bytes]) => {
    const input = path.join(at, name);
    writeFileSync(input, bytes);
    return input;
  });
  return { save, paths };
}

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

async function runTool(
  files: string[],
  save: string,
  values: Record<string, unknown>,
) {
  const queue = new ToolQueue({
    handlers: new Map([['split-pdf', handler as ToolHandler]]),
    getFfmpeg: () => null,
    getOutputDir: () => save,
  });
  const jobs = queue.run('split-pdf', { files, links: [], values });
  assert.equal(jobs.length, 1);
  return ended(queue, jobs[0].id);
}

const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

async function wordsOf(file: string) {
  const pdf = (await openPdf(readFileSync(file))).asPDF();
  assert.ok(pdf);
  return Array.from({ length: pdf.countPages() }, (_, i) =>
    pdf.loadPage(i).toStructuredText('').asText().trim(),
  );
}

describe('saving through the queue', () => {
  test('each part a PDF, named, together in one folder', async () => {
    useWorker();
    const { save, paths } = setup({ 'Lease.pdf': await made.text(7) });
    const before = hash(paths[0]);
    const split = splitOf(choice({ by: 'cuts' }), facts(7, { cuts: [3, 5] }));
    const starts = ['k0', 'k3', 'k5'];
    const names = namesOf(
      split,
      'Lease.pdf',
      starts,
      renamed({}, 'k3', 'Terms', starts),
    );
    const run = runOf(split, names, 0);
    assert.ok(run);
    // The values are what the queue takes from a page.
    assert.ok(parseValues(options, run.values));
    const plan = parsePlan(JSON.parse(run.values.plan), 1);
    assert.equal(plan?.parts.length, 3);
    const done = await runTool(paths, save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    assert.deepEqual(readdirSync(save), [`Lease${FOLDER}`]);
    const folder = path.join(save, `Lease${FOLDER}`);
    assert.deepEqual(readdirSync(folder).sort(), [
      'Lease 1.pdf',
      'Lease 3.pdf',
      'Terms.pdf',
    ]);
    const words = (pages: number[]) => pages.map((k) => made.pageWords(k));
    assert.deepEqual(
      await wordsOf(path.join(folder, 'Lease 1.pdf')),
      words([1, 2, 3]),
    );
    assert.deepEqual(
      await wordsOf(path.join(folder, 'Terms.pdf')),
      words([4, 5]),
    );
    assert.deepEqual(
      await wordsOf(path.join(folder, 'Lease 3.pdf')),
      words([6, 7]),
    );
    assert.equal(hash(paths[0]), before);
  });

  test('odd and even pages, and blank pages left out', async () => {
    useWorker();
    const odd = setup({ 'Lease.pdf': await made.text(5) });
    const split = splitOf(choice({ by: 'odd-even' }), facts(5));
    const run = runOf(split, namesOf(split, 'Lease.pdf', ['a', 'b'], {}), 0);
    assert.ok(run);
    const done = await runTool(odd.paths, odd.save, run.values);
    assert.equal(done.status, 'done', done.error ?? '');
    const folder = path.join(odd.save, `Lease${FOLDER}`);
    assert.deepEqual(await wordsOf(path.join(folder, 'Lease Odd Pages.pdf')), [
      made.pageWords(1),
      made.pageWords(3),
      made.pageWords(5),
    ]);

    const blanks = setup({ 'Blank Pages.pdf': await made.blankPages() });
    const blank = [false, true, false, true, true];
    const parts = splitOf(choice({ by: 'blank' }), facts(5, { blank }));
    const blankRun = runOf(
      parts,
      namesOf(parts, 'Blank Pages.pdf', ['a', 'b'], {}),
      0,
    );
    assert.ok(blankRun);
    const blankDone = await runTool(blanks.paths, blanks.save, blankRun.values);
    assert.equal(blankDone.status, 'done', blankDone.error ?? '');
    const saved = await Promise.all(
      blankDone.outputs.map((output) =>
        wordsOf(path.join(blanks.save, `Blank Pages${FOLDER}`, output)),
      ),
    );
    assert.deepEqual(saved, [[made.pageWords(1)], [made.pageWords(3)]]);
  });

  test('a plan the page didn’t make is refused', async () => {
    useWorker();
    const { save, paths } = setup({ 'Lease.pdf': await made.text(2) });
    const done = await runTool(paths, save, {
      plan: JSON.stringify({
        v: 1,
        parts: [{ name: 'x', pages: [['p', 1, 0, 0]] }],
      }),
      size: 0,
    });
    assert.equal(done.status, 'failed');
    assert.deepEqual(readdirSync(save), []);
  });
});
