// A grid view on the launcher's page: how many cells go across, which key
// does which action to the selected cell, the cell run as an item, and
// moving through the cells as the page does, with the core's moves and the
// number across the page lays them out by. The grid stands for Character
// Finder's, with its keys as the core gives them.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { characterKeys } from 'offlane-core/shared/launcher/characters/view';
import { gridMoveOf, moveInGrid } from 'offlane-core/shared/launcher/grid';
import type { KeyPress } from 'offlane-core/shared/launcher/moveKeys';
import {
  CAPTURE_KEYS,
  captureItemId,
  MORE_CAPTURES_ID,
} from 'offlane-core/shared/launcher/screenshotFinder';
import {
  type GridKey,
  type GridSection,
  type GridView,
  type OpenView,
  stackReducer,
} from 'offlane-core/shared/launcher/views';
import {
  cellDragsOut,
  cellItem,
  gridColumns,
  gridKeyAction,
  MAX_GRID_COLUMNS,
  selectedCell,
} from '../../../shared/launcher/gridView';
import { asksMain } from '../../../shared/launcher/listField';
import {
  type ListedWindow,
  WINDOW_GRID_KEYS,
  windowCells,
  windowItemId,
  windowShotKey,
} from 'offlane-core/shared/windows/windowList';

const press = (key: string, held: Partial<KeyPress> = {}): KeyPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

const cell = (character: string, title = character) => ({
  id: `character:${character}`,
  title,
  glyph: character,
});

/** Used lately: two; then a group of five, and one of three. At four
 *  across, the first group's last row is short. */
const SECTIONS: GridSection[] = [
  { title: 'Used Lately', cells: [cell('a'), cell('b')] },
  {
    title: 'Smileys',
    cells: ['c', 'd', 'e', 'f', 'g'].map((one) => cell(one)),
  },
  { title: 'Symbols', cells: ['h', 'i', 'j'].map((one) => cell(one)) },
];

const NO_SETS = { ctrlNP: false, ctrlJK: false };

/** Where the page moves the selection for a key, from a cell. */
function moved(
  from: string | null,
  key: string,
  held: Partial<KeyPress> = {},
  columns: unknown = 4,
) {
  const move = gridMoveOf(press(key, held), NO_SETS);
  if (!move) return 'not a move';
  const to = moveInGrid(SECTIONS, gridColumns(columns), from, move);
  return to?.replace('character:', '') ?? null;
}

describe('the cells across a grid', () => {
  test('are as many as main says', () => {
    assert.equal(gridColumns(8), 8);
    assert.equal(gridColumns(1), 1);
  });

  test('are one for anything that isn’t a whole number from 1', () => {
    for (const bad of [0, -3, 2.5, Number.NaN, Infinity, '8', null, {}]) {
      assert.equal(gridColumns(bad), 1, String(bad));
    }
  });

  test('are never more than the panel holds', () => {
    assert.equal(gridColumns(500), MAX_GRID_COLUMNS);
  });
});

describe('moving in a grid, as the page does', () => {
  test('→ and ← go along a row, and on to the next and back', () => {
    assert.equal(moved('character:c', 'ArrowRight'), 'd');
    assert.equal(moved('character:f', 'ArrowRight'), 'g');
    assert.equal(moved('character:g', 'ArrowLeft'), 'f');
  });

  test('cross from one section into the next, both ways', () => {
    assert.equal(moved('character:b', 'ArrowRight'), 'c');
    assert.equal(moved('character:c', 'ArrowLeft'), 'b');
    assert.equal(moved('character:g', 'ArrowRight'), 'h');
    // ↓ keeps the column; a short row gives its last cell.
    assert.equal(moved('character:b', 'ArrowDown'), 'd');
    assert.equal(moved('character:f', 'ArrowDown'), 'g');
    assert.equal(moved('character:e', 'ArrowDown'), 'g');
    assert.equal(moved('character:g', 'ArrowDown'), 'h');
    assert.equal(moved('character:h', 'ArrowUp'), 'g');
  });

  test('stay put at every edge: nothing goes round', () => {
    assert.equal(moved('character:a', 'ArrowLeft'), 'a');
    assert.equal(moved('character:a', 'ArrowUp'), 'a');
    assert.equal(moved('character:j', 'ArrowRight'), 'j');
    assert.equal(moved('character:j', 'ArrowDown'), 'j');
  });

  test('start from the first cell when none is chosen', () => {
    assert.equal(moved(null, 'ArrowRight'), 'b');
    assert.equal(moved('character:gone', 'ArrowDown'), 'c');
  });

  test('⌘↑ and ⌘↓ go to the first and the last cell', () => {
    assert.equal(moved('character:e', 'ArrowUp', { metaKey: true }), 'a');
    assert.equal(moved('character:e', 'ArrowDown', { metaKey: true }), 'j');
  });

  test('leave ⌥, ⇧ and ⌘ with ← and → to the field', () => {
    assert.equal(
      moved('character:e', 'ArrowLeft', { altKey: true }),
      'not a move',
    );
    assert.equal(
      moved('character:e', 'ArrowRight', { shiftKey: true }),
      'not a move',
    );
    assert.equal(
      moved('character:e', 'ArrowRight', { metaKey: true }),
      'not a move',
    );
  });

  test('a grid that says too many across moves as it is laid out', () => {
    // Twenty in one section, laid out twelve across, as the page draws it.
    const wide = [
      { cells: Array.from({ length: 20 }, (_, at) => cell(String(at))) },
    ];
    const move = gridMoveOf(press('ArrowDown'), NO_SETS);
    assert.ok(move);
    assert.equal(
      moveInGrid(wide, gridColumns(500), 'character:0', move),
      'character:12',
    );
  });

  test('the ⌃ keys move only in a set that is on', () => {
    const ctrlN = press('n', { ctrlKey: true });
    assert.equal(gridMoveOf(ctrlN, NO_SETS), null);
    const move = gridMoveOf(ctrlN, { ...NO_SETS, ctrlNP: true });
    assert.equal(move, 'down');
    assert.equal(moveInGrid(SECTIONS, 4, 'character:a', move), 'character:c');
  });

  test('a grid with no cells moves nowhere', () => {
    const move = gridMoveOf(press('ArrowDown'), NO_SETS);
    assert.ok(move);
    assert.equal(moveInGrid([], gridColumns(8), null, move), null);
  });
});

describe('a grid’s keys', () => {
  const keys = characterKeys(true);

  test('↵ pastes and ⌘C copies, as the view says', () => {
    assert.equal(gridKeyAction(press('Enter'), keys), 'paste-character');
    assert.equal(
      gridKeyAction(press('c', { metaKey: true }), keys),
      'copy-character',
    );
    // With Caps Lock on.
    assert.equal(
      gridKeyAction(press('C', { metaKey: true }), keys),
      'copy-character',
    );
  });

  test('where this Mac can’t paste, ↵ copies', () => {
    assert.equal(
      gridKeyAction(press('Enter'), characterKeys(false)),
      'copy-character',
    );
  });

  test('take only their own modifiers', () => {
    for (const held of [
      { metaKey: true, shiftKey: true },
      { metaKey: true, altKey: true },
      { ctrlKey: true },
    ]) {
      assert.equal(gridKeyAction(press('c', held), keys), null);
    }
    assert.equal(gridKeyAction(press('c'), keys), null);
    assert.equal(gridKeyAction(press('Enter', { metaKey: true }), keys), null);
  });

  test('⌘↵ and ⌘Y of a grid of pictures are told apart from ↵', () => {
    const its = [...CAPTURE_KEYS];
    assert.equal(gridKeyAction(press('Enter'), its), 'open');
    assert.equal(
      gridKeyAction(press('Enter', { metaKey: true }), its),
      'reveal',
    );
    assert.equal(
      gridKeyAction(press('y', { metaKey: true }), its),
      'quick-look',
    );
  });

  test('keys written in no form the page knows are never pressed', () => {
    const odd: GridKey[] = [
      { keys: [], action: 'copy-character', label: 'Copy' },
      { keys: ['Hyper', 'C'], action: 'copy-character', label: 'Copy' },
      { keys: ['⌘', 'CC'], action: 'copy-character', label: 'Copy' },
      { keys: ['⌘'], action: 'copy-character', label: 'Copy' },
    ];
    for (const one of odd) {
      for (const tried of [
        press('c', { metaKey: true }),
        press('Meta', { metaKey: true }),
        press('Enter'),
      ]) {
        assert.equal(gridKeyAction(tried, [one]), null, one.keys.join(''));
      }
    }
  });
});

describe('a cell, run as an item', () => {
  test('is named by its id alone, joined characters and all', () => {
    const coder = cell('👩🏽‍💻', 'woman technologist: medium skin tone');
    const item = cellItem(coder, characterKeys(true));
    assert.deepEqual(item, {
      id: 'character:👩🏽‍💻',
      source: 'character',
      title: 'woman technologist: medium skin tone',
      actions: ['paste-character', 'copy-character'],
    });
  });

  test('does first what ↵ does, wherever ↵ is among the keys', () => {
    const keys: GridKey[] = [
      { keys: ['⌘', 'C'], action: 'copy-character', label: 'Copy' },
      { keys: ['↵'], action: 'paste-character', label: 'Paste' },
      { keys: ['⌘', 'P'], action: 'paste-character', label: 'Paste' },
    ];
    assert.deepEqual(cellItem(cell('a'), keys).actions, [
      'paste-character',
      'copy-character',
    ]);
  });

  test('of every kind main hands out', () => {
    const keys = characterKeys(false);
    assert.equal(cellItem(cell('a'), keys).source, 'character');
    assert.equal(
      cellItem({ id: 'character-lately:a', title: 'a' }, keys).source,
      'character',
    );
    assert.equal(
      cellItem({ id: 'capture:12', title: 'Shot' }, CAPTURE_KEYS).source,
      'capture',
    );
    assert.equal(
      cellItem({ id: 'capture:12', title: 'Shot' }, CAPTURE_KEYS).actions[0],
      'open',
    );
  });

  test('that shows more screenshots does only what ↵ does', () => {
    const more = cellItem(
      { id: MORE_CAPTURES_ID, title: 'Show More' },
      CAPTURE_KEYS,
    );
    assert.deepEqual(more.actions, ['open']);
    // So ⌘Y and ⌘C, which the grid's keys name, find no action of it.
    for (const held of ['y', 'c']) {
      const keyed = gridKeyAction(press(held, { metaKey: true }), CAPTURE_KEYS);
      assert.ok(keyed);
      assert.equal(more.actions.includes(keyed), false, held);
    }
  });

  test('of a screenshot has every action its keys name', () => {
    const shot = cellItem({ id: captureItemId(3), title: 'Shot' }, [
      ...CAPTURE_KEYS,
    ]);
    assert.deepEqual(shot.actions, [
      'open',
      'reveal',
      'copy-file',
      'quick-look',
    ]);
  });

  test('with no keys, has nothing to do', () => {
    assert.deepEqual(cellItem(cell('a'), []).actions, []);
  });
});

describe('Window List’s grid of thumbnails', () => {
  const window = (id: number, app: string, title: string): ListedWindow => ({
    id,
    pid: 100 + id,
    app,
    bundleId: `com.example.${app.toLowerCase()}`,
    title,
    frame: { x: 0, y: 0, width: 800, height: 600 },
    onScreen: true,
    minimised: false,
    hidden: false,
    resizable: true,
    fullScreen: false,
  });
  const windows = [
    window(7, 'Notes', 'Shopping'),
    window(9, 'Mail', 'Inbox'),
    window(12, 'Notes', 'Ideas'),
  ];
  const sections = windowCells(
    windows,
    '',
    (one) => windowItemId(one.id),
    (one) => windowShotKey(one.id),
  );
  const cells = sections.flatMap(({ cells: its }) => its);

  test('has a cell for each window, its picture asked for by key', () => {
    assert.equal(cells.length, 3);
    for (const one of cells) {
      assert.equal(one.icon?.type, 'cached');
      assert.match(one.icon?.key ?? '', /^window-shot:[0-9]+$/);
    }
  });

  test('switches to the window with ↵, and nothing else by key', () => {
    assert.equal(
      gridKeyAction(press('Enter'), WINDOW_GRID_KEYS),
      'switch-to-window',
    );
    assert.equal(
      gridKeyAction(press('c', { metaKey: true }), WINDOW_GRID_KEYS),
      null,
    );
  });

  test('runs a cell as a window’s row, so ⌘K offers a window’s actions', () => {
    const item = cellItem(cells[0], WINDOW_GRID_KEYS);
    assert.equal(item.source, 'window');
    assert.deepEqual(item.actions, ['switch-to-window']);
    assert.equal(item.id, cells[0].id);
  });

  test('finds windows by their titles and their apps', () => {
    const found = windowCells(
      windows,
      'notes',
      (one) => windowItemId(one.id),
      (one) => windowShotKey(one.id),
    ).flatMap(({ cells: its }) => its);
    assert.deepEqual(
      found.map(({ id }) => id),
      [windowItemId(7), windowItemId(12)],
    );
  });
});

describe('dragging a cell out', () => {
  test('a screenshot’s or a recording’s cell drags out as its file', () => {
    assert.equal(cellDragsOut({ id: captureItemId(12) }), true);
    assert.equal(cellDragsOut({ id: captureItemId(1) }), true);
  });

  test('the cell that shows more has no file, and doesn’t drag', () => {
    assert.equal(cellDragsOut({ id: MORE_CAPTURES_ID }), false);
  });

  test('a character or a window doesn’t drag', () => {
    assert.equal(cellDragsOut(cell('a')), false);
    assert.equal(cellDragsOut({ id: 'character-lately:a' }), false);
    assert.equal(cellDragsOut({ id: windowItemId(7) }), false);
  });

  test('an id that only looks like a capture’s doesn’t drag', () => {
    for (const id of [
      'capture:',
      'capture:0',
      'capture:1x',
      'capture:-1',
      'capture: 1',
    ]) {
      assert.equal(cellDragsOut({ id }), false, id);
    }
  });
});

describe('the cell selected', () => {
  test('is the one chosen, or else the first', () => {
    assert.equal(selectedCell(SECTIONS, 'character:h')?.title, 'h');
    assert.equal(selectedCell(SECTIONS, null)?.title, 'a');
    assert.equal(selectedCell(SECTIONS, 'character:gone')?.title, 'a');
  });

  test('is none in a grid with no cells', () => {
    assert.equal(
      selectedCell([{ title: 'Empty', cells: [] }], null),
      undefined,
    );
  });
});

describe('a grid main searches', () => {
  const view: GridView = {
    type: 'grid',
    title: 'Character Finder',
    columns: 8,
    sections: SECTIONS,
    keys: characterKeys(true),
    search: 'main',
    filter: {
      label: 'Group',
      options: [{ value: 'all', label: 'All Characters' }],
      value: 'all',
    },
  };

  test('isn’t asked as it opens: main sent its cells', () => {
    assert.equal(asksMain(view, '', 'all', false), false);
  });

  test('is asked once something is typed or chosen, and from then on', () => {
    assert.equal(asksMain(view, 'thu', 'all', false), true);
    assert.equal(asksMain(view, '', '2', false), true);
    assert.equal(asksMain(view, '', 'all', true), true);
  });

  test('one that isn’t searched is never asked', () => {
    const plain = { ...view, search: undefined };
    assert.equal(asksMain(plain, 'thu', '2', true), false);
  });

  test('opens empty, and typing selects the first cell again', () => {
    let stack: readonly OpenView[] = [];
    stack = stackReducer(stack, { type: 'push', viewId: 'g1', view });
    assert.equal(stack[0].query, '');
    stack = stackReducer(stack, { type: 'select', itemId: 'character:h' });
    stack = stackReducer(stack, { type: 'query', query: 'thu' });
    assert.equal(stack[0].selectedId, null);
  });

  test('takes new cells from main, and nothing else changes', () => {
    let stack: readonly OpenView[] = [];
    stack = stackReducer(stack, { type: 'push', viewId: 'g1', view });
    const cells = [{ cells: [cell('👍', 'thumbs up')] }];
    stack = stackReducer(stack, {
      type: 'patch',
      patch: { viewId: 'g1', op: 'set-cells', payload: cells },
    });
    const top = stack[0].view as GridView;
    assert.deepEqual(top.sections, cells);
    assert.equal(top.columns, 8);
  });
});
