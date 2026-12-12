// "Preparing Offlane…" in the Classic launcher: read from the core's search
// answer, drawn first above the main results only, gone once an answer has
// none, and asked for again only while the panel shows the main results.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  PREPARING_TITLE,
  preparingLine,
} from 'offlane-core/shared/launcher/fileIndex';
import {
  type ListShowing,
  preparingOf,
  preparingRow,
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
