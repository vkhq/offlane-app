// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { secondaryOf } from 'offlane-core/shared/launcher/commands';
import {
  heldItem,
  heldRowId,
  heldSections,
  type HeldRow,
  type HeldState,
  SEE_WHY,
} from 'offlane-core/shared/launcher/held';
import { heldStep } from 'offlane-core/shared/launcher/heldRows';
import {
  heldReselect,
  heldRowLabel,
  heldStart,
} from '../../shared/launcher/heldRefusal';
import { heldSavesAsk } from '../../shared/launcher/heldSavesTo';
import { rowActionTitle } from '../../shared/launcher/rowAction';

const SCAN =
  'scan.pdf is a scan: its pages are pictures with no text to convert.';

const row = (
  key: string,
  title: string,
  more: Partial<HeldRow> = {},
): HeldRow => ({
  id: heldRowId('h1', key),
  toolId: key.split(':')[0],
  ...(key.includes(':') && { choice: key.split(':')[1] }),
  title,
  section: 'now',
  does: 'run',
  ...more,
});

const state = (rows: HeldRow[], id = 'h1'): HeldState => ({
  id,
  what: 'files',
  origin: 'drop',
  label: 'scan.pdf',
  kind: 'pdf',
  count: 1,
  rows,
});

/** A scan's rows as the core sends them: what needs text refused, with no
 *  fix, and what doesn't still offered. */
const word = row('convert-pdf:docx', 'Convert PDF to Word', {
  blocked: { reason: SCAN },
});
const pdfA = row('convert-pdf:pdfa', 'Convert PDF to PDF/A');
const extract = row('extract-text', 'Extract Text');

describe('a held row refused for the files', () => {
  const item = heldItem(word);

  test('says why in its row, dimmed, and nothing of running', () => {
    assert.equal(item.subtitle, SCAN);
    assert.equal(item.dimmed, SCAN);
    assert.equal(item.does, undefined);
    assert.equal(heldRowLabel(item), '');
  });

  test('↵ is called See Why in the footer, and only says why', () => {
    assert.equal(item.actions[0], 'do');
    assert.equal(rowActionTitle('do', item), SEE_WHY);
    assert.deepEqual(heldStep(word, 'do'), { step: 'say', note: SCAN });
  });

  test('⌘↵ runs nothing, and no run is said to save anywhere', () => {
    // A refused choice has nothing to adjust: ⌘↵ only says why too.
    assert.equal(secondaryOf(item), null);
    assert.equal(heldSavesAsk(item, false), null);
    assert.equal(heldSavesAsk(item, true), null);
  });

  test('a row that runs still says Run, and its tool’s word in the footer', () => {
    const runs = heldItem(pdfA);
    assert.equal(runs.subtitle, undefined);
    assert.equal(heldRowLabel(runs), 'Run');
    assert.notEqual(rowActionTitle('do', runs), SEE_WHY);
    assert.deepEqual(heldSavesAsk(runs, false), { row: pdfA.id });
  });

  test('one waiting for its toolkit still opens its tool, not See Why', () => {
    const waits = heldItem(
      row('convert-video:mov', 'Convert to MOV', {
        blocked: { reason: 'Needs the Media toolkit', fix: 'install-toolkit' },
      }),
    );
    assert.equal(waits.does, 'run');
    assert.notEqual(rowActionTitle('do', waits), SEE_WHY);
  });

  test('rows not held, and held files, say what kind they are', () => {
    assert.equal(
      heldRowLabel({ source: 'tool', dimmed: 'Not now', does: undefined }),
      undefined,
    );
    const copy = heldItem({
      id: heldRowId('h1', 'file:copy-file'),
      file: 'copy-file',
      title: 'Copy',
      section: 'file',
      does: 'run',
    });
    assert.equal(heldRowLabel(copy), undefined);
  });

  test('is listed with its reason in the held sections', () => {
    const [now] = heldSections(state([extract, pdfA, word]), '');
    const listed = now.items.find(({ id }) => id === word.id);
    assert.equal(listed?.subtitle, SCAN);
    assert.equal(listed?.does, undefined);
  });
});

describe('what a refused held row offers', () => {
  const refused = heldItem(word);

  test('the core’s item for a refused choice has no Adjust', () => {
    assert.deepEqual(refused.actions, ['do']);
    assert.equal(secondaryOf(refused), null);
    assert.equal(rowActionTitle('do', refused), SEE_WHY);
    assert.deepEqual(heldStep(word, 'adjust'), { step: 'say', note: SCAN });
  });

  test('a row that runs keeps Adjust; one waiting for its toolkit opens', () => {
    const runs = heldItem(pdfA);
    assert.deepEqual(runs.actions, ['do', 'adjust']);
    assert.equal(secondaryOf(runs), 'adjust');
    const toolkit = row('convert-video:mov', 'Convert to MOV', {
      blocked: { reason: 'Needs the Media toolkit', fix: 'install-toolkit' },
    });
    assert.deepEqual(heldStep(toolkit, 'adjust'), { step: 'open' });
  });

  test('every row of a scan is listed, refused ones included', () => {
    const excel = row('convert-pdf:xlsx', 'Convert PDF to Excel', {
      blocked: { reason: SCAN },
    });
    const listed = heldSections(
      state([extract, pdfA, word, excel]),
      '',
    ).flatMap(({ items }) => items);
    assert.deepEqual(
      listed.map(({ id }) => id),
      [extract.id, pdfA.id, word.id, excel.id],
    );
    assert.deepEqual(
      listed.map(({ actions }) => actions),
      [['do', 'adjust'], ['do', 'adjust'], ['do'], ['do']],
    );
  });
});

describe('the selection when held rows are pushed again', () => {
  const before = state([extract, { ...word, blocked: undefined }, pdfA]);
  const after = state([extract, word, pdfA]);

  test('moves off a row that has become refused, to the first that runs', () => {
    assert.equal(heldReselect(before, after, word.id), extract.id);
  });

  test('moves to what was done last, before the first that runs', () => {
    const lastAfter = state([extract, word, { ...pdfA, last: true }]);
    assert.equal(heldReselect(before, lastAfter, word.id), pdfA.id);
  });

  test('moves to what was done last even when it opens its tool', () => {
    const opens = row('edit-pdf', 'Edit PDF', { does: 'open', last: true });
    const lastOpens = state([extract, word, opens, pdfA]);
    assert.equal(heldReselect(before, lastOpens, word.id), opens.id);
  });

  test('passes over what was done last when it is not offered as it was', () => {
    const waits = row('compress-pdf', 'Compress PDF', {
      last: true,
      blocked: { reason: 'Needs the toolkit', fix: 'install-toolkit' },
    });
    assert.equal(
      heldReselect(before, state([word, waits, pdfA]), word.id),
      pdfA.id,
    );
    const typedOnly = { ...pdfA, last: true as const, typed: true as const };
    assert.equal(
      heldReselect(before, state([word, typedOnly, extract]), word.id),
      extract.id,
    );
  });

  test('skips rows that only show when typed, file rows and blocked ones', () => {
    const others = state([
      { ...extract, typed: true },
      word,
      row('compress-pdf', 'Compress PDF', {
        blocked: { reason: 'Needs the toolkit', fix: 'install-toolkit' },
      }),
      {
        id: heldRowId('h1', 'file:copy-file'),
        file: 'copy-file',
        title: 'Copy',
        section: 'file',
        does: 'run',
      },
      pdfA,
    ]);
    assert.equal(heldReselect(before, others, word.id), pdfA.id);
  });

  test('skips a row whose ↵ opens its tool rather than runs', () => {
    const opens = row('edit-pdf', 'Edit PDF', { does: 'open' });
    const both = state([opens, word, pdfA]);
    assert.equal(heldReselect(before, both, word.id), pdfA.id);
  });

  test('falls back to the list’s first when nothing runs', () => {
    assert.equal(heldReselect(before, state([word]), word.id), null);
  });

  test('stays on a row that was refused already, or still runs', () => {
    assert.equal(heldReselect(after, after, word.id), undefined);
    assert.equal(heldReselect(before, after, pdfA.id), undefined);
    assert.equal(heldReselect(before, after, extract.id), undefined);
  });

  test('is left alone when something else is held, or nothing', () => {
    assert.equal(
      heldReselect(before, state(after.rows, 'h2'), word.id),
      undefined,
    );
    assert.equal(heldReselect(null, after, word.id), undefined);
    assert.equal(heldReselect(before, null, word.id), undefined);
    assert.equal(heldReselect(before, after, null), undefined);
    assert.equal(heldReselect(before, after, 'tool:other'), undefined);
  });
});

describe('where the selection starts among held rows', () => {
  const done = { ...pdfA, last: true as const };
  const looked = { ...state([extract, word, done]), startAt: extract.id };

  test('held anew: the row the core starts the files at, before what was done last', () => {
    assert.equal(heldStart(null, looked, null), extract.id);
    assert.equal(
      heldStart(state([word], 'h0'), looked, word.id, true),
      extract.id,
    );
  });

  test('held anew with no start: what was done last, or nothing', () => {
    assert.equal(heldStart(null, state([extract, word, done]), null), pdfA.id);
    assert.equal(heldStart(null, state([extract, pdfA]), null), undefined);
    assert.equal(heldStart(null, null, null), undefined);
  });

  test('a start the core can’t offer as it is, or doesn’t list, is passed over', () => {
    const typedOnly = {
      ...state([{ ...extract, typed: true as const }, done]),
      startAt: extract.id,
    };
    assert.equal(heldStart(null, typedOnly, null), pdfA.id);
    const refused = { ...state([word, done]), startAt: word.id };
    assert.equal(heldStart(null, refused, null), pdfA.id);
    const missing = { ...state([pdfA]), startAt: 'held:h1:gone' };
    assert.equal(heldStart(null, missing, null), undefined);
  });

  test('a start named once the files are looked at takes the selection where it started', () => {
    const shown = state([extract, word, done]);
    // On what was done last, as the rows were held.
    assert.equal(heldStart(shown, looked, pdfA.id), extract.id);
    // With nothing done last, on the first row.
    const plain = state([extract, pdfA]);
    const plainLooked = { ...plain, startAt: extract.id };
    assert.equal(heldStart(plain, plainLooked, extract.id), extract.id);
    assert.equal(heldStart(plain, plainLooked, null), extract.id);
  });

  test('but not where the person moved it, nor while typing, nor for the same start', () => {
    const shown = state([extract, word, done, row('rotate-pdf', 'Rotate')]);
    const later = { ...shown, startAt: extract.id };
    assert.equal(heldStart(shown, later, row('rotate-pdf', '').id), undefined);
    assert.equal(heldStart(shown, later, pdfA.id, true), undefined);
    assert.equal(heldStart(later, later, pdfA.id), undefined);
    assert.equal(heldStart(later, shown, pdfA.id), undefined);
    assert.equal(heldStart(later, shown, extract.id, true), undefined);
  });

  test('a start taken away hands the selection back to what was done last, or the first row', () => {
    const shown = state([extract, word, done]);
    const later = { ...shown, startAt: extract.id };
    assert.equal(heldStart(later, shown, extract.id), pdfA.id);
    // With nothing done last, null: the list's first row.
    const plain = state([pdfA, extract]);
    const plainLater = { ...plain, startAt: extract.id };
    assert.equal(heldStart(plainLater, plain, extract.id), null);
    assert.equal(heldStart(plainLater, plain, null), null);
  });

  test('a start that moves, or names a row no longer offered, is followed the same way', () => {
    const shown = state([extract, word, done, row('rotate-pdf', 'Rotate')]);
    const first = { ...shown, startAt: extract.id };
    const moved = { ...shown, startAt: row('rotate-pdf', '').id };
    assert.equal(heldStart(first, moved, extract.id), row('rotate-pdf', '').id);
    const gone = { ...shown, startAt: 'held:h1:gone' };
    assert.equal(heldStart(first, gone, extract.id), pdfA.id);
  });

  test('a start taken away leaves a row the person moved to', () => {
    const shown = state([extract, word, done, row('rotate-pdf', 'Rotate')]);
    const later = { ...shown, startAt: extract.id };
    assert.equal(heldStart(later, shown, row('rotate-pdf', '').id), undefined);
  });
});

describe('the selection moving off a refused row, with a start', () => {
  test('goes to the row the core starts the files at first', () => {
    const before = state([pdfA, { ...word, blocked: undefined }, extract]);
    const after = {
      ...state([pdfA, word, extract, { ...pdfA, id: 'x', last: true }]),
      startAt: extract.id,
    };
    assert.equal(heldReselect(before, after, word.id), extract.id);
  });
});
