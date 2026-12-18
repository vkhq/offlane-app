// SPDX-License-Identifier: GPL-3.0-or-later
// The row of Settings › Keys and Names to show as it next draws, where the
// page was opened for one item: the hotkey another app holds, from what
// this Mac still needs. Kept apart from the page, which is drawn only once
// Settings shows it, and asked for once: a row shown is let go of, as is
// one the page doesn't list.
//
// No React and no `window` here, so it is tested without a page.

/** The longest item id kept: far longer than any the launcher gives. */
const MAX_ITEM = 600;

let asked: string | null = null;

/** Shows `itemId`'s row as Keys and Names next draws. Anything but an id
 *  is let go of. */
export function askKeysRow(itemId: unknown): void {
  asked =
    typeof itemId === 'string' && itemId !== '' && itemId.length <= MAX_ITEM
      ? itemId
      : null;
}

/** The row asked for, where the page lists it, given once; null where
 *  none was, or the page doesn't list it. */
export function takeKeysRow(
  rows: readonly { itemId: string }[],
): string | null {
  const wanted = asked;
  asked = null;
  if (wanted === null) return null;
  return rows.some((row) => row.itemId === wanted) ? wanted : null;
}
