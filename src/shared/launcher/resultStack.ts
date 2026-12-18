// The run cards above the launcher's list, and the list under them: where
// the list is scrolled to as the cards or the panel change its height,
// which edges of the cards' stack fade as more cards lie past them, and
// where the keys go between the two. No Electron, Node or React imports, so
// the launcher page and the unit tests load it.

/** A row of the list, measured from the top of what the list scrolls. */
export interface RowSpan {
  top: number;
  bottom: number;
}

/** The list, as it is when its height has just changed. */
export interface ListSpan {
  /** How far it is scrolled. */
  top: number;
  /** How tall it is shown. */
  height: number;
  /** The selected row, if one is. */
  row: RowSpan | null;
  /** What is kept clear above the selected row as it is scrolled to: its
   *  section's heading, when it is the first row there. */
  above: number;
  /** What is kept clear below it: the list's end above the footer. */
  below: number;
}

/**
 * Where the list is scrolled to once its height changes, as when run cards
 * come above it or the panel grows from slim to whole. The list's top, with
 * its first heading whole, whenever the selected row is in sight from
 * there; otherwise the least scroll that brings that row, and the heading
 * above it when it is a section's first, into sight. A scroll kept from a
 * shorter list would otherwise leave a heading half cut off at the top.
 */
export function scrollForHeight(list: ListSpan): number {
  const { top, height, row, above, below } = list;
  if (height <= 0) return top;
  if (!row || row.bottom + below <= height) return 0;
  if (row.top - above < top) return Math.max(0, row.top - above);
  if (row.bottom + below > top + height) return row.bottom + below - height;
  return top;
}

/** Which edges of the cards' stack fade: where more cards lie past them,
 *  so a card is never seen cut off at a hard edge. */
export interface StackEdges {
  above: boolean;
  below: boolean;
}

export function stackEdges(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): StackEdges {
  // A pixel's leeway, as a zoomed page scrolls by fractions of one.
  return {
    above: scrollTop > 1,
    below: scrollHeight - scrollTop - clientHeight > 1,
  };
}

/** Whether ↑ in the search field goes to the run cards: only from the
 *  list's first row, or with no row selected. From any other row it moves
 *  up the list, rows passed over above a starting row included. */
export const upToCards = (selected: number): boolean => selected <= 0;

/** The row the list shows as selected: none while the keys are in a card,
 *  so only one thing is ever shown as having them. */
export const shownSelected = (selected: number, keysInCards: boolean) =>
  keysInCards ? -1 : selected;

/** Whether what main now holds was handed over anew, which takes the keys
 *  to the search field wherever they were, a card's button included, so
 *  one ↵ runs the selected row for it. */
export const heldAnew = (
  before: string | null | undefined,
  incoming: { id: string } | null,
): boolean => incoming !== null && incoming.id !== before;
