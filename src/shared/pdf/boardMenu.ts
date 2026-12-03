// What the Board offers on a page: which changes a tool allows, the lines of
// a page's right-click menu, and what each line does. The menu acts on the
// chosen pages, or on the page clicked when it isn't one of them, as menus
// in the Finder do.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.

import {
  type Board,
  type BoardCommand,
  placesOf,
} from 'offlane-core/shared/pdf/board';
import type { BoardKeyAction } from './boardKeys';
import { selectAll } from './select';

/** The kinds of change a tool may let the Board make. */
export type BoardEdit =
  | 'move'
  | 'turn'
  | 'remove'
  | 'duplicate'
  | 'blank'
  | 'cut';

/** What a tool that works on pages allows when it says nothing else: all
 *  but cuts, which only splitting uses. */
export const PAGE_EDITS: ReadonlySet<BoardEdit> = new Set([
  'move',
  'turn',
  'remove',
  'duplicate',
  'blank',
]);

/** The kind of change a command makes. */
export function editOf(command: BoardCommand): BoardEdit {
  switch (command.do) {
    case 'blank':
    case 'insert':
      return 'blank';
    case 'uncut':
      return 'cut';
    default:
      return command.do;
  }
}

/** Whether a command would leave the Board with no pages, which no save
 *  can make. */
export function leavesNone(board: Board, command: BoardCommand): boolean {
  if (command.do !== 'remove' || board.pages.length === 0) return false;
  const going = new Set(command.keys);
  return board.pages.every(({ key }) => going.has(key));
}

/** Whether the Board may do this, for a tool that allows `edits`. Choosing
 *  pages, looking closely, undo and redo are always allowed. */
export function allowed(
  action: BoardKeyAction,
  board: Board,
  edits: ReadonlySet<BoardEdit>,
): boolean {
  if (action.do !== 'command') return true;
  return (
    edits.has(editOf(action.command)) && !leavesNone(board, action.command)
  );
}

/** One line of a right-click menu; null is a divider. The same shape the
 *  app's native menus take. */
export type MenuLine = { id: string; label: string; enabled?: boolean } | null;

const counted = (verb: string, n: number) =>
  n === 1 ? `${verb} Page` : `${verb} ${n} Pages`;

/** Keys on the Board, in its order. */
function onBoard(board: Board, keys: readonly string[]): string[] {
  const wanted = new Set(keys);
  return board.pages.filter(({ key }) => wanted.has(key)).map(({ key }) => key);
}

/** No divider first, last or twice in a row. */
function tidy(lines: MenuLine[]): MenuLine[] {
  const kept: MenuLine[] = [];
  for (const line of lines) {
    if (line === null && (kept.length === 0 || kept[kept.length - 1] === null))
      continue;
    kept.push(line);
  }
  while (kept.length > 0 && kept[kept.length - 1] === null) kept.pop();
  return kept;
}

/**
 * The menu for `targets`: what the right-click acts on. Lines for changes
 * the tool doesn't allow are left out; Remove is there but off when it
 * would take every page.
 */
export function pageMenu(
  board: Board,
  targets: readonly string[],
  edits: ReadonlySet<BoardEdit>,
  canLook = true,
): MenuLine[] {
  const keys = onBoard(board, targets);
  if (keys.length === 0) return [];
  const lines: MenuLine[] = [];
  if (canLook) lines.push({ id: 'look', label: 'Look Closely' }, null);
  if (edits.has('turn'))
    lines.push(
      { id: 'turn-right', label: 'Turn Right' },
      { id: 'turn-left', label: 'Turn Left' },
    );
  if (edits.has('move')) lines.push({ id: 'move-to', label: 'Move To…' });
  if (edits.has('duplicate'))
    lines.push({ id: 'duplicate', label: counted('Duplicate', keys.length) });
  if (edits.has('blank'))
    lines.push({ id: 'blank', label: 'Insert Blank Page After' });
  // Where the tool splits, one page at a time: a part starts there.
  if (edits.has('cut') && keys.length === 1 && keys[0] !== board.pages[0].key)
    lines.push(
      board.cuts.includes(keys[0])
        ? { id: 'uncut', label: 'Remove Cut Before This Page' }
        : { id: 'cut', label: 'Cut Before This Page' },
    );
  if (edits.has('remove'))
    lines.push(null, {
      id: 'remove',
      label: counted('Remove', keys.length),
      enabled: !leavesNone(board, { do: 'remove', keys }),
    });
  lines.push(null, {
    id: 'select-all',
    label: 'Select All',
    enabled: board.selected.length < board.pages.length,
  });
  return tidy(lines);
}

/**
 * What a line of the menu does, on the Board as it is when it is chosen:
 * pages taken away meanwhile are left out. Null when there is nothing left
 * to act on, or the line isn't known. Move To… asks where first, so the
 * Board answers it itself.
 */
export function menuAction(
  id: string | null,
  board: Board,
  targets: readonly string[],
): BoardKeyAction | null {
  if (id === 'select-all') return { do: 'board', board: selectAll(board) };
  const keys = onBoard(board, targets);
  if (keys.length === 0) return null;
  const command = (made: BoardCommand): BoardKeyAction => ({
    do: 'command',
    command: made,
  });
  switch (id) {
    case 'look': {
      const at =
        board.focus !== null && keys.includes(board.focus)
          ? board.focus
          : keys[0];
      return { do: 'look', key: at };
    }
    case 'turn-right':
      return command({ do: 'turn', keys, by: 90 });
    case 'turn-left':
      return command({ do: 'turn', keys, by: -90 });
    case 'duplicate':
      return command({ do: 'duplicate', keys });
    case 'remove':
      return command({ do: 'remove', keys });
    case 'cut':
    case 'uncut':
      return keys.length === 1 ? command({ do: id, before: keys[0] }) : null;
    case 'blank': {
      const after = placesOf(board.pages).get(keys[keys.length - 1]) ?? 0;
      return command({
        do: 'blank',
        before: board.pages[after + 1]?.key ?? null,
      });
    }
    default:
      return null;
  }
}
