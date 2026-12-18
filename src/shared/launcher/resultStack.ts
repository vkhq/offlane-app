// The run cards above the launcher's list, and the list under them: where
// the list is scrolled to as its selection, what it shows or its height
// change, which edges of the cards' stack fade as more cards lie past them, and
// where the keys go between the two. No Electron, Node or React imports, so
// the launcher page and the unit tests load it.

/** A row or a heading of the list, measured from the top of what the
 *  list scrolls. */
export interface Span {
  top: number;
  bottom: number;
}

/** The list, as it is when it is to be placed. */
export interface ListPlace {
  /** How far it is scrolled now. */
  top: number;
  /** How tall it is shown. */
  height: number;
  /** The furthest it scrolls. */
  max: number;
  /** What is kept clear below the selected row: the list's end above the
   *  footer. */
  below: number;
  /** Every section's heading. */
  headings: readonly Span[];
  /** The selected row, if one is. */
  row: Span | null;
  /** The heading of the selected row's section. */
  heading: Span | null;
  /** Whether the selected row is its section's first, so its heading is
   *  kept in sight with it. */
  first: boolean;
  /** Placed from the list's top, as at its first row or its starting row,
   *  rather than from where it is scrolled now. */
  fromTop: boolean;
}

/**
 * Where the list is scrolled to. From its top, as after a run, on
 * reopening or with the field cleared: at its top, its first heading
 * whole, however many cards and rows there are; the selected row stays
 * selected, even below what is seen or under the fade above the footer,
 * and comes into view as the person moves the selection or types. Else
 * the least scroll from where it is that shows the selected row clear of
 * the footer, and its heading too when it is a section's first. And it
 * never stops with a heading cut at its top: the heading is shown whole,
 * or scrolled past.
 */
export function placeList(list: ListPlace): number {
  const { height, max, below, headings, row, heading, first, fromTop } = list;
  if (height <= 0) return list.top;
  if (fromTop) return 0;
  if (!row) return list.top;
  // The least scroll that shows the row clear of the footer, and the most
  // that keeps its top (and its heading, for a section's first) in sight.
  const least = Math.max(0, row.bottom + below - height);
  const most = Math.max(0, first && heading ? heading.top : row.top);
  let at = Math.max(0, Math.min(Math.max(list.top, least), most, max));
  // A heading cut at the top is shown whole, or scrolled past where the
  // list reaches that far; else shown whole, the row then nearer the foot.
  const cut = headings.find((one) => one.top < at && at < one.bottom);
  if (cut) at = cut.top >= least || cut.bottom > max ? cut.top : cut.bottom;
  return at;
}

/** What the list is placed for: the cards and the held file above its
 *  rows, its rows, what is typed, which show of the panel it is, and its
 *  selection. */
export interface PlaceWhy {
  /** The run cards and what is held (listShownKey). */
  shown: string;
  /** Its rows, in short (listRowsKey). */
  rows: string;
  query: string;
  /** Counts the panel's shows: a new one is a reopen. */
  opened: number;
  selected: number;
  selectedId: string | undefined;
  /** Whether no row is chosen, so the selection is the starting row. */
  free: boolean;
}

/**
 * Whether the list is placed from its top, by why it is placed, never by
 * which row is selected. Only as it first draws, as a run's card comes or
 * goes or the held file changes, as the panel is reopened, and as the field
 * is cleared, its selection left to the starting row. And after one of
 * these, as long as only its rows change under the same starting row, as a
 * run's rows come after its card. Anything else is placed as a move, the
 * selected row scrolled just far enough to be seen: text typed, Back from a
 * tool picked first, a row the app moved the selection to (as for a held
 * file's rows offered again, or as a refused row is left), and a move of
 * the person's, by a key or a click, onto the starting row too. `movedTo`
 * is the row the person last moved the selection to, if they have since it
 * was placed; `wasFromTop`, whether it was last placed from its top.
 */
export function placedFromTop(
  before: PlaceWhy | null,
  now: PlaceWhy,
  movedTo: string | null | undefined,
  wasFromTop: boolean,
): boolean {
  const selection =
    !before ||
    before.selected !== now.selected ||
    before.selectedId !== now.selectedId;
  if (
    selection &&
    movedTo !== undefined &&
    movedTo === (now.selectedId ?? null)
  ) {
    return false;
  }
  if (!before || before.shown !== now.shown || before.opened !== now.opened) {
    return true;
  }
  if (before.query !== now.query) return now.query === '' && now.free;
  return (
    wasFromTop &&
    now.free &&
    before.free &&
    before.selectedId === now.selectedId
  );
}

/** Whether the person has scrolled the list since it was last placed at
 *  `placed`: a list they scrolled is left where they put it as its height
 *  changes. Not when it was placed past `max`, the furthest it scrolls now,
 *  and is at `max`: the browser moved it there as the list grew, and it is
 *  placed again. A pixel's leeway, as a zoomed page scrolls by fractions. */
export const scrolledSincePlaced = (
  placed: number | null,
  top: number,
  max: number = Number.POSITIVE_INFINITY,
): boolean =>
  placed !== null &&
  Math.abs(top - placed) > 1 &&
  !(placed > max + 1 && Math.abs(top - max) <= 1);

/** What is above the list's rows, in short, for placing it from its top
 *  as it changes: how many run cards there are, and what is held. */
export const listShownKey = (
  cards: number,
  held: string | null | undefined,
): string => `${cards}|${held ?? ''}`;

/** The list's rows, in short, for placing it again as they change: each
 *  section's heading, its number of rows and its first. */
export const listRowsKey = (
  sections: readonly {
    heading: string;
    items: readonly { id: string }[];
  }[],
): string =>
  sections
    .map(
      ({ heading, items }) =>
        `${heading}:${items.length}:${items[0]?.id ?? ''}`,
    )
    .join('|');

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

/** Whether the cards' stack goes back to its top as its cards change from
 *  `before` to `now`: as a new card comes, unless the keys are in the
 *  stack, so the button with them stays in sight. */
export const stackToTop = (
  before: ReadonlySet<string>,
  now: readonly string[],
  keysIn: boolean,
): boolean => !keysIn && now.some((id) => !before.has(id));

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

/** The run cards drawn, and how many are folded away behind a line that
 *  opens them. */
export interface FoldedCards<Card> {
  shown: Card[];
  more: number;
}

/**
 * The run cards drawn above the list, newest first as given: the newest,
 * every run still under way, so its progress and Cancel stay in sight, and
 * every card drawn already since the panel showed (`drawn`, by id), so a
 * run watched under way never folds away as it ends, nor a card opened
 * from the line. Only cards never drawn wait behind a line that says how
 * many there are, so the list keeps most of the panel.
 */
export function foldedCards<Card extends { id: string; state: string }>(
  cards: readonly Card[],
  drawn: ReadonlySet<string>,
): FoldedCards<Card> {
  const shown = cards.filter(
    (card, index) =>
      index === 0 || card.state === 'running' || drawn.has(card.id),
  );
  return { shown, more: cards.length - shown.length };
}

/** The cards drawn since the panel showed, once `ids` are drawn too: the
 *  same set where none of them is new, so nothing is drawn again for it.
 *  With no cards at all, as when the panel hides and forgets them, none:
 *  the next show folds afresh. */
export function drawnSince(
  drawn: ReadonlySet<string>,
  ids: readonly string[],
  cards: number,
): ReadonlySet<string> {
  if (cards === 0) return drawn.size === 0 ? drawn : new Set();
  return ids.every((id) => drawn.has(id)) ? drawn : new Set([...drawn, ...ids]);
}
