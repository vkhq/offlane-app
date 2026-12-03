// A PDF's bookmarks in the Viewer's column: several PDFs' together, each
// going to the first place its page is shown, what shows as parts open and
// close, the one the view is in, and the keys of a tree.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  bookmarksFor,
  currentRow,
  openAtFirst,
  outlineKey,
  outlineRows,
  parentRow,
  placesOf,
} from '../../../shared/pdf/outlineView';
import type { OutlineItem } from 'offlane-core/shared/pdf/text';

const a = 'doc_aaaaaaaaaaaaaaaa';
const b = 'doc_bbbbbbbbbbbbbbbb';

const item = (
  title: string,
  page: number | null,
  down: OutlineItem[] = [],
  open = false,
): OutlineItem => ({ title, page, open, down });

const book: OutlineItem[] = [
  item('Part One', 0, [item('Chapter 1', 0), item('Chapter 2', 1)], true),
  item('Part Two', 2, [item('Chapter 3', 3, [item('Deep', 3)])]),
  item('Web', null),
];

describe('bookmarks of the Viewer’s PDFs', () => {
  test('one PDF’s are its own; several are each under their name', () => {
    const one = bookmarksFor([{ doc: a, name: 'A.pdf', items: book }]);
    assert.deepEqual(
      one.map((each) => each.title),
      ['Part One', 'Part Two', 'Web'],
    );
    const two = bookmarksFor([
      { doc: a, name: 'A.pdf', items: book },
      { doc: b, name: 'Empty.pdf', items: [] },
      { doc: b, name: 'B.pdf', items: [item('Intro', 1)] },
    ]);
    assert.deepEqual(
      two.map((each) => [each.title, each.doc, each.page]),
      [
        ['A.pdf', a, 0],
        ['B.pdf', b, 0],
      ],
    );
    assert.equal(two[1].down[0].doc, b);
    assert.deepEqual(bookmarksFor([]), []);
  });

  test('a page goes to the first place it is shown', () => {
    const places = placesOf([
      { doc: a, page: 2 },
      { doc: null, page: 0 },
      { doc: a, page: 0 },
      { doc: a, page: 2 },
      { doc: b, page: 0 },
    ]);
    assert.equal(places.get(`${a}:2`), 0);
    assert.equal(places.get(`${a}:0`), 2);
    assert.equal(places.get(`${b}:0`), 4);
    assert.equal(places.get(`${a}:1`), undefined);
  });
});

describe('the tree', () => {
  const items = bookmarksFor([{ doc: a, name: 'A.pdf', items: book }]);
  const places = placesOf([0, 1, 2, 3].map((page) => ({ doc: a, page })));

  test('opens as the PDF says; closed parts hide what is under them', () => {
    const opened = openAtFirst(items);
    assert.deepEqual([...opened], ['0']);
    const rows = outlineRows(items, opened, places);
    assert.deepEqual(
      rows.map((row) => [row.key, row.title, row.depth, row.place, row.open]),
      [
        ['0', 'Part One', 0, 0, true],
        ['0.0', 'Chapter 1', 1, 0, false],
        ['0.1', 'Chapter 2', 1, 1, false],
        ['1', 'Part Two', 0, 2, false],
        ['2', 'Web', 0, null, false],
      ],
    );
    const all = outlineRows(items, new Set(['0', '1', '1.0']), places);
    assert.deepEqual(
      all.map((row) => row.title),
      [
        'Part One',
        'Chapter 1',
        'Chapter 2',
        'Part Two',
        'Chapter 3',
        'Deep',
        'Web',
      ],
    );
  });

  test('a page not shown goes nowhere; an empty title has words', () => {
    const fewer = placesOf([{ doc: a, page: 3 }]);
    const rows = outlineRows(
      bookmarksFor([{ doc: a, name: 'A', items: [item('', 3), item('x', 0)] }]),
      new Set(),
      fewer,
    );
    assert.deepEqual(
      rows.map((row) => [row.title, row.place]),
      [
        ['Untitled', 0],
        ['x', null],
      ],
    );
  });

  test('the one the view is in: the last at or before its page', () => {
    const rows = outlineRows(items, new Set(['0', '1']), places);
    // Part One and Chapter 1 both go to page 0: the later, nearer one.
    assert.equal(rows[currentRow(rows, 0)].title, 'Chapter 1');
    assert.equal(rows[currentRow(rows, 1)].title, 'Chapter 2');
    assert.equal(rows[currentRow(rows, 3)].title, 'Chapter 3');
    // With Part Two closed, it stands for what is in it.
    const closed = outlineRows(items, new Set(['0']), places);
    assert.equal(closed[currentRow(closed, 3)].title, 'Part Two');
    assert.equal(currentRow([], 3), -1);
  });

  test('keys, as in any tree', () => {
    const rows = outlineRows(items, new Set(['0']), places);
    assert.deepEqual(outlineKey('ArrowDown', rows, 0), { do: 'focus', at: 1 });
    assert.deepEqual(outlineKey('ArrowDown', rows, 4), { do: 'focus', at: 4 });
    assert.deepEqual(outlineKey('ArrowUp', rows, 0), { do: 'focus', at: 0 });
    assert.deepEqual(outlineKey('End', rows, 0), { do: 'focus', at: 4 });
    assert.deepEqual(outlineKey('Home', rows, 3), { do: 'focus', at: 0 });
    // → opens a closed part, then goes into it.
    assert.deepEqual(outlineKey('ArrowRight', rows, 3), {
      do: 'open',
      key: '1',
    });
    assert.deepEqual(outlineKey('ArrowRight', rows, 0), { do: 'focus', at: 1 });
    assert.equal(outlineKey('ArrowRight', rows, 1), null);
    // ← closes an open part, or goes up to the one it is in.
    assert.deepEqual(outlineKey('ArrowLeft', rows, 0), {
      do: 'close',
      key: '0',
    });
    assert.deepEqual(outlineKey('ArrowLeft', rows, 2), { do: 'focus', at: 0 });
    assert.equal(outlineKey('ArrowLeft', rows, 3), null);
    assert.equal(parentRow(rows, 2), 0);
    assert.equal(parentRow(rows, 3), -1);
    // ↵ and Space go to the page; one that goes nowhere does nothing.
    assert.deepEqual(outlineKey('Enter', rows, 2), { do: 'go', place: 1 });
    assert.deepEqual(outlineKey(' ', rows, 3), { do: 'go', place: 2 });
    assert.equal(outlineKey('Enter', rows, 4), null);
    assert.equal(outlineKey('x', rows, 0), null);
    assert.equal(outlineKey('ArrowDown', [], 0), null);
  });
});
