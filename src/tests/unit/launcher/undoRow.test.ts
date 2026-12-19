// SPDX-License-Identifier: GPL-3.0-or-later
// A run that ended as the panel was hidden, reopened within its time, has a
// row under Just Finished and no card; ⌘Z still undoes it, so its row says
// "⌘Z to Undo" while the core names that run, as its card would.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  type FinishedRun,
  finishedItem,
  runItemId,
} from 'offlane-core/shared/launcher/finished';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { UNDO_KEY_MS } from 'offlane-core/shared/launcher/undo';
import { undoNote } from 'offlane-core/shared/launcher/undo';
import {
  drawnRuns,
  UNDO_HINT,
  undoHint,
} from '../../../shared/launcher/undoHint';
import { UNDONE_KIND, undoneRow } from '../../../shared/launcher/undoneRun';
import { staysOnUndone } from '../../../shared/launcher/rerankHold';
import { selectedRow } from '../../../shared/launcher/screenRows';
import { otherArt } from '../../../renderer/launcher/rowArt';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { ResultList, resultUndoId, runArt } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

const T = 1_766_000_000_000;
const RUN = '0b5c2a4e-8f1d-4c3a-9e7b-2d6f8a1c3e5b';
const OTHER = '7e3f1b2c-4a5d-4e6f-8a9b-0c1d2e3f4a5b';

const ended = (id: string, more: Partial<FinishedRun> = {}): LauncherItem =>
  finishedItem({
    id,
    title: 'Muted clip.mov',
    detail: 'Saved as clip muted.mov (4.2 MB).',
    state: 'done',
    made: 1,
    endedAt: T,
    carded: false,
    seen: false,
    retry: false,
    undo: true,
    ...more,
  });

const app: LauncherItem = {
  id: 'app:/Applications/Safari.app',
  source: 'app',
  title: 'Safari',
  actions: ['open'],
};

const draw = (undoRow: string | null) =>
  renderToStaticMarkup(
    createElement(ResultList, {
      sections: [
        { heading: 'Just Finished', items: [ended(RUN), ended(OTHER)] },
        { heading: 'Suggestions', items: [app] },
      ],
      selected: 0,
      onSelect: () => {},
      onRun: () => {},
      undoRow,
    }),
  );

/** The ids of the rows that say ⌘Z undoes them. */
const saying = (html: string) =>
  html
    .split('data-item="')
    .slice(1)
    .filter((row) => row.includes(`>${UNDO_HINT}</span>`))
    .map((row) => row.slice(0, row.indexOf('"')));

describe('a Just Finished row ⌘Z would undo', () => {
  test('counts as drawn, so the core’s run is named though it has no card', () => {
    assert.deepEqual(drawnRuns([ended(RUN), app, ended(OTHER)]), [RUN, OTHER]);
    const next = { what: 'run' as const, runId: RUN, until: T + UNDO_KEY_MS };
    const facts = {
      next,
      now: T + 1000,
      typed: false,
      lastEdit: 0,
      lastHide: null,
      keys: 'search' as const,
      pressed: [],
    };
    assert.equal(undoHint({ ...facts, shown: [] }).runId, null);
    assert.equal(
      undoHint({ ...facts, shown: drawnRuns([ended(RUN)]) }).runId,
      RUN,
    );
  });

  test('says ⌘Z to Undo, and on that row alone', () => {
    assert.deepEqual(saying(draw(runItemId(RUN))), [runItemId(RUN)]);
    assert.deepEqual(saying(draw(runItemId(OTHER))), [runItemId(OTHER)]);
    assert.deepEqual(saying(draw(null)), []);
  });

  test('is read with it, and its button is described by it', () => {
    const html = draw(runItemId(RUN));
    const row = html.split('data-item="').find((one) => one.startsWith('run:'));
    assert.ok(row);
    // The row's spoken name ends with it.
    assert.match(
      row,
      /<span id="launcher-result-0-name" hidden="">[^<]*, ⌘Z to Undo<\/span>/,
    );
    // The note's own full stop is not read before the comma.
    assert.match(
      row,
      /hidden="">Muted clip\.mov, Saved as clip muted\.mov \(4\.2 MB\), ⌘Z to Undo<\/span>/,
    );
    // Its button is described by its title and by the words.
    assert.match(
      row,
      new RegExp(
        `aria-describedby="launcher-result-0-title ${resultUndoId(0)}"`,
      ),
    );
    assert.match(row, new RegExp(`id="${resultUndoId(0)}"`));
    // The row without it is read and described as before.
    const plain = draw(null).split('data-item="')[1]!;
    assert.doesNotMatch(plain, /⌘Z to Undo/);
    assert.match(plain, /aria-describedby="launcher-result-0-title"/);
  });

  test('keeps the row’s height: the words sit in its one line, at its right', () => {
    const row = draw(runItemId(RUN)).split('data-item="')[1]!;
    assert.match(row, /class="flex h-launcher-row /);
    assert.match(
      row,
      /<span id="launcher-result-0-undo" data-undo-hint="true" class="ml-auto shrink-0 whitespace-nowrap /,
    );
  });

  test('is the row the page names, of the runs it draws as rows', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(
      app,
      /const runRows = dropItems\.length > 0 \? \[\] : drawnRuns\(rows\);/,
    );
    assert.match(
      app,
      /shown: \[\.\.\.jobs\.map\(\(\{ id \}\) => id\), \.\.\.runRows\]/,
    );
    assert.match(
      app,
      /undoRow=\{\s*hint\.runId !== null && runRows\.includes\(hint\.runId\)\s*\? runItemId\(hint\.runId\)\s*: null\s*\}/,
    );
  });
});

describe('a run’s row once Undo has moved what it saved', () => {
  test('stays under Just Finished, saying so, with no ⌘Z of its own', () => {
    const kept = undoneRow(ended(RUN), undoNote(1, 0));
    assert.ok(kept);
    const markup = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Just Finished', items: [kept, ended(OTHER)] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
        undoRow: null,
      }),
    );
    assert.match(markup, />Muted clip\.mov</);
    assert.match(markup, />Undone: clip muted\.mov moved to the Trash</);
  });

  test('says it is undone, with a quiet undo arrow, not a result’s tick', () => {
    const kept = undoneRow(ended(RUN), undoNote(1, 0));
    assert.ok(kept);
    assert.equal(kept.label, UNDONE_KIND);
    assert.equal(UNDONE_KIND, 'Undone');
    assert.equal(runArt(kept), otherArt.undone);
    assert.equal(otherArt.undone.tile, 'quiet');
    // The core's row it was, which saved what it made, has the tick.
    assert.equal(runArt(ended(RUN)), otherArt.done);
    const markup = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Just Finished', items: [kept] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
        undoRow: null,
      }),
    );
    // At its right: "Undone", never "Result".
    assert.match(markup, />Undone<\/span>/);
    assert.doesNotMatch(markup, />Result</);
    // Its note says "Undone:" first, so the kind isn't read twice.
    assert.match(markup, /<span aria-hidden="true"[^>]*>Undone<\/span>/);
    // Its picture is the undo arrow, not the tick.
    const [[, tick]] = otherArt.done.marks;
    const [[, arrow]] = otherArt.undone.marks;
    assert.ok(markup.includes(arrow));
    assert.ok(!markup.includes(tick));
  });

  test('is kept by the page from ⌘Z, and from the row’s own Undo', () => {
    const page = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const undo = page.slice(
      page.indexOf('const undoLatest = () =>'),
      page.indexOf('const cancelRun = () =>'),
    );
    // ⌘Z for the run the core names, whose card has gone.
    assert.match(undo, /runItemId\(undoNext\.runId\)/);
    assert.match(undo, /undoneRow\(row, said, rowBelow\)/);
    // ⌘K's Undo on the row.
    const run = page.slice(
      page.indexOf('const run = ('),
      page.indexOf('const jobAction = ('),
    );
    assert.match(run, /chosen === 'undo'/);
    assert.match(run, /undoneRow\(item, result\.toast, undoing\.below\)/);
    // Its Dismiss is the page's own, as the core has no such row.
    assert.match(run, /undoneRowIds\.includes\(item\.id\)/);
    // Forgotten as the panel hides, with the undone cards.
    assert.match(page, /setUndone\(\[\]\);\s*setUndoneRows\(\[\]\);/);
  });
});

describe('the selection once ⌘Z has undone a selected row’s run', () => {
  const command = (id: string): LauncherItem => ({
    id,
    source: 'command',
    title: id,
    actions: ['run'],
  });
  const kept = undoneRow(ended(RUN), undoNote(1, 0))!;
  // The undone row, three rows nothing may start on, then one ↵ opens.
  const rows = [kept, command('a'), command('b'), command('c'), app];
  const at = (selectedId: string | null) =>
    selectedRow({
      rows,
      query: '',
      chosen: rows.findIndex(({ id }) => id === selectedId),
      pressed: true,
      held: false,
    });

  test('stays on the undone row, which ↵ only dismisses', () => {
    const stays = staysOnUndone(runItemId(RUN), runItemId(RUN));
    assert.equal(stays, kept.id);
    // Dismiss is all the kept row offers, so it is all ↵ does there.
    assert.deepEqual(kept.actions, ['dismiss']);
    assert.equal(at(stays), 0);
    // Let go of, it would be the first row ↵ opens, further down.
    assert.equal(at(null), 4);
  });

  test('is chosen afresh where another row was selected, or none', () => {
    assert.equal(staysOnUndone(app.id, runItemId(RUN)), null);
    assert.equal(staysOnUndone(null, runItemId(RUN)), null);
    // ⌘Z that was for no row, as for a card's run or a hidden row.
    assert.equal(staysOnUndone(runItemId(RUN), undefined), null);
    assert.equal(staysOnUndone(null, undefined), null);
  });

  test('is kept by the page as Undo answers, outside a view', () => {
    const page = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const undo = page.slice(
      page.indexOf('const undoLatest = () =>'),
      page.indexOf('const cancelRun = () =>'),
    );
    assert.match(
      undo,
      /const stays = staysOnUndone\(selectedItem\.current, row\?\.id\);/,
    );
    assert.match(
      undo,
      /else if \(stays !== null\) \{\s*setPlace\(null\);\s*setSelectedId\(stays\);\s*\} else holdPlace\(\);/,
    );
  });
});
