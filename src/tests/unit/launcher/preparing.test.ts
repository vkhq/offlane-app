// "Preparing Offlane…" in the Classic launcher: read from the core's search
// answer, drawn first above the main results only, gone once an answer has
// none, and asked for again while the panel shows the main results, or the
// files view says how far the first look is.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ACCESS_LOST_NOTE,
  CAPPED_NOTE,
  listingNote,
  NO_INDEX_NOTE,
  PREPARING_TITLE,
  preparingLine,
} from 'offlane-core/shared/launcher/fileIndex';
import {
  type ListShowing,
  preparingOf,
  preparingRow,
  isListingNote,
  searchesOnChange,
} from '../../../shared/launcher/preparing';

/** The main results, nothing else over them. */
const main: ListShowing = {
  scope: null,
  held: false,
  toolFirst: false,
  view: false,
  dropping: false,
};

describe('the status in the core’s answer', () => {
  test('a count of files listed so far', () => {
    assert.deepEqual(
      preparingOf({ requestId: 1, items: [], preparing: { files: 34000 } }),
      { files: 34000 },
    );
    assert.deepEqual(preparingOf({ preparing: { files: 0 } }), { files: 0 });
  });

  test('none in the answer is none: the look has ended, or never ran', () => {
    assert.equal(preparingOf({ requestId: 1, items: [] }), null);
    assert.equal(preparingOf({ preparing: null }), null);
  });

  test('a broken answer shows nothing rather than a wrong count', () => {
    for (const broken of [
      null,
      'preparing',
      { preparing: 'yes' },
      { preparing: {} },
      { preparing: { files: '34000' } },
      { preparing: { files: -1 } },
      { preparing: { files: 1.5 } },
      { preparing: { files: Number.NaN } },
      { preparing: { files: Number.POSITIVE_INFINITY } },
      { preparing: { files: 1e12 } },
    ]) {
      assert.equal(preparingOf(broken), null, JSON.stringify(broken));
    }
  });
});

describe('where the line is drawn', () => {
  test('first in the main results: the core’s title and line', () => {
    assert.deepEqual(preparingRow({ files: 34000 }, main), {
      title: PREPARING_TITLE,
      line: preparingLine(34000),
    });
    assert.equal(
      preparingRow({ files: 34000 }, main)?.line,
      'Listing your files · 34,000 so far',
    );
    assert.equal(
      preparingRow({ files: 34000 }, main)?.title,
      'Preparing Offlane…',
    );
  });

  test('gone as soon as the answer has none', () => {
    assert.equal(preparingRow(null, main), null);
  });

  test('never in the files view, which has its own line', () => {
    assert.equal(
      preparingRow({ files: 10 }, { ...main, scope: 'files' }),
      null,
    );
  });

  test('never over anything else the list shows', () => {
    for (const scope of ['apps', 'clipboard', 'outputs'] as const) {
      assert.equal(
        preparingRow({ files: 10 }, { ...main, scope }),
        null,
        scope,
      );
    }
    for (const over of ['held', 'toolFirst', 'view', 'dropping'] as const) {
      assert.equal(
        preparingRow({ files: 10 }, { ...main, [over]: true }),
        null,
        over,
      );
    }
  });
});

describe('when the page asks again', () => {
  test('while the panel shows the main results', () => {
    assert.equal(searchesOnChange(true, main), true);
  });

  test('not while it is hidden: it searches afresh as it shows', () => {
    assert.equal(searchesOnChange(false, main), false);
  });

  test('not in the files view, nor over anything else', () => {
    assert.equal(searchesOnChange(true, { ...main, scope: 'files' }), false);
    for (const over of ['held', 'toolFirst', 'view', 'dropping'] as const) {
      assert.equal(searchesOnChange(true, { ...main, [over]: true }), false);
    }
  });
});

describe('the files view while the first look runs', () => {
  const filesView: ListShowing = { ...main, scope: 'files' };

  test('its line is the core’s “Listing your files…”, at any count', () => {
    for (const files of [0, 7, 48210, 1234567]) {
      assert.equal(isListingNote(listingNote(files)), true);
    }
  });

  test('no other line is: lost access, too many, no index, or none', () => {
    for (const note of [
      ACCESS_LOST_NOTE,
      CAPPED_NOTE,
      NO_INDEX_NOTE,
      'Listing your files… many so far',
      '',
      undefined,
    ]) {
      assert.equal(isListingNote(note), false, String(note));
    }
  });

  test('is searched again as the count changes, while it shows', () => {
    assert.equal(searchesOnChange(true, filesView, listingNote(34000)), true);
  });

  test('not with another line, or none, nor while the panel is hidden', () => {
    assert.equal(searchesOnChange(true, filesView, ACCESS_LOST_NOTE), false);
    assert.equal(searchesOnChange(true, filesView, undefined), false);
    assert.equal(searchesOnChange(false, filesView, listingNote(34000)), false);
  });

  test('not under a view, nor during a drag', () => {
    for (const over of ['view', 'dropping'] as const) {
      assert.equal(
        searchesOnChange(true, { ...filesView, [over]: true }, listingNote(1)),
        false,
      );
    }
  });

  test('with the page’s search mocked: its count moves, and the line goes when the look ends', async () => {
    // The core's index, looking through the person's files: each change it
    // publishes is a new count, and the last is the look's end.
    const looks = [0, 21000, 48210, null];
    let at = 0;
    let searches = 0;
    const search = async (query: string) => {
      assert.equal(query, 'f ');
      searches += 1;
      const files = looks[at];
      return {
        items: files === null ? [{ id: 'file:/a', title: 'a' }] : [],
        note: files === null ? undefined : listingNote(files),
      };
    };
    // The page: shown, in the files view with nothing typed.
    let shown = await search('f ');
    const notes = [shown.note];
    while (at < looks.length - 1) {
      at += 1;
      // The core says the settings changed.
      if (searchesOnChange(true, filesView, shown.note)) {
        shown = await search('f ');
        notes.push(shown.note);
      }
    }
    assert.equal(searches, looks.length);
    assert.deepEqual(notes, [
      listingNote(0),
      listingNote(21000),
      listingNote(48210),
      undefined,
    ]);
    assert.equal(shown.items.length, 1);
    // Done: a later change searches nothing more.
    assert.equal(searchesOnChange(true, filesView, shown.note), false);
  });
});
