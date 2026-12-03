// What the Board offers on a page: the changes a tool allows, a page's
// right-click menu, and what each of its lines does.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type Board,
  type BoardCommand,
  type BoardPage,
  apply,
  boardOf,
} from 'offlane-core/shared/pdf/board';
import {
  type BoardEdit,
  PAGE_EDITS,
  allowed,
  editOf,
  leavesNone,
  menuAction,
  pageMenu,
} from '../../../shared/pdf/boardMenu';
import { boardKey } from '../../../shared/pdf/boardKeys';
import { choose } from '../../../shared/pdf/select';

const page = (key: string): BoardPage => ({
  key,
  doc: 'd'.repeat(16),
  page: 0,
  turn: 0,
  size: [595, 842],
});

const board = (n: number, chosen: string[] = []): Board =>
  choose(boardOf(Array.from({ length: n }, (_, i) => page(`p${i}`))), chosen);

const ids = (lines: ReturnType<typeof pageMenu>) =>
  lines.map((line) => (line === null ? '—' : line.id));

const key = (k: string, mods: Partial<Record<string, boolean>> = {}) => ({
  key: k,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  ...mods,
});

describe('the changes a tool allows', () => {
  test('each command has its kind', () => {
    const kinds: [BoardCommand, BoardEdit][] = [
      [{ do: 'move', keys: [], before: null }, 'move'],
      [{ do: 'turn', keys: [], by: 90 }, 'turn'],
      [{ do: 'remove', keys: [] }, 'remove'],
      [{ do: 'duplicate', keys: [] }, 'duplicate'],
      [{ do: 'blank', before: null }, 'blank'],
      [{ do: 'insert', pages: [], before: null }, 'blank'],
      [{ do: 'cut', before: 'p1' }, 'cut'],
      [{ do: 'uncut', before: 'p1' }, 'cut'],
    ];
    for (const [command, kind] of kinds) assert.equal(editOf(command), kind);
  });

  test('pages tools allow everything but cuts', () => {
    assert.deepEqual([...PAGE_EDITS].sort(), [
      'blank',
      'duplicate',
      'move',
      'remove',
      'turn',
    ]);
  });

  test('removing every page is never allowed', () => {
    const b = board(3);
    const all: BoardCommand = { do: 'remove', keys: ['p0', 'p1', 'p2'] };
    assert.ok(leavesNone(b, all));
    assert.ok(!leavesNone(b, { do: 'remove', keys: ['p0', 'p2'] }));
    assert.ok(!leavesNone(b, { do: 'turn', keys: ['p0', 'p1', 'p2'], by: 90 }));
    assert.ok(!leavesNone(boardOf([]), { do: 'remove', keys: [] }));
    // Keys that aren't there don't count.
    assert.ok(!leavesNone(b, { do: 'remove', keys: ['p0', 'p1', 'x'] }));
    assert.ok(!allowed({ do: 'command', command: all }, b, PAGE_EDITS));
  });

  test('keys do only what the tool allows; choosing always works', () => {
    const b = board(4, ['p1']);
    const marking = new Set<BoardEdit>();
    const turn = boardKey(key('r'), { board: b });
    assert.ok(turn);
    assert.ok(allowed(turn, b, PAGE_EDITS));
    assert.ok(!allowed(turn, b, marking));
    const remove = boardKey(key('Backspace'), { board: b });
    assert.ok(remove && !allowed(remove, b, new Set(['turn'])));
    const all = boardKey(key('a', { metaKey: true }), { board: b });
    assert.ok(all && allowed(all, b, marking));
    const look = boardKey(key('Enter'), { board: { ...b, focus: 'p1' } });
    assert.ok(look && allowed(look, b, marking));
    assert.ok(allowed({ do: 'undo' }, b, marking));
  });
});

describe('a page’s menu', () => {
  test('every line for a pages tool, in order', () => {
    const b = board(5, ['p1']);
    assert.deepEqual(ids(pageMenu(b, ['p1'], PAGE_EDITS)), [
      'look',
      '—',
      'turn-right',
      'turn-left',
      'move-to',
      'duplicate',
      'blank',
      '—',
      'remove',
      '—',
      'select-all',
    ]);
  });

  test('names count the pages', () => {
    const b = board(5, ['p1', 'p3']);
    const lines = pageMenu(b, ['p1', 'p3'], PAGE_EDITS);
    const label = (id: string) => lines.find((line) => line?.id === id)?.label;
    assert.equal(label('remove'), 'Remove 2 Pages');
    assert.equal(label('duplicate'), 'Duplicate 2 Pages');
    assert.equal(label('turn-right'), 'Turn Right');
    const one = pageMenu(b, ['p1'], PAGE_EDITS);
    assert.equal(
      one.find((line) => line?.id === 'remove')?.label,
      'Remove Page',
    );
  });

  test('lines the tool doesn’t allow are left out, with no stray dividers', () => {
    const b = board(5, ['p1']);
    assert.deepEqual(ids(pageMenu(b, ['p1'], new Set(), false)), [
      'select-all',
    ]);
    assert.deepEqual(ids(pageMenu(b, ['p1'], new Set(), true)), [
      'look',
      '—',
      'select-all',
    ]);
    assert.deepEqual(ids(pageMenu(b, ['p1'], new Set(['remove']), false)), [
      'remove',
      '—',
      'select-all',
    ]);
    for (const lines of [
      pageMenu(b, ['p1'], PAGE_EDITS),
      pageMenu(b, ['p1'], new Set(['turn']), false),
    ]) {
      assert.notEqual(lines[0], null);
      assert.notEqual(lines[lines.length - 1], null);
      lines.forEach((line, i) =>
        assert.ok(!(line === null && lines[i + 1] === null)),
      );
    }
  });

  test('Remove is off when it would leave no pages, and Select All when all are', () => {
    const b = board(2, ['p0', 'p1']);
    const lines = pageMenu(b, ['p0', 'p1'], PAGE_EDITS);
    assert.equal(lines.find((line) => line?.id === 'remove')?.enabled, false);
    assert.equal(
      lines.find((line) => line?.id === 'select-all')?.enabled,
      false,
    );
    const some = pageMenu(board(2, ['p0']), ['p0'], PAGE_EDITS);
    assert.equal(some.find((line) => line?.id === 'remove')?.enabled, true);
  });

  test('no menu for pages not on the Board', () => {
    assert.deepEqual(pageMenu(board(3), ['x'], PAGE_EDITS), []);
    assert.deepEqual(pageMenu(board(3), [], PAGE_EDITS), []);
  });
});

describe('what a line does', () => {
  const b = { ...board(5, ['p3', 'p1']), focus: 'p3' };
  const targets = ['p1', 'p3'];

  test('turns, duplicates and removes the targets', () => {
    assert.deepEqual(menuAction('turn-right', b, targets), {
      do: 'command',
      command: { do: 'turn', keys: targets, by: 90 },
    });
    assert.deepEqual(menuAction('turn-left', b, targets), {
      do: 'command',
      command: { do: 'turn', keys: targets, by: -90 },
    });
    assert.deepEqual(menuAction('duplicate', b, targets), {
      do: 'command',
      command: { do: 'duplicate', keys: targets },
    });
    assert.deepEqual(menuAction('remove', b, ['p3', 'p1']), {
      do: 'command',
      command: { do: 'remove', keys: targets },
    });
  });

  test('a blank page goes after the last target', () => {
    assert.deepEqual(menuAction('blank', b, targets), {
      do: 'command',
      command: { do: 'blank', before: 'p4' },
    });
    const atEnd = menuAction('blank', b, ['p4']);
    assert.deepEqual(atEnd, {
      do: 'command',
      command: { do: 'blank', before: null },
    });
    const made = apply(b, (atEnd as { command: BoardCommand }).command);
    assert.equal(made.pages.length, 6);
    assert.equal(made.pages[5].doc, null);
  });

  test('looks at the page clicked', () => {
    assert.deepEqual(menuAction('look', b, targets), { do: 'look', key: 'p3' });
    assert.deepEqual(menuAction('look', { ...b, focus: null }, targets), {
      do: 'look',
      key: 'p1',
    });
  });

  test('Select All chooses every page', () => {
    const action = menuAction('select-all', b, []);
    assert.equal(action?.do, 'board');
    assert.equal(
      (action as { board: Board }).board.selected.length,
      b.pages.length,
    );
  });

  test('pages gone while the menu was open are left out', () => {
    const later = apply(b, { do: 'remove', keys: ['p1'] });
    assert.deepEqual(menuAction('remove', later, targets), {
      do: 'command',
      command: { do: 'remove', keys: ['p3'] },
    });
    const gone = apply(b, { do: 'remove', keys: targets });
    assert.equal(menuAction('turn-right', gone, targets), null);
  });

  test('nothing for no choice or an unknown line', () => {
    assert.equal(menuAction(null, b, targets), null);
    assert.equal(menuAction('reload', b, targets), null);
    assert.equal(menuAction('__proto__', b, targets), null);
  });
});
