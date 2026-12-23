// What Batch Rename's list shows and does, worked out apart from drawing it:
// which rows are in view, where a dragged row would land, and the words of
// its foot and its button. No React, Node or Electron here.

import {
  type RenameRow,
  problemWords,
  renameCounts,
} from 'offlane-core/shared/rename/problems';

/**
 * The rows to draw for a list scrolled to `scrollTop` and `height` pixels
 * tall, with `extra` more each side so a quick scroll shows no gap: only
 * these are drawn, so a thousand rows cost what a dozen do. `last` is one
 * past the last.
 */
export function rowsInView(
  scrollTop: number,
  height: number,
  rowHeight: number,
  count: number,
  extra = 6,
): { first: number; last: number } {
  if (count <= 0 || rowHeight <= 0) return { first: 0, last: 0 };
  const top = Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0;
  const tall = Number.isFinite(height) ? Math.max(0, height) : 0;
  const first = Math.max(0, Math.floor(top / rowHeight) - extra);
  const last = Math.min(count, Math.ceil((top + tall) / rowHeight) + extra);
  return { first: Math.min(first, last), last };
}

/** Room the window takes around the rows (its tabs, the page's title,
 *  the files' step, the list's controls and foot), then the strip the zoom
 *  buttons float in and the fade above it (see Canvas.tsx), in pixels, so
 *  the button stays in view and clear of them. */
const AROUND_ROWS = 340 + 52 + 24;

/** How many rows the list shows before it scrolls in a window `height`
 *  pixels tall: as many as leave its button in view, from 4 to 12. */
export function rowsToShow(height: number, rowHeight: number): number {
  if (!Number.isFinite(height) || rowHeight <= 0) return 12;
  return Math.min(
    12,
    Math.max(4, Math.floor((height - AROUND_ROWS) / rowHeight)),
  );
}

/** The place a row dragged to `y` (pixels from the top of all the rows,
 *  scrolled-away ones included) would be put at, from 0. */
export function dropPlace(y: number, rowHeight: number, count: number): number {
  if (count <= 0 || rowHeight <= 0 || !Number.isFinite(y)) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor(y / rowHeight)));
}

/**
 * How far to scroll the list to bring row `index` into view, or null when
 * it is already: as little as it takes, so the rows don't jump.
 */
export function scrollToRow(
  index: number,
  scrollTop: number,
  height: number,
  rowHeight: number,
): number | null {
  const top = index * rowHeight;
  if (top < scrollTop) return top;
  if (top + rowHeight > scrollTop + height)
    return top + rowHeight - Math.max(rowHeight, height);
  return null;
}

/** What is changing, as its button counts it: files, folders, or items
 *  when there are both. */
function counted(count: number, rows: readonly RenameRow[]): string {
  let files = 0;
  let folders = 0;
  for (const row of rows) {
    if (row.status !== 'change') continue;
    if (row.file.isFolder) folders++;
    else files++;
  }
  const [one, many] =
    files > 0 && folders > 0
      ? ['Item', 'Items']
      : folders > 0
        ? ['Folder', 'Folders']
        : ['File', 'Files'];
  return `${count} ${count === 1 ? one : many}`;
}

/** The button's words: "Rename 12 Files", or just "Rename" while nothing
 *  would change. */
export function renameAction(rows: readonly RenameRow[]): string {
  const { changing } = renameCounts(rows);
  return changing === 0 ? 'Rename' : `Rename ${counted(changing, rows)}`;
}

/** What the list's foot says: "2 of 4 will change · 1 problem". */
export function countsLine(rows: readonly RenameRow[]): string {
  const { total, changing, problems } = renameCounts(rows);
  const parts = [`${changing} of ${total} will change`];
  if (problems > 0)
    parts.push(`${problems} ${problems === 1 ? 'problem' : 'problems'}`);
  return parts.join(' · ');
}

/** Why the button is held, or null when something will change. */
export function heldReason(rows: readonly RenameRow[]): string | null {
  const { total, changing, problems } = renameCounts(rows);
  if (total === 0 || changing > 0) return null;
  if (problems === total)
    return total === 1
      ? 'This name can’t be changed: see its row.'
      : 'None of these names can be changed: see each row.';
  return 'Nothing would change yet: type or choose how to rename.';
}

/** A row as a screen reader says it. */
export function rowWords(row: RenameRow): string {
  const name = row.file.name;
  switch (row.status) {
    case 'unchanged':
      return `${name}, unchanged`;
    case 'problem':
      return `${name}, left as it is: ${problemWords(row.problem!)}`;
    default:
      return `${name}, becomes ${row.newName}`;
  }
}
