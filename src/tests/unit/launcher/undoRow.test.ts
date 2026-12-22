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
import {
  isUndoneRow,
  UNDONE_KIND,
  undoneRow,
} from '../../../shared/launcher/undoneRun';
import {
  awaitsUndone,
  rerankPlace,
  undoHoldsPlace,
} from '../../../shared/launcher/rerankHold';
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

describe('the footer under a run’s row once undone', () => {
  const { Footer } =
    require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');
  const foot = (item: LauncherItem) =>
    renderToStaticMarkup(
      createElement(Footer, {
        item,
        toast: null,
        toastCount: 0,
        whole: false,
      }),
    );

  test('offers Dismiss on ↵ and no ⌘K, as the row has no menu', () => {
    const kept = undoneRow(ended(RUN), undoNote(1, 0))!;
    assert.equal(isUndoneRow(kept), true);
    const html = foot(kept);
    assert.match(html, />Dismiss</);
    assert.doesNotMatch(html, />Actions</);
    assert.doesNotMatch(html, />K</);
  });

  test('still offers ⌘K under the run’s own row', () => {
    assert.equal(isUndoneRow(ended(RUN)), false);
    assert.equal(isUndoneRow(app), false);
    assert.match(foot(ended(RUN)), />Actions</);
  });
});

describe('the selection through ⌘Z, in the order the page sees it', () => {
  const command = (id: string): LauncherItem => ({
    id,
    source: 'command',
    title: id,
    actions: ['run'],
  });
  const result = ended(RUN);
  const kept = undoneRow(result, undoNote(1, 0))!;
  // Under the run's row: three rows nothing may start on, then one ↵ opens.
  const under = [command('a'), command('b'), command('c'), app];

  /** The page's selection, as it works it out each time it draws. */
  interface Page {
    rows: LauncherItem[];
    selectedId: string | null;
    awaited: string | null;
    /** Whether a key was pressed this show. */
    pressed: boolean;
  }
  const selected = ({ rows, selectedId, awaited, pressed }: Page) => {
    const chosen = rows.findIndex(({ id }) => id === selectedId);
    return awaitsUndone(selectedId, awaited, chosen)
      ? -1
      : selectedRow({ rows, query: '', chosen, pressed, held: false });
  };
  /** ⌘Z pressed: the row selected then is chosen by its id, and the run's
   *  row, where it has one, is awaited. */
  const press = (page: Page, row: string | null): Page => ({
    ...page,
    // As drawn before the key: the row a run just ended on is selected
    // only until a key is pressed, unless it is then chosen by its id.
    selectedId: page.selectedId ?? page.rows[selected(page)]?.id ?? null,
    awaited: row,
    pressed: true,
  });
  /** Undo answers: what the page does to the selection with `query`
   *  typed, as `undoLatest` does it. */
  const answer = (page: Page, rows: LauncherItem[], query = ''): Page => ({
    rows,
    pressed: true,
    awaited: null,
    selectedId:
      undoHoldsPlace(query) && rerankPlace(selected(page), query) === null
        ? null
        : page.selectedId,
  });

  test('a real undo of the selected row leaves it on the Undone row', () => {
    // The run's row is the starting row, chosen by no key yet.
    let page: Page = {
      rows: [{ ...result, fresh: true }, ...under],
      selectedId: null,
      awaited: null,
      pressed: false,
    };
    assert.equal(selected(page), 0);
    page = press(page, result.id);
    assert.equal(page.selectedId, result.id);
    // The core drops the row, and the list is drawn again, before Undo
    // answers: no row is selected, never the one ↵ opens.
    page = { ...page, rows: under };
    assert.equal(selected(page), -1);
    // Without waiting for the row, it would be that one.
    assert.equal(selected({ ...page, awaited: null }), 3);
    // Undo answers, and the row kept is drawn where the run's was.
    page = answer(page, [kept, ...under]);
    assert.equal(selected(page), 0);
    assert.equal(page.rows[selected(page)], kept);
    // ↵ there only dismisses it.
    assert.deepEqual(kept.actions, ['dismiss']);
  });

  test('with another row selected, it stays on that row', () => {
    let page: Page = {
      rows: [result, ...under],
      selectedId: 'b',
      awaited: null,
      pressed: true,
    };
    page = press(page, result.id);
    page = { ...page, rows: under };
    assert.equal(page.rows[selected(page)]?.id, 'b');
    page = answer(page, [kept, ...under]);
    assert.equal(page.rows[selected(page)]?.id, 'b');
  });

  test('after a refusal it stays on the result, which is still listed', () => {
    // Too late: the core names no run, so no row is awaited, and the
    // list is as it was when Undo answers.
    let page: Page = {
      rows: [result, ...under],
      selectedId: result.id,
      awaited: null,
      pressed: true,
    };
    page = press(page, null);
    assert.equal(selected(page), 0);
    page = answer(page, [result, ...under]);
    assert.equal(page.rows[selected(page)], result);
  });

  test('with no row selected, none is afterwards', () => {
    let page: Page = {
      rows: [result, command('a')],
      selectedId: null,
      awaited: null,
      pressed: true,
    };
    page = press(page, result.id);
    assert.equal(page.selectedId, null);
    page = answer(page, [kept, command('a')]);
    assert.equal(selected(page), -1);
  });

  test('only a selection on the awaited row waits for it', () => {
    assert.equal(awaitsUndone('x', 'x', -1), true);
    assert.equal(awaitsUndone('x', 'x', 2), false);
    assert.equal(awaitsUndone('y', 'x', -1), false);
    assert.equal(awaitsUndone('x', null, -1), false);
    assert.equal(awaitsUndone(null, null, -1), false);
  });

  test('the list keeps its place only where something is typed', () => {
    assert.equal(undoHoldsPlace(''), false);
    assert.equal(undoHoldsPlace('  '), false);
    assert.equal(undoHoldsPlace('saf'), true);
  });

  test('is what the page does: read as ⌘Z is pressed, not let go of after', () => {
    const page = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(
      page,
      /const selected = awaitsUndone\(selectedId, undoAwaited, chosenRow\)\s*\? -1\s*: selectedRow\(/,
    );
    const undo = page.slice(
      page.indexOf('const undoLatest = () =>'),
      page.indexOf('const cancelRun = () =>'),
    );
    const [before, after] = undo.split('.undo()');
    assert.ok(before && after);
    // Before Undo is asked: the row awaited, and the selection by id.
    assert.match(before, /if \(row\) setUndoAwaited\(row\.id\);/);
    assert.match(
      before,
      /const selectedAtPress = selectedItem\.current;\s*setSelectedId\(\(current\) => current \?\? selectedAtPress\);/,
    );
    // As it answers: nothing reads the selection, or lets go of it.
    assert.doesNotMatch(after, /selectedItem\.current|setSelectedId/);
    assert.match(
      after,
      /if \(!view\) \{\s*if \(undoHoldsPlace\(query\)\) holdPlace\(\);\s*else setPlace\(null\);\s*\}/,
    );
    assert.equal(after.match(/setUndoAwaited\(null\)/g)?.length, 2);
  });
});
