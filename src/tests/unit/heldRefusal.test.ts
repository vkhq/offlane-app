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
  heldOffered,
  heldPanelActions,
  heldReselect,
  heldRowLabel,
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
    const second = secondaryOf(item);
    // A refused choice may only open its tool, where its other choices are.
    assert.ok(second === null || second === 'adjust');
    if (second) assert.deepEqual(heldStep(word, second), { step: 'open' });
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
  // The core offers a refused choice ⌘↵ to open its tool; the list doesn't.
  const refused = heldItem(word);

  test('the core’s item for a refused choice still has Adjust', () => {
    assert.deepEqual(refused.actions, ['do', 'adjust']);
  });

  test('as listed, only ↵, so the footer and ⌘↵ offer nothing more', () => {
    const offered = heldOffered(refused);
    assert.deepEqual(offered.actions, ['do']);
    assert.equal(secondaryOf(offered), null);
    assert.equal(rowActionTitle('do', offered), SEE_WHY);
    assert.equal(offered.subtitle, SCAN);
    assert.equal(offered.dimmed, SCAN);
  });

  test('a row that runs, or waits for its toolkit, keeps Adjust', () => {
    const runs = heldItem(pdfA);
    assert.equal(heldOffered(runs), runs);
    assert.equal(secondaryOf(heldOffered(runs)), 'adjust');
    const waits = heldItem(
      row('convert-video:mov', 'Convert to MOV', {
        blocked: { reason: 'Needs the Media toolkit', fix: 'install-toolkit' },
      }),
    );
    assert.equal(heldOffered(waits), waits);
  });

  test('a row that is not held is as it was', () => {
    const tool = {
      id: 'tool:convert-pdf',
      source: 'tool' as const,
      title: 'Convert PDF',
      dimmed: 'Not now',
      actions: ['open' as const, 'adjust' as const],
    };
    assert.equal(heldOffered(tool), tool);
  });

  test('the ⌘K panel lists See Why, Pin and Hide, but no Adjust', () => {
    const all = [
      { id: 'do', title: SEE_WHY },
      { id: 'adjust', title: 'Adjust' },
      { id: 'pin', title: 'Pin' },
      { id: 'hide-item', title: 'Hide from Launcher' },
    ] as const;
    assert.deepEqual(
      heldPanelActions(refused, all).map(({ id }) => id),
      ['do', 'pin', 'hide-item'],
    );
    assert.deepEqual(
      heldPanelActions(heldItem(pdfA), all).map(({ id }) => id),
      ['do', 'adjust', 'pin', 'hide-item'],
    );
  });

  test('every row of a scan is listed, refused ones included', () => {
    const excel = row('convert-pdf:xlsx', 'Convert PDF to Excel', {
      blocked: { reason: SCAN },
    });
    const listed = heldSections(state([extract, pdfA, word, excel]), '')
      .flatMap(({ items }) => items)
      .map(heldOffered);
    assert.deepEqual(
      listed.map(({ id }) => id),
      [extract.id, pdfA.id, word.id, excel.id],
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
