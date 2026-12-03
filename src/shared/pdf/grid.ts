// Where the Board draws its pages: rows of equal height, as many pages to a
// row as fit, each page keeping its shape. Everything is measured from the
// pages' sizes, never from the screen, so a Board of thousands of pages
// knows where every page is while only the few near the view are drawn.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.

import type { BoardPage, Box } from 'offlane-core/shared/pdf/board';
import {
  CAPTION_HEIGHT,
  THUMB_PAD,
  type ThumbHeight,
  cellSize,
  thumbHeights,
} from './thumb';

/** Room round the pages and between them, in CSS pixels. `across` is the
 *  space between two pages in a row: wide enough to be a target of its
 *  own. */
export const GRID_SPACE = {
  side: 24,
  top: 20,
  bottom: 40,
  across: 16,
  down: 12,
} as const;

/** One row: its first page, how many pages it has, and its top. */
export interface GridRow {
  first: number;
  count: number;
  y: number;
}

export interface Grid {
  rows: GridRow[];
  /** Each page's box, in the Board's order: the page itself, without the
   *  room round it or its number. */
  boxes: Box[];
  /** The row each page is in, by place. */
  rowOf: number[];
  /** How tall a row is, number included. */
  rowHeight: number;
  /** How tall the whole Board is. */
  height: number;
}

/**
 * Lays the pages out in rows `width` pixels wide, each page `height` pixels
 * tall. A page wider than the room still gets a row of its own.
 */
export function gridOf(
  pages: readonly BoardPage[],
  width: number,
  height: ThumbHeight,
): Grid {
  const room = Math.max(0, width - 2 * GRID_SPACE.side);
  const rowHeight = height + 2 * THUMB_PAD + CAPTION_HEIGHT;
  const rows: GridRow[] = [];
  const boxes: Box[] = [];
  const rowOf: number[] = [];
  let x = 0;
  pages.forEach((page, i) => {
    const cell = cellSize(page.size, page.turn, height);
    let row = rows[rows.length - 1];
    if (!row || (row.count > 0 && x + GRID_SPACE.across + cell.width > room)) {
      row = {
        first: i,
        count: 0,
        y: GRID_SPACE.top + rows.length * (rowHeight + GRID_SPACE.down),
      };
      rows.push(row);
      x = 0;
    } else if (row.count > 0) x += GRID_SPACE.across;
    boxes.push({
      key: page.key,
      x: GRID_SPACE.side + x + THUMB_PAD,
      y: row.y + THUMB_PAD,
      w: cell.width - 2 * THUMB_PAD,
      h: height,
    });
    rowOf.push(rows.length - 1);
    row.count++;
    x += cell.width;
  });
  const last = rows[rows.length - 1];
  return {
    rows,
    boxes,
    rowOf,
    rowHeight,
    height: last ? last.y + rowHeight + GRID_SPACE.bottom : 0,
  };
}

/** Where a page's whole cell starts, room and number included. */
export const cellAt = (box: { x: number; y: number }) => ({
  x: box.x - THUMB_PAD,
  y: box.y - THUMB_PAD,
});

/** The pages to draw: `first` to `last`, `last` not included. Those from
 *  `seenFirst` to `seenLast` are in view; the rest are just beyond it. */
export interface GridWindow {
  first: number;
  last: number;
  seenFirst: number;
  seenLast: number;
}

/** The rows a band of the Board crosses, first and last included; null when
 *  it crosses none. */
function rowsIn(grid: Grid, top: number, bottom: number) {
  if (grid.rows.length === 0) return null;
  const pitch = grid.rowHeight + GRID_SPACE.down;
  const clamp = (n: number) => Math.max(0, Math.min(grid.rows.length - 1, n));
  // Rows are evenly spaced, so a row is found by its place, not by a search.
  const from = clamp(Math.floor((top - GRID_SPACE.top) / pitch));
  const to = clamp(Math.floor((bottom - GRID_SPACE.top) / pitch));
  return { from, to };
}

/**
 * The pages to draw for a view from `top`, `view` pixels tall: those in
 * view, and whole rows on each side while no more than `beyond` pages are
 * drawn out of view in all, so scrolling a little shows pages already
 * there and a long Board never draws much more than it shows.
 */
export function windowOf(
  grid: Grid,
  top: number,
  view: number,
  beyond = 60,
): GridWindow {
  const seen = rowsIn(grid, top, top + Math.max(0, view));
  if (!seen) return { first: 0, last: 0, seenFirst: 0, seenLast: 0 };
  const { rows } = grid;
  const end = (r: number) => rows[r].first + rows[r].count;
  let above = seen.from;
  let below = seen.to;
  let extra = 0;
  // Rows are added one on each side in turn, so the view has room both
  // ways, until the next would pass the limit.
  for (let turn = 0; ; turn++) {
    const down = turn % 2 === 0;
    const next = down ? below + 1 : above - 1;
    const other = down ? above - 1 : below + 1;
    const pick = next >= 0 && next < rows.length ? next : other;
    if (pick < 0 || pick >= rows.length) break;
    if (extra + rows[pick].count > beyond) break;
    extra += rows[pick].count;
    if (pick > below) below = pick;
    else above = pick;
  }
  return {
    first: rows[above].first,
    last: end(below),
    seenFirst: rows[seen.from].first,
    seenLast: end(seen.to),
  };
}

/**
 * Where to scroll so the page at `place` is in full view, from `top` with
 * a view `view` pixels tall: the same place when it already is, else just
 * far enough, with a little room past it.
 */
export function scrollToShow(
  grid: Grid,
  place: number,
  top: number,
  view: number,
): number {
  const row = grid.rows[grid.rowOf[place]];
  if (!row) return top;
  const margin = GRID_SPACE.down;
  const start = Math.max(0, row.y - margin);
  const end = row.y + grid.rowHeight + margin;
  if (start < top) return start;
  // A row taller than the view shows its top.
  if (end > top + view) return Math.min(start, end - view);
  return top;
}

/** The first page of the first row still showing in a view from `top`:
 *  what stays in place when the pages change size or the Board changes
 *  width. */
export function pageAtTop(grid: Grid, top: number): number {
  if (grid.rows.length === 0) return 0;
  const pitch = grid.rowHeight + GRID_SPACE.down;
  // The first row whose bottom is below the top of the view.
  const r = Math.floor((top - GRID_SPACE.top - grid.rowHeight) / pitch) + 1;
  return grid.rows[Math.max(0, Math.min(grid.rows.length - 1, r))].first;
}

/** Where to scroll to put the row of the page at `place` at the top, with
 *  the space above it showing; `pageAtTop` finds the same page there. */
export function topOfPage(grid: Grid, place: number): number {
  const r = grid.rowOf[place];
  const row = grid.rows[r];
  return row && r > 0 ? row.y - GRID_SPACE.down : 0;
}

/** How close to the top or bottom of the view a marquee starts scrolling,
 *  and how fast it goes at most, in pixels a frame. */
export const EDGE_ZONE = 48;
export const EDGE_SPEED = 28;

/**
 * How far to scroll this frame while a marquee is drawn with the pointer at
 * `y`, in a view from `top` to `bottom` (all in the window's pixels): up
 * (below 0) or down, faster nearer the edge and fastest past it; 0 away
 * from the edges.
 */
export function edgeSpeed(y: number, top: number, bottom: number): number {
  const zone = Math.min(EDGE_ZONE, (bottom - top) / 4);
  if (zone <= 0) return 0;
  const speed = (into: number) =>
    Math.ceil(EDGE_SPEED * Math.min(1, Math.max(0, into) / zone));
  if (y < top + zone) return -speed(top + zone - y);
  if (y > bottom - zone) return speed(y - (bottom - zone));
  return 0;
}

/** The next size up (`by` 1) or down (-1) from `height`, which stays at the
 *  ends of the list. */
export function stepHeight(height: ThumbHeight, by: 1 | -1): ThumbHeight {
  const at = thumbHeights.indexOf(height);
  const next = Math.max(0, Math.min(thumbHeights.length - 1, at + by));
  return thumbHeights[next];
}

/** A size remembered as text, if it is one of the sizes; else 140. */
export function heightFrom(saved: unknown): ThumbHeight {
  return (
    thumbHeights.find((each) => each === saved || String(each) === saved) ?? 140
  );
}

/** How much ⌥-scrolling changes the size by one step. */
export const WHEEL_STEP = 60;

/**
 * ⌥ and the wheel: adds a scroll of `delta` to what has gathered, and says
 * whether to step a size up (scrolling up) or down. A trackpad sends many
 * small scrolls, so they are gathered until they make one step.
 */
export function wheelStep(
  gathered: number,
  delta: number,
): { gathered: number; by: 1 | -1 | 0 } {
  const total = gathered + (Number.isFinite(delta) ? delta : 0);
  if (total <= -WHEEL_STEP) return { gathered: 0, by: 1 };
  if (total >= WHEEL_STEP) return { gathered: 0, by: -1 };
  return { gathered: total, by: 0 };
}

/**
 * The number under a page: the PDF's own label for it when the PDF gives
 * one of its own ("iv"), else its place on the Board, counted from 1, so
 * the numbers follow the pages as they are moved.
 */
export function numberUnder(
  label: string | undefined,
  page: number,
  place: number,
): string {
  return label && label !== String(page + 1) ? label : String(place + 1);
}
