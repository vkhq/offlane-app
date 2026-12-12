// The hover tint on the launcher's rows and cells: lighter than the selected
// row's fill, on every row but the selected one, and shown only once the
// pointer has really moved over the list, never while rows change under a
// still pointer as the person types. It never selects. The list is drawn to
// markup, as the page would draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { numberStyle } from 'offlane-core/shared/launcher/calc/numbers';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { calculate } from '../../../shared/launcher/calc';
import {
  PointerTint,
  TINT_MOVED_PX,
} from '../../../shared/launcher/pointerTint';
import { answerItem } from '../../../renderer/launcher/providers/calculator';
import { HOVER_TINT } from '../../../renderer/launcher/usePointerTint';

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
const { Cells } =
  require('../../../renderer/launcher/views/GridView') as typeof import('../../../renderer/launcher/views/GridView');

/** A plain row, dimmed or not. */
const row = (id: string, dimmed?: string): LauncherItem =>
  ({
    id: `snippet:${id}`,
    source: 'snippet',
    title: id,
    actions: [],
    ...(dimmed ? { dimmed } : {}),
  }) as unknown as LauncherItem;

/** A calculation's card. */
function card(): LauncherItem {
  const numbers = numberStyle('point', 'en-US');
  const answer = calculate('6ft', 'en-US', undefined, numbers);
  assert.ok(answer);
  return answerItem(answer, numbers);
}

/** Each tag with a role in `html`, by its role and its classes. */
const tagsOf = (html: string) =>
  [...html.matchAll(/<div([^>]*)>/g)].map(([, attributes]) => ({
    role: /role="([^"]*)"/.exec(attributes)?.[1],
    id: /data-item="([^"]*)"/.exec(attributes)?.[1],
    classes: /class="([^"]*)"/.exec(attributes)?.[1] ?? '',
    pointer: /\sdata-pointer/.test(attributes),
  }));

/** The list drawn with `items`, the one at `selected` selected. */
const list = (items: LauncherItem[], selected: number) =>
  tagsOf(
    renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Results', items }],
        selected,
        onSelect: () => {},
        onRun: () => {},
      }),
    ),
  );

const tinted = (classes: string) => classes.includes(HOVER_TINT);

describe('the hover tint on rows', () => {
  test('is on a row that isn’t selected, and not on the selected one', () => {
    const tags = list([row('a'), row('b')], 0);
    const [a, b] = tags.filter(({ role }) => role === 'option');
    assert.ok(a.classes.includes('bg-launcher-active'));
    assert.ok(!tinted(a.classes));
    assert.ok(tinted(b.classes));
    assert.ok(!b.classes.includes('bg-launcher-active'));
  });

  test('shows only under the list’s pointer flag, which starts off', () => {
    const tags = list([row('a'), row('b')], 0);
    const box = tags.find(({ role }) => role === 'listbox');
    assert.ok(box);
    assert.match(box.classes, /(^|\s)group\/rows(\s|$)/);
    assert.equal(box.pointer, false);
    assert.equal(HOVER_TINT, 'group-data-pointer/rows:hover:bg-launcher-hover');
  });

  test('on a card keeps its faint ground, and the selected card its fill', () => {
    const [plain, answer] = list([row('a'), card()], 0).filter(
      ({ role }) => role === 'option',
    );
    assert.ok(plain.classes.includes('bg-launcher-active'));
    assert.ok(answer.classes.includes('bg-launcher-field'));
    assert.ok(tinted(answer.classes));

    const [selected] = list([card(), row('a')], 0).filter(
      ({ role }) => role === 'option',
    );
    assert.ok(selected.classes.includes('bg-launcher-active'));
    assert.ok(!tinted(selected.classes));
    assert.ok(!selected.classes.includes('bg-launcher-field'));
  });

  test('is on a dimmed row too, under its opacity', () => {
    const [, dimmed] = list([row('a'), row('b', 'Needs Access')], 0).filter(
      ({ role }) => role === 'option',
    );
    assert.ok(dimmed.classes.includes('opacity-40'));
    assert.ok(tinted(dimmed.classes));
  });
});

describe('the hover tint on cells', () => {
  const cell = (character: string) => ({
    id: `character:${character}`,
    title: character,
    glyph: character,
  });
  const tags = tagsOf(
    renderToStaticMarkup(
      createElement(Cells, {
        title: 'Characters',
        sections: [{ cells: [cell('a'), cell('b')] }],
        columns: 4,
        selectedId: 'character:a',
        onSelect: () => {},
        onRun: () => {},
      }),
    ),
  );

  test('follows the rows’ rule, on the cell’s frame', () => {
    const grid = tags.find(({ role }) => role === 'grid');
    assert.ok(grid);
    assert.match(grid.classes, /(^|\s)group\/rows(\s|$)/);
    assert.equal(grid.pointer, false);
    const [a, b] = tags.filter(({ role }) => role === 'gridcell');
    assert.ok(a.classes.includes('bg-launcher-active'));
    assert.ok(!tinted(a.classes));
    assert.ok(tinted(b.classes));
  });
});

describe('the pointer flag', () => {
  /** A flag, and every change it reported. */
  function flag() {
    const changes: boolean[] = [];
    return { tint: new PointerTint((on) => changes.push(on)), changes };
  }

  test('starts off', () => {
    const { tint, changes } = flag();
    assert.equal(tint.shown, false);
    assert.deepEqual(changes, []);
  });

  test('turns on once the pointer really moves, and says so once', () => {
    const { tint, changes } = flag();
    tint.pointer(100, 100);
    assert.equal(tint.shown, false);
    tint.pointer(100 + TINT_MOVED_PX, 100);
    assert.equal(tint.shown, true);
    tint.pointer(140, 120);
    assert.deepEqual(changes, [true]);
  });

  test('stays off while rows change under a still pointer', () => {
    const { tint, changes } = flag();
    // The page reports the pointer again where it is, or a pixel off, as
    // rows move under it.
    tint.pointer(100, 100);
    tint.pointer(100, 100);
    tint.pointer(101, 101);
    assert.equal(tint.shown, false);
    assert.deepEqual(changes, []);
  });

  test('goes at a key press, and comes back only with a new move', () => {
    const { tint, changes } = flag();
    tint.pointer(100, 100);
    tint.pointer(120, 100);
    tint.key();
    assert.equal(tint.shown, false);
    // Where it rests now is measured afresh: reports there don't count.
    tint.pointer(120, 100);
    tint.pointer(120, 100);
    assert.equal(tint.shown, false);
    tint.pointer(130, 100);
    assert.equal(tint.shown, true);
    assert.deepEqual(changes, [true, false, true]);
  });

  test('a key press with the flag off reports nothing', () => {
    const { tint, changes } = flag();
    tint.key();
    tint.key();
    assert.deepEqual(changes, []);
  });
});
