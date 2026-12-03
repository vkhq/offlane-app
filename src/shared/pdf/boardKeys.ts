// What a key does on the Board, when the Board has focus. Arrows move focus
// and choosing is separate, as in a list people rearrange: ⇧ extends, Space
// chooses, ⌥ moves the chosen pages. ⌘R is never used, as it would reload.
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.
import {
  type Board,
  type BoardCommand,
  type Box,
  placesOf,
  rowsOf,
} from 'offlane-core/shared/pdf/board';
import { between, selectAll, selectNone, targetsOf, toggle } from './select';

/** The parts of a key press that matter here; a DOM `KeyboardEvent` has
 *  them. */
export interface BoardKeyEvent {
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

/** `boxes`, in the Board's order, say where pages are drawn so ↑ and ↓ go
 *  to the row above or below. Without them, ↑ and ↓ act as ← and →. */
export interface BoardKeyState {
  board: Board;
  boxes?: readonly Box[];
}

/** `board` changes focus or what is chosen only, and is not a step. Null
 *  means the key isn't the Board's, so it goes on to the app. */
export type BoardKeyAction =
  | { do: 'command'; command: BoardCommand }
  | { do: 'board'; board: Board }
  | { do: 'undo' }
  | { do: 'redo' }
  | { do: 'look'; key: string };

type Way = 'left' | 'right' | 'up' | 'down' | 'start' | 'end';

const ARROWS: Record<string, Way> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/** The focused page, if it is on the Board. */
function focused(board: Board): string | null {
  return board.focus !== null &&
    board.pages.some(({ key }) => key === board.focus)
    ? board.focus
    : null;
}

/** How many pages are in the focused page's row: how far ↑ and ↓ go. */
function rowLength(key: string, boxes: readonly Box[] | undefined): number {
  if (!boxes) return 1;
  return (
    rowsOf(boxes).find((row) => row.some((box) => box.key === key))?.length ?? 1
  );
}

/** The key focus goes to from `from`, a way. ↑ and ↓ go to the page in the
 *  next row whose middle is nearest; at the first or last row they stay. */
function stepFrom(
  board: Board,
  from: string,
  way: Way,
  boxes?: readonly Box[],
): string {
  const { pages } = board;
  const at = placesOf(pages).get(from) ?? 0;
  if (way === 'start') return pages[0].key;
  if (way === 'end') return pages[pages.length - 1].key;
  if (way === 'left') return pages[Math.max(0, at - 1)].key;
  if (way === 'right') return pages[Math.min(pages.length - 1, at + 1)].key;
  if (!boxes)
    return pages[
      Math.max(0, Math.min(pages.length - 1, at + (way === 'up' ? -1 : 1)))
    ].key;
  const rows = rowsOf(boxes);
  const r = rows.findIndex((row) => row.some((box) => box.key === from));
  const next = rows[r + (way === 'up' ? -1 : 1)];
  if (r < 0 || !next) return from;
  const box = rows[r].find((each) => each.key === from) as Box;
  const middle = box.x + box.w / 2;
  const away = (each: Box) => Math.abs(each.x + each.w / 2 - middle);
  return next.reduce((best, each) => (away(each) < away(best) ? each : best))
    .key;
}

/** Where ⌥ and an arrow put the targets: `step` places later (or earlier,
 *  below 0) among the pages that stay. A broken-up choice comes together
 *  beside its first page (going earlier) or its last (going later). */
function nudge(
  board: Board,
  keys: readonly string[],
  step: number,
): string | null {
  const moving = new Set(keys);
  const rest = board.pages.filter(({ key }) => !moving.has(key));
  let restBefore = 0;
  let first = -1;
  let last = -1;
  for (const { key } of board.pages) {
    if (moving.has(key)) {
      if (first < 0) first = restBefore;
      last = restBefore;
    } else restBefore++;
  }
  const at =
    step < 0 ? Math.max(0, first + step) : Math.min(rest.length, last + step);
  return at < rest.length ? rest[at].key : null;
}

/** Moves focus a way. With `extend`, every page from the anchor to the new
 *  focus is chosen. */
function go(state: BoardKeyState, way: Way, extend: boolean): BoardKeyAction {
  const { board } = state;
  const from = focused(board);
  // The first arrow with nothing focused focuses a page without moving on:
  // the first one chosen, or the first page.
  if (from === null) {
    const key = targetsOf(board)[0] ?? board.pages[0].key;
    return { do: 'board', board: { ...board, focus: key } };
  }
  const to = stepFrom(board, from, way, state.boxes);
  if (!extend) return { do: 'board', board: { ...board, focus: to } };
  const anchor =
    board.anchor !== null && board.pages.some(({ key }) => key === board.anchor)
      ? board.anchor
      : from;
  return {
    do: 'board',
    board: {
      ...board,
      selected: between(board, anchor, to),
      anchor,
      focus: to,
    },
  };
}

/** Moves the chosen pages, or the focused one, with ⌥ and an arrow. */
function carry(state: BoardKeyState, way: Way): BoardKeyAction | null {
  const { board } = state;
  const keys = targetsOf(board);
  if (keys.length === 0) return null;
  let before: string | null;
  if (way === 'start') before = board.pages[0].key;
  else if (way === 'end') before = null;
  else {
    const row = rowLength(focused(board) ?? keys[0], state.boxes);
    const step = { left: -1, right: 1, up: -row, down: row }[way];
    before = nudge(board, keys, step);
  }
  return { do: 'command', command: { do: 'move', keys, before } };
}

/** What a key does on the Board, or null when it isn't the Board's. */
export function boardKey(
  event: BoardKeyEvent,
  state: BoardKeyState,
): BoardKeyAction | null {
  const { board } = state;
  // ⌃ with arrows belongs to the system, and the Board uses no ⌃ keys.
  if (event.ctrlKey || board.pages.length === 0) return null;
  const { metaKey: meta, shiftKey: shift, altKey: alt } = event;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const arrow = ARROWS[key];

  if (arrow) {
    if (alt) {
      if (meta && arrow === 'up') return carry(state, 'start');
      if (meta && arrow === 'down') return carry(state, 'end');
      return meta || shift ? null : carry(state, arrow);
    }
    // ⌘↑ and ⌘↓ go to the first and last page, as Home and End do.
    if (meta) {
      if (arrow === 'up') return go(state, 'start', shift);
      if (arrow === 'down') return go(state, 'end', shift);
      return null;
    }
    return go(state, arrow, shift);
  }
  if ((key === 'Home' || key === 'End') && !meta && !alt) {
    return go(state, key === 'Home' ? 'start' : 'end', shift);
  }

  const targets = targetsOf(board);
  if (meta && !alt) {
    if (key === 'a' && !shift) return { do: 'board', board: selectAll(board) };
    if (key === 'z') return shift ? { do: 'redo' } : { do: 'undo' };
    if (key === 'd' && !shift && targets.length > 0) {
      return { do: 'command', command: { do: 'duplicate', keys: targets } };
    }
    if (key === 'Backspace' && !shift && targets.length > 0) {
      return { do: 'command', command: { do: 'remove', keys: targets } };
    }
    return null;
  }
  if (meta || alt) return null;

  switch (key) {
    case 'Escape': {
      const none = selectNone(board);
      return none === board ? null : { do: 'board', board: none };
    }
    case ' ': {
      const at = focused(board);
      return at === null || shift
        ? null
        : { do: 'board', board: toggle(board, at) };
    }
    case 'Backspace':
    case 'Delete':
      return targets.length === 0 || shift
        ? null
        : { do: 'command', command: { do: 'remove', keys: targets } };
    case 'r':
      return targets.length === 0
        ? null
        : {
            do: 'command',
            command: { do: 'turn', keys: targets, by: shift ? -90 : 90 },
          };
    case 'k': {
      // Where the tool splits: a part starts at the focused page, or no
      // longer does. The first page always starts one.
      const at = focused(board);
      if (at === null || shift || board.pages[0].key === at) return null;
      return {
        do: 'command',
        command: board.cuts.includes(at)
          ? { do: 'uncut', before: at }
          : { do: 'cut', before: at },
      };
    }
    case 'Enter': {
      const at = focused(board) ?? targets[0];
      return at === undefined || shift ? null : { do: 'look', key: at };
    }
    default:
      return null;
  }
}
