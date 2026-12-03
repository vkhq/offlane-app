// Choosing pages on the Board: by click, ⌘-click, ⇧-click, a marquee, or by
// what the pages are. Choosing is not a step to undo, so these give a Board
// for `withBoard` rather than a command.
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.
import {
  type Board,
  type Box,
  isLandscape,
  placesOf,
} from 'offlane-core/shared/pdf/board';

/** Keys from `a` to `b`, both included, in the Board's order. */
export function between(board: Board, a: string, b: string): string[] {
  const places = placesOf(board.pages);
  const from = places.get(a);
  const to = places.get(b);
  if (from === undefined || to === undefined) return [];
  return board.pages
    .slice(Math.min(from, to), Math.max(from, to) + 1)
    .map(({ key }) => key);
}

/** `chosen` added after `kept`, with none twice. */
function union(kept: readonly string[], chosen: readonly string[]): string[] {
  const seen = new Set(kept);
  const all = [...kept];
  for (const key of chosen) {
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(key);
  }
  return all;
}

/** A click on a page. Alone it chooses that page only; with ⌘ it adds or
 *  takes away that page; with ⇧ it chooses every page from the anchor to it,
 *  and with ⌘⇧ adds those to what was chosen. */
export function click(
  board: Board,
  key: string,
  mods: { meta: boolean; shift: boolean },
): Board {
  if (!board.pages.some((page) => page.key === key)) return board;
  if (mods.shift) {
    const places = placesOf(board.pages);
    const from = [board.anchor, board.focus].find(
      (each) => each !== null && places.has(each),
    );
    const anchor = from ?? key;
    const range = between(board, anchor, key);
    const selected = mods.meta ? union(board.selected, range) : range;
    return { ...board, selected, anchor, focus: key };
  }
  if (mods.meta) {
    const selected = board.selected.includes(key)
      ? board.selected.filter((each) => each !== key)
      : [...board.selected, key];
    return { ...board, selected, anchor: key, focus: key };
  }
  return { ...board, selected: [key], anchor: key, focus: key };
}

/** Space on the focused page: chooses it, or no longer. */
export function toggle(board: Board, key: string): Board {
  return click(board, key, { meta: true, shift: false });
}

/** Chooses these keys, in this order, with the anchor and focus on the
 *  first. Keys not on the Board are left out. */
export function choose(board: Board, keys: readonly string[]): Board {
  const places = placesOf(board.pages);
  const selected = union(
    [],
    keys.filter((key) => places.has(key)),
  );
  const first = selected[0] ?? null;
  return { ...board, selected, anchor: first, focus: first ?? board.focus };
}

/** ⌘A. */
export const selectAll = (board: Board): Board =>
  choose(
    board,
    board.pages.map(({ key }) => key),
  );

/** Esc: nothing chosen. Focus stays where it was. */
export const selectNone = (board: Board): Board =>
  board.selected.length === 0 && board.anchor === null
    ? board
    : { ...board, selected: [], anchor: null };

export type Which = 'odd' | 'even' | 'landscape' | 'portrait';

/** The Select… menu: odd and even are by place on the Board, counted from
 *  1, as the numbers under the pages are. */
export function selectWhich(board: Board, which: Which): Board {
  const keys = board.pages
    .filter((page, i) => {
      if (which === 'odd') return i % 2 === 0;
      if (which === 'even') return i % 2 === 1;
      return isLandscape(page) === (which === 'landscape');
    })
    .map(({ key }) => key);
  return choose(board, keys);
}

/** Chooses pages by place, counted from 1, as a typed range gives them.
 *  Places off the Board are left out. */
export function selectPlaces(board: Board, places: readonly number[]): Board {
  const keys = places
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= board.pages.length)
    .map((n) => board.pages[n - 1].key);
  return choose(board, keys);
}

/** The places of the chosen pages, counted from 1, lowest first: what the
 *  range typed in the panel shows. */
export function selectedPlaces(board: Board): number[] {
  const places = placesOf(board.pages);
  return board.selected
    .map((key) => places.get(key))
    .filter((place) => place !== undefined)
    .map((place) => place + 1)
    .sort((a, b) => a - b);
}

/** The chosen keys in the Board's order. */
export function selectedInOrder(board: Board): string[] {
  const chosen = new Set(board.selected);
  return board.pages.filter(({ key }) => chosen.has(key)).map(({ key }) => key);
}

/** What an action applies to: the chosen pages, or the focused page when
 *  none are chosen, in the Board's order. */
export function targetsOf(board: Board): string[] {
  const chosen = selectedInOrder(board);
  if (chosen.length > 0) return chosen;
  return board.focus !== null &&
    board.pages.some(({ key }) => key === board.focus)
    ? [board.focus]
    : [];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The rectangle between where a marquee started and where the pointer is,
 *  whichever way it was dragged. */
export const rectFrom = (
  a: { x: number; y: number },
  b: { x: number; y: number },
): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

const touches = (box: Box, rect: Rect) =>
  box.x < rect.x + rect.w &&
  rect.x < box.x + box.w &&
  box.y < rect.y + rect.h &&
  rect.y < box.y + box.h;

/** A marquee drawn on the background. `start` is the Board as the marquee
 *  began, so dragging back over a page lets it go again. With `add` (⌘ or
 *  ⇧ held) pages are added to what was chosen at the start. */
export function marquee(
  start: Board,
  rect: Rect,
  boxes: readonly Box[],
  add: boolean,
): Board {
  const places = placesOf(start.pages);
  const hits = boxes
    .filter((box) => places.has(box.key) && touches(box, rect))
    .sort((a, b) => (places.get(a.key) ?? 0) - (places.get(b.key) ?? 0))
    .map(({ key }) => key);
  const selected = add ? union(start.selected, hits) : union([], hits);
  const first = hits[0] ?? null;
  return {
    ...start,
    selected,
    anchor: first ?? (add ? start.anchor : null),
    focus: first ?? start.focus,
  };
}
