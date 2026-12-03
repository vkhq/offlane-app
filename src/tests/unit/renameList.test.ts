import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  addAnswer,
  nothingKnown,
  renameFiles,
  type RenameInfo,
} from 'offlane-core/shared/rename/info';
import {
  countsLine,
  dropPlace,
  heldReason,
  renameAction,
  rowWords,
  rowsInView,
  rowsToShow,
  scrollToRow,
} from '../../shared/rename/list';
import type { RenameFile } from 'offlane-core/shared/rename/modes';
import { orderFiles } from 'offlane-core/shared/rename/order';
import { checkRenames, planRenames } from 'offlane-core/shared/rename/problems';
import {
  defaultValues,
  inBar,
  parseValues,
  summarizeOptions,
} from 'offlane-core/shared/tools';
import {
  options,
  renameOrder,
  renameSettings,
} from 'offlane-core/tools/files/batch-rename/options';

const info = (
  files: RenameInfo['files'],
  folders: RenameInfo['folders'] = {},
): RenameInfo => ({ files, folders });

const found = (name: string, stamp = 's1', folder = 'f1') => ({
  name,
  folder,
  isFolder: false,
  created: 1000,
  modified: 2000,
  stamp,
});

describe('what the rename list knows of its files', () => {
  test('a file main hasn’t answered for keeps its name, in a folder of its own', () => {
    const files = renameFiles(
      [
        { id: 'a', name: 'one.txt' },
        { id: 'b', name: 'one.txt' },
      ],
      nothingKnown,
      new Map(),
    );
    assert.equal(files[0].name, 'one.txt');
    assert.notEqual(files[0].folder, files[1].folder);
    // So two such rows aren't taken for the same name in one folder.
    const rows = checkRenames(files, ['two.txt', 'two.txt']);
    assert.deepEqual(
      rows.map((row) => row.status),
      ['change', 'change'],
    );
  });

  test('main’s answer gives the folder, dates and the name on disk', () => {
    const known = addAnswer(
      nothingKnown,
      ['a'],
      info([found('Café.txt')], { f1: ['Café.txt', 'x.txt'] }),
    );
    const [file] = renameFiles(
      [{ id: 'a', name: 'Café.txt' }],
      known,
      new Map(),
    );
    assert.equal(file.name, 'Café.txt');
    assert.equal(file.folder, 'f1');
    assert.equal(file.created, 1000);
    assert.equal(file.modified, 2000);
    assert.equal(file.gone, false);
    assert.deepEqual(known.folders.get('f1'), ['Café.txt', 'x.txt']);
  });

  test('a file changed or replaced since it was first seen is gone', () => {
    const seen = new Map<string, string>();
    const listed = [{ id: 'a', name: 'a.txt' }];
    let known = addAnswer(nothingKnown, ['a'], info([found('a.txt', 's1')]));
    assert.equal(renameFiles(listed, known, seen)[0].gone, false);
    known = addAnswer(known, ['a'], info([found('a.txt', 's1')]));
    assert.equal(renameFiles(listed, known, seen)[0].gone, false);
    known = addAnswer(known, ['a'], info([found('a.txt', 's2')]));
    assert.equal(renameFiles(listed, known, seen)[0].gone, true);
  });

  test('a file no longer there is gone', () => {
    const known = addAnswer(nothingKnown, ['a'], info([null]));
    const [file] = renameFiles([{ id: 'a', name: 'a.txt' }], known, new Map());
    assert.equal(file.gone, true);
    const [row] = checkRenames([file], ['b.txt']);
    assert.equal(row.problem, 'gone');
  });

  test('a later answer adds to what is known, by id, whatever the order', () => {
    let known = addAnswer(
      nothingKnown,
      ['a', 'b'],
      info([found('a', 's', 'f1'), found('b', 's', 'f2')], {
        f1: ['a'],
        f2: ['b'],
      }),
    );
    known = addAnswer(
      known,
      ['b'],
      info([found('b', 's', 'f2')], { f2: ['b', 'c'] }),
    );
    assert.equal(known.files.get('a')?.folder, 'f1');
    assert.deepEqual(known.folders.get('f1'), ['a']);
    assert.deepEqual(known.folders.get('f2'), ['b', 'c']);
    // An answer short of files counts the rest as gone, not as unknown.
    known = addAnswer(known, ['a', 'z'], info([found('a')]));
    assert.equal(known.files.get('z'), null);
  });

  test('a name taken in the folder is a problem once main has said so', () => {
    const known = addAnswer(
      nothingKnown,
      ['a'],
      info([found('IMG_1.jpg')], { f1: ['IMG_1.jpg', 'Holiday_1.jpg'] }),
    );
    const files = renameFiles(
      [{ id: 'a', name: 'IMG_1.jpg' }],
      known,
      new Map(),
    );
    const values = {
      ...defaultValues(options),
      find: 'IMG',
      replaceWith: 'Holiday',
    };
    const [row] = planRenames(files, renameSettings(values), known.folders);
    assert.equal(row.newName, 'Holiday_1.jpg');
    assert.equal(row.problem, 'exists');
  });
});

describe('drawing the rename list', () => {
  test('only the rows in view are drawn, with a few each side', () => {
    assert.deepEqual(rowsInView(0, 432, 36, 1000, 6), { first: 0, last: 18 });
    assert.deepEqual(rowsInView(3600, 432, 36, 1000, 6), {
      first: 94,
      last: 118,
    });
    assert.deepEqual(rowsInView(36_000, 432, 36, 1000, 6), {
      first: 994,
      last: 1000,
    });
    assert.deepEqual(rowsInView(0, 432, 36, 0), { first: 0, last: 0 });
    assert.deepEqual(rowsInView(Number.NaN, Number.NaN, 36, 5, 0), {
      first: 0,
      last: 0,
    });
    assert.deepEqual(rowsInView(-50, 100, 36, 5, 0), { first: 0, last: 3 });
  });

  test('a dragged row lands on the row under the pointer, kept in the list', () => {
    assert.equal(dropPlace(0, 36, 10), 0);
    assert.equal(dropPlace(71, 36, 10), 1);
    assert.equal(dropPlace(72, 36, 10), 2);
    assert.equal(dropPlace(-20, 36, 10), 0);
    assert.equal(dropPlace(10_000, 36, 10), 9);
    assert.equal(dropPlace(Number.NaN, 36, 10), 0);
    assert.equal(dropPlace(50, 36, 0), 0);
  });

  test('as many rows show as leave the button in view, from 4 to 12', () => {
    assert.equal(rowsToShow(800, 36), 12);
    assert.equal(rowsToShow(560, 36), 6);
    assert.equal(rowsToShow(200, 36), 4);
    assert.equal(rowsToShow(4000, 36), 12);
    assert.equal(rowsToShow(Number.NaN, 36), 12);
  });

  test('a row reached with the keys is scrolled into view, no further', () => {
    assert.equal(scrollToRow(3, 0, 432, 36), null);
    assert.equal(scrollToRow(12, 0, 432, 36), 36);
    assert.equal(scrollToRow(2, 180, 432, 36), 72);
    assert.equal(scrollToRow(0, 36, 432, 36), 0);
  });
});

describe('the rename list’s words', () => {
  const file = (id: string, isFolder = false): RenameFile => ({
    id,
    folder: 'f',
    name: id,
    isFolder,
  });

  test('the button counts what will change, files or folders', () => {
    const rows = checkRenames(
      [file('a'), file('b'), file('c')],
      ['x', 'y', 'c'],
    );
    assert.equal(renameAction(rows), 'Rename 2 Files');
    assert.equal(
      renameAction(checkRenames([file('a')], ['b'])),
      'Rename 1 File',
    );
    assert.equal(
      renameAction(checkRenames([file('a', true)], ['b'])),
      'Rename 1 Folder',
    );
    assert.equal(
      renameAction(checkRenames([file('a', true), file('b')], ['c', 'd'])),
      'Rename 2 Items',
    );
    assert.equal(renameAction(checkRenames([file('a')], ['a'])), 'Rename');
  });

  test('the foot says how many change and how many have problems', () => {
    const rows = checkRenames(
      [file('a'), file('b'), file('c'), file('d')],
      ['x', 'y', 'c', 'x'],
    );
    assert.equal(countsLine(rows), '2 of 4 will change · 1 problem');
    assert.equal(
      countsLine(checkRenames([file('a'), file('b')], ['x', 'x/'])),
      '1 of 2 will change · 1 problem',
    );
    assert.equal(
      countsLine(checkRenames([file('a'), file('b')], ['/', ':'])),
      '0 of 2 will change · 2 problems',
    );
  });

  test('the button is held, with why, only when nothing would change', () => {
    assert.equal(heldReason(checkRenames([file('a')], ['b'])), null);
    assert.match(
      heldReason(checkRenames([file('a')], ['a'])) ?? '',
      /Nothing would change/,
    );
    assert.match(
      heldReason(checkRenames([file('a'), file('b')], ['/', ':'])) ?? '',
      /None of these/,
    );
    assert.match(heldReason(checkRenames([file('a')], ['/'])) ?? '', /This/);
    assert.equal(heldReason([]), null);
  });

  test('a row says what becomes of it to a screen reader', () => {
    const rows = checkRenames(
      [file('a'), file('b'), file('c')],
      ['x', 'b', '/'],
    );
    assert.equal(rowWords(rows[0]), 'a, becomes x');
    assert.equal(rowWords(rows[1]), 'b, unchanged');
    assert.equal(rowWords(rows[2]), 'c, left as it is: A name can’t contain /');
  });
});

describe('Batch Rename’s options', () => {
  test('every field is set in the list, none in the options bar', () => {
    const values = defaultValues(options);
    for (const key of Object.keys(options))
      assert.equal(inBar(options, key, values), false, key);
  });

  test('they start as Finder’s Rename does: nothing changes until typed', () => {
    const values = defaultValues(options);
    assert.equal(values.mode, 'Replace Text');
    const settings = renameSettings(values);
    assert.equal(settings.mode, 'replace');
    assert.equal(settings.find, '');
    assert.equal(renameOrder(values), 'added');
  });

  test('values become the settings names are worked out with', () => {
    const settings = renameSettings(
      parseValues(options, {
        mode: 'Format',
        format: 'Name and Counter',
        name: 'Trip',
        where: 'Before Name',
        startAt: 7,
        case: 'UPPERCASE',
        includeExtension: true,
        order: 'Date Modified',
      }),
    );
    assert.equal(settings.mode, 'format');
    assert.equal(settings.format, 'counter');
    assert.equal(settings.customFormat, 'Trip');
    assert.equal(settings.formatWhere, 'before');
    assert.equal(settings.startAt, 7);
    assert.equal(settings.case, 'upper');
    assert.equal(settings.includeExtension, true);
    const add = renameSettings(
      parseValues(options, {
        mode: 'Add Text',
        addText: ' copy',
        addWhere: 'Before Name',
      }),
    );
    assert.equal(add.mode, 'add');
    assert.equal(add.addText, ' copy');
    assert.equal(add.addWhere, 'before');
    assert.equal(
      renameOrder(parseValues(options, { order: 'Date Created' })),
      'created',
    );
  });

  test('values from the page are checked: unknown choices fall back', () => {
    const values = parseValues(options, {
      mode: 'Delete Everything',
      case: 'sHoUt',
      startAt: 'many',
      find: 7,
      order: 'Size',
    });
    assert.equal(values.mode, 'Replace Text');
    assert.equal(values.case, 'Unchanged');
    assert.equal(values.startAt, 1);
    assert.equal(values.find, '');
    assert.equal(values.order, 'As Added');
  });

  test('History says the chosen mode’s fields, and leaves out what changes nothing', () => {
    const values = parseValues(options, {
      mode: 'Replace Text',
      find: 'IMG_',
      replaceWith: 'Holiday',
      addText: 'never shown',
    });
    assert.deepEqual(summarizeOptions(options, values), [
      'Replace Text',
      'IMG_',
      'Holiday',
    ]);
    const sorted = parseValues(options, {
      mode: 'Format',
      case: 'lowercase',
      order: 'Name',
    });
    const summary = summarizeOptions(options, sorted);
    assert.ok(summary.includes('lowercase'));
    assert.ok(summary.includes('By Name'));
    assert.ok(!summary.includes('never shown'));
  });
});

describe('typing in the rename list', () => {
  test('a thousand rows are worked out well within a frame', () => {
    const known = addAnswer(
      nothingKnown,
      Array.from({ length: 1000 }, (_, index) => `id${index}`),
      info(
        Array.from({ length: 1000 }, (_, index) =>
          found(`IMG_${String(index).padStart(4, '0')}.HEIC`, `s${index}`),
        ),
        {
          f1: Array.from(
            { length: 1000 },
            (_, index) => `IMG_${String(index).padStart(4, '0')}.HEIC`,
          ),
        },
      ),
    );
    const listed = Array.from({ length: 1000 }, (_, index) => ({
      id: `id${index}`,
      name: `IMG_${String(index).padStart(4, '0')}.HEIC`,
    }));
    const seen = new Map<string, string>();
    const settings = renameSettings({
      ...defaultValues(options),
      find: 'IMG_',
      replaceWith: 'Holiday ',
      case: 'Title Case',
    });
    // What the list does on each key typed, timed at its best of several
    // tries, as the whole suite runs at once.
    let best = Infinity;
    for (let tries = 0; tries < 8; tries++) {
      const started = performance.now();
      const files = renameFiles(listed, known, seen);
      planRenames(orderFiles(files, 'name'), settings, known.folders);
      best = Math.min(best, performance.now() - started);
    }
    assert.ok(best < 16, `${best.toFixed(1)} ms`);
  });
});
