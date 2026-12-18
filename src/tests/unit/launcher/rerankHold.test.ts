// After Reset Ranking, Pin, Unpin or Hide from Launcher, the list keeps its
// place: the selection stays at the same index, on whatever row is now
// there, and the list isn't scrolled to the item's new place. The rows are
// drawn as the page draws them, to see that the selected row no longer
// scrolls itself into view while the place is kept.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type {
  LauncherItem,
  RunDone,
  RunResult,
} from 'offlane-core/shared/launcher/types';
import {
  holdAfterRerank,
  holdsPlace,
  keptScroll,
  RERANKS,
} from '../../../shared/launcher/rerankHold';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the list is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

describe('the row selected after a re-rank', () => {
  const rows = ['a', 'b', 'c', 'd'];

  test('stays at the same place, on the row now there', () => {
    assert.equal(holdAfterRerank(2, rows), 2);
    assert.equal(holdAfterRerank(0, rows), 0);
    assert.equal(holdAfterRerank(3, rows), 3);
  });

  test('goes to the last row when the list is shorter', () => {
    assert.equal(holdAfterRerank(3, ['a', 'b']), 1);
    assert.equal(holdAfterRerank(9, ['a']), 0);
  });

  test('is none when nothing is listed', () => {
    assert.equal(holdAfterRerank(2, []), -1);
    assert.equal(holdAfterRerank(0, []), -1);
  });

  test('never comes before the first row', () => {
    assert.equal(holdAfterRerank(-1, rows), 0);
  });
});

describe('the scroll kept after a re-rank', () => {
  test('is as it was while the list is long enough', () => {
    assert.equal(keptScroll(120, 2000, 400), 120);
    assert.equal(keptScroll(0, 2000, 400), 0);
  });

  test('is shortened to the end of a list that got shorter', () => {
    assert.equal(keptScroll(900, 1000, 400), 600);
  });

  test('is none when the list now fits', () => {
    assert.equal(keptScroll(300, 200, 400), 0);
  });
});

describe('which answers keep the place', () => {
  const done = (more: Partial<RunDone> = {}): RunDone => ({
    kind: 'done',
    hide: false,
    toast: 'Ranking reset',
    ...more,
  });

  test('Reset Ranking, Pin, Unpin and Hide from Launcher do', () => {
    assert.deepEqual(
      [...RERANKS].sort(),
      ['hide-item', 'pin', 'reset-ranking', 'unpin'].sort(),
    );
    for (const action of RERANKS)
      assert.equal(holdsPlace(action, done()), true);
  });

  test('none does when the panel hides, now or after its note', () => {
    assert.equal(holdsPlace('reset-ranking', done({ hide: true })), false);
    assert.equal(holdsPlace('pin', done({ thenHide: true })), false);
  });

  test('none does when it asks again, goes back or starts a run', () => {
    assert.equal(holdsPlace('hide-item', done({ confirm: true })), false);
    assert.equal(holdsPlace('unpin', done({ pop: true })), false);
    assert.equal(holdsPlace('pin', done({ job: 'j1' })), false);
  });

  test('a view opened in its place doesn’t', () => {
    const push = {
      kind: 'push',
      viewId: 'v1',
      view: { type: 'list', items: [] },
    } as unknown as RunResult;
    assert.equal(holdsPlace('reset-ranking', push), false);
  });

  test('other actions that leave the panel open don’t', () => {
    assert.equal(holdsPlace('copy-deep-link', done()), false);
    assert.equal(holdsPlace('open', done()), false);
  });
});

/** Every row the list drew, by its props. */
function options(node: ReactNode, found: Record<string, unknown>[] = []) {
  if (Array.isArray(node)) {
    for (const one of node) options(one, found);
  } else if (isValidElement<Record<string, unknown>>(node)) {
    if (node.props.role === 'option') found.push(node.props);
    options(node.props.children as ReactNode, found);
  }
  return found;
}

/** The rows the list draws, selecting the second. */
function drawn(follow?: boolean) {
  const items: LauncherItem[] = ['a', 'b', 'c'].map((id) => ({
    id,
    title: id,
    source: 'snippet',
    actions: ['open'],
  }));
  let tree: ReactNode = null;
  const Probe = () => {
    tree = ResultList({
      sections: [{ heading: 'Results', items }],
      selected: 1,
      onSelect: () => {},
      onRun: () => {},
      ...(follow !== undefined && { follow }),
    });
    return tree;
  };
  renderToStaticMarkup(createElement(Probe));
  return options(tree);
}

describe('scrolling to the selected row', () => {
  // The list's own source, where it follows its selection.
  const source = readFileSync(
    path.join(import.meta.dirname, '../../../renderer/launcher/ResultList.tsx'),
    'utf8',
  );

  test('happens as the selection moves, not on every drawing', () => {
    // No row scrolls itself into view as it is drawn: that scrolled the
    // list again whenever anything above it changed its height.
    for (const row of drawn()) assert.equal(row.ref, undefined);
    assert.match(
      source,
      /useLayoutEffect\(\(\) => \{\s*if \(!follow \|\| selected < 0\) return;\s*document\s*\.getElementById\(resultId\(selected\)\)\s*\?\.scrollIntoView\(\{ block: 'nearest' \}\);\s*\}, \[follow, selected, selectedItem\]\);/,
    );
  });

  test('is skipped while the list keeps its place', () => {
    const rows = drawn(false);
    assert.equal(rows[1]['aria-selected'], true);
    for (const row of rows) assert.equal(row.ref, undefined);
  });
});
