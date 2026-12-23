// A PDF screen around its edges: its Board kept with the tab and a session
// and put back onto files opened again under new ids, a file that changed
// since, what its strip says of a run, what it does with files given while
// it holds work, and what closing a tab with unsaved work asks.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// The type check reaches the story through this, though a test can't draw
// it.
import type {} from '../../../../scripts/pdf-bench/stories/desk-strip';
import { closeWords } from '../../../renderer/components/tabWork';
import {
  SECRET_KEY,
  clearTabPage,
  readTabValue,
  seedTab,
  snapshotTab,
  writeTabValue,
} from '../../../renderer/tabState';
import {
  type Board,
  type BoardPage,
  apply,
  boardOf,
  historyOf,
  run,
} from 'offlane-core/shared/pdf/board';
import {
  type FileSlot,
  type KeptBoard,
  type OpenFile,
  type StripJob,
  STOPPED,
  choicesText,
  deskTakes,
  deskTouched,
  followFiles,
  historyMoved,
  idsMoved,
  keepBoard,
  madeNoun,
  restoreBoard,
  startOf,
  stripHeard,
  stripOf,
  workOf,
} from '../../../shared/pdf/deskRun';
import type { PdfId } from 'offlane-core/shared/pdf/types';

/** Made-up ids, of the shape main gives. */
const id = (n: number): PdfId => `made-up-id-${String(n).padStart(6, '0')}`;

/** The pages of a file `doc` with `count` pages, keyed after `name`. */
const pagesOf = (name: string, doc: PdfId, count: number): BoardPage[] =>
  Array.from({ length: count }, (_, i) => ({
    key: `${name}-${i}`,
    doc,
    page: i,
    turn: 0,
    size: [612, 792],
  }));

/** Two files, of 3 and 2 pages, as a Board starts. */
function twoFiles() {
  const slots: FileSlot[] = [
    { id: id(1), pages: 3 },
    { id: id(2), pages: 2 },
  ];
  const board = boardOf([...pagesOf('a', id(1), 3), ...pagesOf('b', id(2), 2)]);
  return { slots, board };
}

/** The same files, opened again under new ids. */
const reopened: FileSlot[] = [
  { id: id(11), pages: 3 },
  { id: id(12), pages: 2 },
];

/** A Board as JSON makes it, as a session keeps it. */
const throughJson = <T>(value: T): unknown => JSON.parse(JSON.stringify(value));

describe('a Board kept with its tab and session', () => {
  test('put back onto the same files under new ids, as it was', () => {
    const { slots, board } = twoFiles();
    // Moved, turned, a blank page, a cut, a choice.
    let history = historyOf(board);
    history = run(history, { do: 'move', keys: ['b-1'], before: 'a-0' });
    history = run(history, { do: 'turn', keys: ['a-2'], by: 90 });
    history = run(history, { do: 'blank', before: 'a-1' });
    history = run(history, { do: 'cut', before: 'b-0' });
    const now: Board = {
      ...history.now,
      selected: ['a-2', 'b-1'],
      anchor: 'a-2',
      focus: 'b-1',
    };
    const kept = keepBoard(now, slots);
    const back = restoreBoard(throughJson(kept), reopened);
    assert.ok(back);
    assert.deepEqual(
      back.pages.map((page) => [page.key, page.doc, page.page, page.turn]),
      now.pages.map((page) => [
        page.key,
        page.doc === id(1) ? id(11) : page.doc === id(2) ? id(12) : null,
        page.page,
        page.turn,
      ]),
    );
    assert.deepEqual(back.cuts, now.cuts);
    assert.deepEqual(back.selected, ['a-2', 'b-1']);
    assert.equal(back.anchor, 'a-2');
    assert.equal(back.focus, 'b-1');
    // Kept again, it is the same: nothing drifts on a second round.
    assert.deepEqual(keepBoard(back, reopened), kept);
  });

  test('a session round trip, through the tab store and JSON', () => {
    const { slots, board } = twoFiles();
    const tab = 'tab-round-trip';
    const at = '/organize-pdf';
    writeTabValue(tab, at, 'board', keepBoard(board, slots));
    writeTabValue(tab, at, 'board-saved', workOf(keepBoard(board, slots)));
    writeTabValue(tab, at, `${SECRET_KEY}password`, 'Made-up secret');
    writeTabValue(tab, at, 'view:board', { history: historyOf(board) });
    // What History saves: the page's state, as JSON.
    const saved = JSON.stringify(snapshotTab(tab, at));
    assert.ok(!saved.includes('Made-up secret'));
    assert.ok(!saved.includes('view:'));
    assert.ok(!saved.includes(id(1)));
    // Opened again from History: the tab is filled in from it.
    clearTabPage(tab, at);
    seedTab(tab, at, JSON.parse(saved) as Record<string, unknown>);
    const back = restoreBoard(readTabValue(tab, at, 'board'), reopened);
    assert.ok(back);
    assert.equal(back.pages.length, 5);
    assert.ok(back.pages.every((page) => [id(11), id(12)].includes(page.doc!)));
    assert.equal(
      readTabValue(tab, at, 'board-saved'),
      workOf(keepBoard(back, reopened)),
    );
    clearTabPage(tab, at);
  });

  test('a file that changed since gives a fresh Board', () => {
    const { slots, board } = twoFiles();
    const kept = keepBoard(board, slots);
    // One page more, or fewer.
    assert.equal(
      restoreBoard(kept, [{ id: id(11), pages: 4 }, reopened[1]]),
      null,
    );
    assert.equal(
      restoreBoard(kept, [reopened[0], { id: id(12), pages: 1 }]),
      null,
    );
    // A file more or fewer.
    assert.equal(restoreBoard(kept, [reopened[0]]), null);
    assert.equal(restoreBoard(kept, [...reopened, reopened[0]]), null);
    // One not open: still locked, or failed.
    assert.equal(restoreBoard(kept, [reopened[0], null]), null);
  });

  test('a file that wasn’t open when kept must not be open now', () => {
    const slots: FileSlot[] = [{ id: id(1), pages: 2 }, null];
    const kept = keepBoard(boardOf(pagesOf('a', id(1), 2)), slots);
    assert.deepEqual(kept.files, [2, -1]);
    const back = restoreBoard(kept, [{ id: id(5), pages: 2 }, null]);
    assert.equal(back?.pages.length, 2);
    // Open now, its pages would be missing from the kept Board.
    assert.equal(
      restoreBoard(kept, [
        { id: id(5), pages: 2 },
        { id: id(6), pages: 9 },
      ]),
      null,
    );
  });

  test('what is read back is checked: anything odd gives a fresh Board', () => {
    const { slots, board } = twoFiles();
    const kept = keepBoard(board, slots);
    const odd = (change: (copy: KeptBoard) => unknown) => {
      const copy = structuredClone(kept) as KeptBoard;
      const changed = change(copy);
      return restoreBoard(changed === undefined ? copy : changed, reopened);
    };
    const page = (copy: KeptBoard, at: number) =>
      copy.pages[at] as unknown as unknown[];
    assert.equal(
      odd(() => null),
      null,
    );
    assert.equal(
      odd(() => 'board'),
      null,
    );
    assert.equal(
      odd(() => [kept]),
      null,
    );
    assert.equal(
      odd((copy) => ({ ...copy, v: 2 })),
      null,
    );
    assert.equal(
      odd((copy) => ({ ...copy, pages: 'many' })),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[1] = 7)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[1] = 1.5)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[2] = 3)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[2] = -1)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[3] = 45)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[4] = Infinity)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[5] = 0)),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[0] = '')),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 1)[0] = 'a-0')),
      null,
    );
    assert.equal(
      odd((copy) => void (page(copy, 0)[0] = 'k'.repeat(201))),
      null,
    );
    assert.equal(
      odd((copy) => void page(copy, 0).pop()),
      null,
    );
    assert.equal(
      odd((copy) => void (copy.files[0] = -2)),
      null,
    );
    // A blank page is from no file, and has no page in one.
    assert.equal(
      odd((copy) => void copy.pages.push(['blank*1', -1, 2, 0, 595, 842])),
      null,
    );
    assert.ok(
      odd((copy) => void copy.pages.push(['blank*1', -1, 0, 0, 595, 842])),
    );
    // Choices, cuts and focus on pages that aren't there are let go of.
    const tidy = odd((copy) => ({
      ...copy,
      cuts: ['a-0', 'b-0', 'nowhere', 'b-0', 7],
      selected: ['nowhere', 'a-1', 'a-1'],
      anchor: 'nowhere',
      focus: 42,
    }));
    assert.ok(tidy);
    assert.deepEqual(tidy.cuts, ['b-0']);
    assert.deepEqual(tidy.selected, ['a-1']);
    assert.equal(tidy.anchor, null);
    assert.equal(tidy.focus, null);
  });

  test('too many pages is refused rather than read', () => {
    const kept: KeptBoard = {
      v: 1,
      files: [20_001],
      pages: Array.from({ length: 20_001 }, (_, i) => [`p${i}`, 0, i, 0, 1, 1]),
      cuts: [],
      selected: [],
      anchor: null,
      focus: null,
    };
    assert.equal(restoreBoard(kept, [{ id: id(1), pages: 20_001 }]), null);
  });

  test('a large Board is kept and put back quickly', () => {
    const slots: FileSlot[] = [{ id: id(1), pages: 5000 }];
    const board = boardOf(pagesOf('a', id(1), 5000));
    // The best of several tries, as the whole suite runs at once.
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      const back = restoreBoard(throughJson(keepBoard(board, slots)), [
        { id: id(2), pages: 5000 },
      ]);
      best = Math.min(best, performance.now() - start);
      assert.equal(back?.pages.length, 5000);
    }
    assert.ok(best < 250, `took ${best} ms`);
  });
});

describe('a Board while its tab is open', () => {
  test('the tab back in front: the same files under new ids keep undo', () => {
    const { slots, board } = twoFiles();
    let history = historyOf(board);
    history = run(history, { do: 'remove', keys: ['a-1'] });
    history = run(history, { do: 'turn', keys: ['b-0'], by: 180 });
    const moved = idsMoved(slots, reopened);
    assert.ok(moved);
    const back = historyMoved(history, moved);
    assert.ok(back);
    assert.equal(back.past.length, 2);
    assert.deepEqual(back.words, history.words);
    for (const each of [...back.past, back.now]) {
      assert.ok(
        each.pages.every((page) => [id(11), id(12)].includes(page.doc!)),
      );
    }
    assert.equal(back.now.pages.length, 4);
  });

  test('other files, or a file of another length, are not the same files', () => {
    const { slots } = twoFiles();
    assert.equal(idsMoved(slots, [reopened[0]]), null);
    assert.equal(
      idsMoved(slots, [reopened[0], { id: id(12), pages: 3 }]),
      null,
    );
    assert.equal(idsMoved(slots, [reopened[0], null]), null);
    assert.deepEqual(idsMoved([null], [null]), new Map());
  });

  const files = (...list: [string, number, number][]): OpenFile[] =>
    list.map(([key, n, pages]) => ({ key, id: id(n), pages }));
  const fresh = (file: OpenFile) => pagesOf(file.key, file.id, file.pages);

  test('a file opened again as it was keeps its pages and undo', () => {
    const before = files(['a', 1, 3], ['b', 2, 2]);
    const board = boardOf([...fresh(before[0]), ...fresh(before[1])]);
    const history = run(historyOf(board), {
      do: 'move',
      keys: ['a-0'],
      before: null,
    });
    // Nothing changed: the same history.
    assert.equal(followFiles(history, before, before, fresh), history);
    // Reloaded under a new id, as many pages.
    const after = files(['a', 3, 3], ['b', 2, 2]);
    const next = followFiles(history, before, after, fresh);
    assert.equal(next.past.length, 1);
    assert.ok(
      next.now.pages
        .filter((page) => page.key.startsWith('a'))
        .every((page) => page.doc === id(3)),
    );
  });

  test('a file gone takes its pages; one added puts its own at the end', () => {
    const before = files(['a', 1, 3], ['b', 2, 2]);
    const board = boardOf([...fresh(before[0]), ...fresh(before[1])]);
    let history = run(historyOf(board), {
      do: 'move',
      keys: ['b-0'],
      before: 'a-0',
    });
    history = run(history, { do: 'cut', before: 'a-1' });
    const chosen: Board = {
      ...history.now,
      selected: ['a-1', 'b-0'],
      focus: 'b-0',
    };
    history = { ...history, now: chosen };
    const after = files(['a', 1, 3], ['c', 3, 1]);
    const next = followFiles(history, before, after, fresh);
    assert.deepEqual(
      next.now.pages.map((page) => page.key),
      ['a-0', 'a-1', 'a-2', 'c-0'],
    );
    assert.deepEqual(next.now.cuts, ['a-1']);
    assert.deepEqual(next.now.selected, ['a-1']);
    assert.equal(next.now.focus, null);
    // Undo starts again from here: the Boards before named pages gone.
    assert.equal(next.past.length, 0);
  });

  test('a file opened again with another number of pages is fresh', () => {
    const before = files(['a', 1, 3]);
    const board = apply(boardOf(fresh(before[0])), {
      do: 'turn',
      keys: ['a-0'],
      by: 90,
    });
    const next = followFiles(
      historyOf(board),
      before,
      files(['a', 1, 4]),
      fresh,
    );
    assert.equal(next.now.pages.length, 4);
    assert.ok(next.now.pages.every((page) => page.turn === 0));
  });
});

describe('what a save of the Board would make', () => {
  const { slots, board } = twoFiles();
  const work = (each: Board) => workOf(keepBoard(each, slots));

  test('choosing pages, or their keys, changes nothing', () => {
    assert.equal(
      work({ ...board, selected: ['a-0'], focus: 'a-0' }),
      work(board),
    );
    assert.equal(
      work({
        ...board,
        pages: board.pages.map((page) => ({ ...page, key: `${page.key}x` })),
      }),
      work(board),
    );
  });

  test('an order, a turn, a page fewer or a cut does', () => {
    const seen = new Set([
      work(board),
      work(apply(board, { do: 'move', keys: ['b-1'], before: 'a-0' })),
      work(apply(board, { do: 'turn', keys: ['a-0'], by: 90 })),
      work(apply(board, { do: 'remove', keys: ['a-0'] })),
      work(apply(board, { do: 'cut', before: 'a-2' })),
      work(apply(board, { do: 'blank', before: null })),
    ]);
    assert.equal(seen.size, 6);
  });

  test('the same in another place, after the files open again', () => {
    const back = restoreBoard(keepBoard(board, slots), reopened)!;
    assert.equal(workOf(keepBoard(back, reopened)), work(board));
  });
});

describe('the strip', () => {
  const job = (fields: Partial<StripJob>): StripJob => ({
    id: 'job-1',
    status: 'done',
    progress: null,
    input: 'Lease.pdf',
    outputs: [],
    ...fields,
  });
  const words = { doing: 'Saving', done: 'Saved', detail: '12 pages' };

  test('says nothing before a run', () => {
    assert.equal(stripOf([], words), null);
  });

  test('while under way, how far along it is', () => {
    assert.deepEqual(
      stripOf([job({ status: 'running', progress: 40 })], words),
      { state: 'working', line: 'Saving Lease.pdf…', progress: 40 },
    );
    assert.deepEqual(stripOf([job({ status: 'queued' })], words), {
      state: 'working',
      line: 'Saving Lease.pdf…',
      progress: 0,
    });
    // Several together: their average, once each can tell.
    const two = [
      job({ id: 'a', status: 'running', progress: 50 }),
      job({ id: 'b', status: 'done', outputs: ['x.pdf'] }),
    ];
    assert.deepEqual(stripOf(two, words), {
      state: 'working',
      line: 'Saving 2 files…',
      progress: 75,
    });
    const unknown = [job({ status: 'running', progress: null })];
    assert.equal(
      (stripOf(unknown, words) as { progress: number | null }).progress,
      null,
    );
  });

  test('then what it made', () => {
    const one = stripOf(
      [job({ outputs: ['Lease-organized.pdf'], note: 'Tags were left out.' })],
      words,
    );
    assert.deepEqual(one, {
      state: 'done',
      line: 'Saved Lease-organized.pdf · 12 pages',
      made: [{ jobId: 'job-1', index: 0, name: 'Lease-organized.pdf' }],
      note: 'Tags were left out.',
    });
    const parts = stripOf(
      [job({ outputs: ['Lease-1.pdf', 'Lease-2.pdf', 'Lease-3.pdf'] })],
      words,
    );
    assert.equal(parts?.line, 'Saved 3 PDFs');
    assert.equal(parts?.state === 'done' && parts.made[2].index, 2);
  });

  test('what failed, and why; and a run stopped', () => {
    assert.deepEqual(
      stripOf(
        [
          job({
            status: 'failed',
            error: 'That password is no longer at hand. Type it again.',
          }),
        ],
        words,
      ),
      {
        state: 'failed',
        line: 'That password is no longer at hand. Type it again.',
        made: [],
        note: '',
      },
    );
    assert.equal(
      stripOf([job({ status: 'failed' })], words)?.line,
      'Something went wrong.',
    );
    const partly = stripOf(
      [
        job({ id: 'a', outputs: ['One.pdf'] }),
        job({ id: 'b', input: 'Two.pdf', status: 'failed', error: 'Damaged.' }),
      ],
      words,
    );
    assert.equal(partly?.state, 'partly');
    assert.equal(
      partly?.line,
      'Saved One.pdf · 12 pages · Two.pdf failed: Damaged.',
    );
    assert.equal(stripOf([job({ status: 'cancelled' })], words)?.line, STOPPED);
    // Done with nothing made: what the job said, not that it stopped.
    assert.deepEqual(
      stripOf(
        [
          job({
            status: 'done',
            outputs: [],
            note: 'Already as small as it gets.',
          }),
        ],
        words,
      ),
      {
        state: 'done',
        line: 'Already as small as it gets.',
        made: [],
        note: '',
      },
    );
  });

  /** What the strip says of where what was made was saved, if anything. */
  const savedOf = (said: ReturnType<typeof stripOf>) =>
    said && said.state !== 'working' ? said.saved : undefined;

  test('says why what was made isn’t beside its original, once', () => {
    const pasted =
      'Saved in your Download Folder: the original is in a temporary folder.';
    const away = (id: string, outputs: string[]) =>
      job({
        id,
        outputs,
        savedTo: 'download-folder',
        savedWhy: 'pasted',
      });
    const one = stripOf([away('job-1', ['Lease-small.pdf'])], words);
    assert.equal(one?.state, 'done');
    assert.equal(savedOf(one), pasted);
    // Two files saved away for the same reason say it once.
    const two = stripOf(
      [away('job-1', ['a.pdf']), away('job-2', ['b.pdf'])],
      words,
    );
    assert.equal(savedOf(two), pasted);
    // Said too when some failed and some were made.
    const partly = stripOf(
      [away('job-1', ['a.pdf']), job({ id: 'job-2', status: 'failed' })],
      words,
    );
    assert.equal(partly?.state, 'partly');
    assert.equal(savedOf(partly), pasted);
  });

  test('says nothing of where beside it, or by the setting', () => {
    for (const place of [
      { savedTo: 'beside' },
      { savedTo: 'download-folder', savedWhy: 'setting' },
      {},
    ] as const) {
      const said = stripOf([job({ outputs: ['a.pdf'], ...place })], words);
      assert.equal(said?.state, 'done');
      assert.equal(savedOf(said), undefined);
    }
    // Nor for a run that saved nothing, as a PDF already as small as it
    // gets.
    const none = stripOf(
      [
        job({
          outputs: [],
          note: 'Already as small as it gets.',
          savedTo: 'download-folder',
          savedWhy: 'pasted',
        }),
      ],
      words,
    );
    assert.equal(savedOf(none), undefined);
  });

  test('says where once, in its line, when the run’s note says it too', () => {
    const rest = 'Some pictures were already as small as they get.';
    for (const folder of [
      'Saved in the Download Folder, as Offlane can’t save beside the original.',
      'Saved in the Download Folder, as its files are in different folders.',
      'Saved in the Download Folder, so it isn’t deleted with the original.',
    ]) {
      for (const [note, kept] of [
        [folder, ''],
        [`${folder} ${rest}`, rest],
      ]) {
        const said = stripOf(
          [
            job({
              outputs: ['Lease-small.pdf'],
              note,
              savedTo: 'download-folder',
              savedWhy: 'unwritable',
            }),
          ],
          words,
        );
        // The line says it, wrapping, and is heard with the result; the
        // note shown is the rest, if any.
        assert.equal(
          savedOf(said),
          'Saved in your Download Folder: Offlane can’t save in that folder.',
        );
        assert.equal(said?.state !== 'working' && said?.note, kept);
        const heard = stripHeard(said, '');
        assert.match(heard, /^Saved Lease-small\.pdf · 12 pages /);
        assert.equal(heard.split('Download Folder').length - 1, 1, note);
      }
    }
  });

  test('keeps the note and the line when the note says something else', () => {
    const note = 'Some pictures were already as small as they get.';
    const said = stripOf(
      [
        job({
          outputs: ['Lease-small.pdf'],
          note,
          savedTo: 'download-folder',
          savedWhy: 'unwritable',
        }),
      ],
      words,
    );
    assert.equal(
      savedOf(said),
      'Saved in your Download Folder: Offlane can’t save in that folder.',
    );
    assert.equal(said?.state !== 'working' && said?.note, note);
    assert.match(stripHeard(said, ''), /Download Folder: Offlane can’t save/);
  });

  test('heard: why it failed, or its line, with where when it says so', () => {
    assert.equal(stripHeard(null, ''), '');
    assert.equal(stripHeard(null, 'It didn’t work.'), 'It didn’t work.');
    const beside = stripOf([job({ outputs: ['a.pdf'] })], words);
    assert.equal(stripHeard(beside, ''), 'Saved a.pdf · 12 pages');
    const working = stripOf([job({ status: 'running', progress: 5 })], words);
    assert.equal(stripHeard(working, ''), 'Saving Lease.pdf…');
  });

  test('a run that made nothing says nothing of the Download Folder', () => {
    // A PDF already as small as it gets, in a folder Offlane can't write:
    // nothing went to the Download Folder, so only why nothing was made is
    // said, shown and heard.
    for (const folder of [
      'Saved in the Download Folder, as Offlane can’t save beside the original.',
      'Saved in the Download Folder, as its files are in different folders.',
      'Saved in the Download Folder, so it isn’t deleted with the original.',
    ]) {
      const said = stripOf(
        [
          job({
            outputs: [],
            note: `${folder} Already as small as it gets.`,
            savedTo: 'download-folder',
            savedWhy: 'unwritable',
          }),
        ],
        words,
      );
      assert.deepEqual(said, {
        state: 'done',
        line: 'Already as small as it gets.',
        made: [],
        note: '',
      });
      assert.equal(stripHeard(said, ''), 'Already as small as it gets.');
    }
  });

  test('names what was made by its kind', () => {
    assert.equal(madeNoun(['a.pdf', 'b.PDF']), 'PDFs');
    assert.equal(madeNoun(['a.png', 'b.jpg']), 'pictures');
    assert.equal(madeNoun(['a.png', 'b.pdf']), 'files');
    assert.equal(madeNoun(['a.docx', 'b.md']), 'documents');
    assert.equal(madeNoun(['notes']), 'files');
  });
});

describe('whether a Desk’s work is worth a draft', () => {
  const at = (files: string[], ...choices: unknown[]) => ({
    files,
    choices: choicesText(choices),
  });

  test('not for files only opened, or one of several closed', () => {
    assert.equal(deskTouched(at(['a', 'b']), at(['a', 'b'])), false);
    assert.equal(deskTouched(at(['a', 'b', 'c']), at(['a', 'c'])), false);
  });

  test('for a choice, a file added or another order', () => {
    assert.equal(deskTouched(at(['a'], ''), at(['a'], '1–3')), true);
    assert.equal(deskTouched(at(['a']), at(['a', 'b'])), true);
    assert.equal(deskTouched(at(['a', 'b']), at(['b', 'a'])), true);
  });

  test('a file put in place of all there were is a new start', () => {
    const now = at(['b'], 'Copy');
    assert.equal(startOf(at(['a'], ''), now), now);
    assert.equal(startOf(null, now), now);
    const first = at(['a'], '');
    assert.equal(startOf(first, at(['a', 'b'], '')), first);
  });
});

describe('files given to a Desk', () => {
  test('a one-file Desk holding work offers them a tab of their own', () => {
    assert.equal(
      deskTakes({ several: false, open: true, holding: true }),
      'offer',
    );
    assert.equal(
      deskTakes({ several: false, open: true, holding: false }),
      'add',
    );
    assert.equal(
      deskTakes({ several: false, open: false, holding: true }),
      'add',
    );
    assert.equal(
      deskTakes({ several: true, open: true, holding: true }),
      'add',
    );
  });
});

describe('closing a tab', () => {
  test('with unsaved work asks, and says what would be lost', () => {
    assert.deepEqual(
      closeWords({ runs: [], tabs: 1, unsaved: ['Lease.pdf'] }),
      {
        title: 'Close this tab?',
        body: 'Changes to “Lease.pdf” haven’t been saved. Closing the tab will lose them.',
        confirm: 'Close Without Saving',
      },
    );
    assert.equal(
      closeWords({ runs: [], tabs: 2, unsaved: ['A.pdf', 'B.pdf'] }).body,
      'Changes to 2 files haven’t been saved. Closing these tabs will lose them.',
    );
  });

  test('at work, as before; at work and unsaved, both', () => {
    const runs = [{ verb: 'Saving', name: 'Lease.pdf' }];
    const working = closeWords({ runs, tabs: 1, unsaved: [] });
    assert.equal(working.confirm, 'Stop & Close');
    assert.equal(
      working.body,
      'It’s still saving “Lease.pdf”. Closing the tab will stop it, and what it has done so far will be lost.',
    );
    const both = closeWords({ runs, tabs: 2, unsaved: ['Deed.pdf'] });
    assert.equal(both.title, 'Close 2 tabs?');
    assert.ok(
      both.body.endsWith('Changes to “Deed.pdf” haven’t been saved either.'),
    );
  });
});
