// Where the frames round a split PDF's parts go on the Board: one frame for
// each run of a part's pages within a row, so a part that goes on to the
// next row is framed in each, and the part's name over the first.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.

import type { Grid } from './grid';
import { THUMB_PAD } from './thumb';

/** One frame: the part it is of, where it is in the Board's pixels, and
 *  whether the part's name goes over it. */
export interface PartFrame {
  part: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The place on the Board of its first page. */
  from: number;
  named: boolean;
}

/** The first place on the Board of each part, by part. */
export function partFirsts(partAt: readonly (number | null)[]): number[] {
  const firsts: number[] = [];
  partAt.forEach((part, place) => {
    if (part !== null && firsts[part] === undefined) firsts[part] = place;
  });
  return firsts;
}

/**
 * The frames for the pages drawn, `first` to `last` (not included). Each
 * page's part is `partAt[place]`, or null for a page in none (one left
 * out). `firsts` is partFirsts of the same.
 */
export function framesOf(
  grid: Pick<Grid, 'boxes' | 'rowOf' | 'rowHeight'>,
  first: number,
  last: number,
  partAt: readonly (number | null)[],
  firsts: readonly number[],
): PartFrame[] {
  const frames: PartFrame[] = [];
  const end = Math.min(last, grid.boxes.length, partAt.length);
  let open: PartFrame | null = null;
  for (let place = Math.max(0, first); place < end; place++) {
    const part = partAt[place];
    const box = grid.boxes[place];
    const row = grid.rowOf[place];
    const goesOn =
      open !== null &&
      part === open.part &&
      place > 0 &&
      grid.rowOf[place - 1] === row;
    if (part === null) {
      open = null;
      continue;
    }
    if (goesOn && open) {
      open.w = box.x + box.w + THUMB_PAD - open.x;
      continue;
    }
    open = {
      part,
      x: box.x - THUMB_PAD,
      y: box.y - THUMB_PAD,
      w: box.w + 2 * THUMB_PAD,
      h: grid.rowHeight,
      from: place,
      named: firsts[part] === place,
    };
    frames.push(open);
  }
  return frames;
}
