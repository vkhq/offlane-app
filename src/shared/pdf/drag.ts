// Moving pages on the Board: what a drag picks up, where it would put them,
// which pages step aside to show the place, what a drop does, the targets
// between pages, and what Move To… makes of a place typed as a number. The
// drag, the keys and Move To… all end in the same `move` command, so each
// can do what the others do and Undo treats them alike.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.

import {
  type Board,
  type BoardCommand,
  type BoardPage,
  type Gap,
  apply,
  gapAt,
  placesOf,
} from 'offlane-core/shared/pdf/board';
import { GRID_SPACE, type Grid } from './grid';
import { click, selectedInOrder } from './select';
import { THUMB_PAD } from './thumb';

/** How far the pointer moves, in CSS pixels, before a press on a page
 *  becomes a drag; less is a click. */
export const DRAG_START = 4;

/** Whether a press that began at `from` and is now at `to` has become a
 *  drag. */
export const dragBegins = (
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean => Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_START;

/**
 * What dragging the page `key` picks up: every chosen page, in the Board's
 * order, when it is one of them; else that page alone, which becomes the
 * choice, as in the Finder. `board` is the Board with that choice, the same
 * Board when nothing about the choice changed. Nothing is picked up from a
 * page that isn't there.
 */
export function carriedBy(
  board: Board,
  key: string,
): { board: Board; keys: string[] } {
  if (!board.pages.some((page) => page.key === key)) return { board, keys: [] };
  if (board.selected.includes(key)) {
    const next = board.focus === key ? board : { ...board, focus: key };
    return { board: next, keys: selectedInOrder(next) };
  }
  return {
    board: click(board, key, { meta: false, shift: false }),
    keys: [key],
  };
}

/** Where a drop would go: the gap, the place pages would take there
 *  (`at`, from 0; the number of pages for the end) and the row the line is
 *  drawn in. */
export interface DropGap extends Gap {
  at: number;
  row: number;
}

/**
 * The gap nearest a point in the Board's pixels, from the rows around it
 * only, so a Board of thousands of pages finds it at once. Any point on the
 * Board finds one, as `gapAt` does.
 */
export function gapNear(
  point: { x: number; y: number },
  grid: Grid,
): DropGap | null {
  const { rows, boxes } = grid;
  if (rows.length === 0) return null;
  const pitch = grid.rowHeight + GRID_SPACE.down;
  const clamp = (n: number) => Math.max(0, Math.min(rows.length - 1, n));
  const middle = clamp(Math.floor((point.y - GRID_SPACE.top) / pitch));
  const from = clamp(middle - 1);
  const to = clamp(middle + 1);
  const first = rows[from].first;
  const end = rows[to].first + rows[to].count;
  const found = gapAt(point, boxes.slice(first, end));
  if (!found) return null;
  // The end of the last row looked at is the gap before the next page, if
  // there is one past the rows looked at.
  const before =
    found.before === null && end < boxes.length ? boxes[end].key : found.before;
  let at = boxes.length;
  if (before !== null) {
    for (let i = first; i <= end && i < boxes.length; i++) {
      if (boxes[i].key === before) {
        at = i;
        break;
      }
    }
  }
  const row = clamp(Math.round((found.y - THUMB_PAD - GRID_SPACE.top) / pitch));
  return { ...found, before, at, row };
}

/**
 * Which way the page at `place` moves aside for a drop at `gap`: left (-1)
 * before it in its row, right (1) after it, else not at all (0).
 */
export function partOf(
  place: number,
  gap: { at: number; row: number } | null,
  rowOf: readonly number[],
): -1 | 0 | 1 {
  if (!gap || rowOf[place] !== gap.row) return 0;
  return place < gap.at ? -1 : 1;
}

/**
 * Copies of the pages `keys`, in the Board's order, each with a key no page
 * has, named after the page it copies as duplicating names them.
 */
export function copiesOf(board: Board, keys: readonly string[]): BoardPage[] {
  const wanted = new Set(keys);
  const taken = new Set(board.pages.map(({ key }) => key));
  return board.pages
    .filter(({ key }) => wanted.has(key))
    .map((page) => {
      const root = page.key.split('*')[0];
      let n = 1;
      while (taken.has(`${root}*${n}`)) n++;
      const key = `${root}*${n}`;
      taken.add(key);
      return { ...page, key, size: [page.size[0], page.size[1]] };
    });
}

/**
 * What dropping the pages `keys` before `before` does: moves them, or with
 * `copy` (⌥ held as they are let go) puts copies there and leaves them
 * where they were. Null when nothing would change.
 */
export function dropCommand(
  board: Board,
  keys: readonly string[],
  before: string | null,
  copy: boolean,
): BoardCommand | null {
  const places = placesOf(board.pages);
  const present = keys.filter((key) => places.has(key));
  if (present.length === 0) return null;
  if (before !== null && !places.has(before)) return null;
  const command: BoardCommand = copy
    ? { do: 'insert', pages: copiesOf(board, present), before }
    : { do: 'move', keys: present, before };
  return apply(board, command) === board ? null : command;
}

/** A target between two pages, or at the end of a row, for the pointer:
 *  `x` is its middle, and it is `h` tall from `y`, in the Board's pixels.
 *  `id` tells apart the end of one row and the start of the next, which
 *  are the same gap. */
export interface GapTarget {
  id: string;
  before: string | null;
  x: number;
  y: number;
  h: number;
}

/** How wide a gap's target is: the whole space between two pages. */
export const GAP_WIDTH = GRID_SPACE.across;

/**
 * The targets between the pages from `first` to `last` (not included): one
 * before each page, and one after the last page of each row. With `cuts`,
 * only those between two pages, where a part can start.
 */
export function gapTargets(
  grid: Grid,
  first: number,
  last: number,
  cuts = false,
): GapTarget[] {
  const { boxes, rowOf } = grid;
  const targets: GapTarget[] = [];
  const end = Math.min(last, boxes.length);
  for (let place = Math.max(0, first); place < end; place++) {
    const box = boxes[place];
    const row = rowOf[place];
    const starts = place === 0 || rowOf[place - 1] !== row;
    const left = box.x - THUMB_PAD;
    if (starts) {
      if (!cuts || place > 0)
        targets.push({
          id: `${row}:${box.key}`,
          before: box.key,
          x: left - GRID_SPACE.side / 2,
          y: box.y,
          h: box.h,
        });
    } else {
      const prior = boxes[place - 1];
      targets.push({
        id: `${row}:${box.key}`,
        before: box.key,
        x: (prior.x + prior.w + THUMB_PAD + left) / 2,
        y: box.y,
        h: box.h,
      });
    }
    const ends = place === boxes.length - 1 || rowOf[place + 1] !== row;
    if (ends && (!cuts || place < boxes.length - 1)) {
      const next = boxes[place + 1]?.key ?? null;
      targets.push({
        id: `${row}:end`,
        before: next,
        x: box.x + box.w + THUMB_PAD + GAP_WIDTH / 2,
        y: box.y,
        h: box.h,
      });
    }
  }
  return targets;
}

/** Where Move To… puts pages. */
export type MoveWhere = 'start' | 'before' | 'after' | 'end';

/**
 * What Move To… does with the pages `keys`: to the start or end, or before
 * or after the page whose place on the Board is `number` (typed, from 1).
 * A problem, in words for the person, when it can't: no pages, a number
 * that isn't one of the pages, or pages already there.
 */
export function moveToCommand(
  board: Board,
  keys: readonly string[],
  where: MoveWhere,
  number: string,
): { command: BoardCommand } | { problem: string } {
  const places = placesOf(board.pages);
  const present = keys.filter((key) => places.has(key));
  const count = board.pages.length;
  if (present.length === 0) return { problem: 'Select pages to move first.' };
  let before: string | null;
  if (where === 'start') before = board.pages[0].key;
  else if (where === 'end') before = null;
  else {
    const text = number.trim();
    const n = /^\d{1,6}$/.test(text) ? Number(text) : NaN;
    if (!(n >= 1 && n <= count))
      return {
        problem:
          count === 1
            ? 'Type 1, the only page.'
            : `Type a page number from 1 to ${count}.`,
      };
    before =
      where === 'before'
        ? board.pages[n - 1].key
        : (board.pages[n]?.key ?? null);
  }
  const command: BoardCommand = { do: 'move', keys: present, before };
  if (apply(board, command) === board)
    return {
      problem:
        present.length === 1
          ? 'The page is there already.'
          : 'The pages are there already.',
    };
  return { command };
}

/** What a screen reader is told as pages are picked up. */
export const pickedHeard = (count: number): string =>
  `Picked up ${count === 1 ? '1 page' : `${count} pages`}. Esc puts ${
    count === 1 ? 'it' : 'them'
  } back.`;
