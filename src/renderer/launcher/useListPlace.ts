import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  type PlaceWhy,
  placedFromTop,
  placeList,
  scrolledSincePlaced,
} from '../../shared/launcher/resultStack';
import { RESULTS_ID, resultId } from './ResultList';

/**
 * The one owner of the launcher list's scroll. The list is placed as its
 * selection moves, as what it shows changes (a run's card comes or goes, a
 * file is held or let go, its sections change), as the panel is reopened,
 * and as its height changes while the person hasn't scrolled it since it
 * was last placed. Why it is placed says how (placedFromTop): at its top
 * for all but a move of the person's, which scrolls from where it is just
 * far enough to show the row. Not while it keeps its place after a
 * re-rank. Gives the ref to draw the list with.
 */
export function useListPlace({
  listRef,
  selected,
  selectedId,
  query,
  shown,
  rows,
  opened,
  movedTo,
  free,
  holding,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  selected: number;
  /** The selected row's item, as rows can move under the selection. */
  selectedId: string | undefined;
  query: string;
  /** The cards and the held file above the rows, in short: a new value
   *  places it from its top. */
  shown: string;
  /** Its rows, in short: a new value places it again. */
  rows: string;
  /** The panel's shows, counted: a new one is a reopen. */
  opened: number;
  /** The row the person last moved the selection to, by a key or a click,
   *  if they have since the list was placed; set by the page, and let go of
   *  here as the list is placed. */
  movedTo: RefObject<string | null | undefined>;
  /** Whether no row is chosen, so the selection is the starting row. */
  free: boolean;
  holding: boolean;
}): (list: HTMLDivElement | null) => void {
  const why: PlaceWhy = {
    shown,
    rows,
    query,
    opened,
    selected,
    selectedId,
    free,
  };
  const now = useRef({ why, holding });
  now.current = { why, holding };
  /** What the list was last placed for, and whether from its top: a change
   *  of height places it again as it was placed. */
  const placedFor = useRef<PlaceWhy | null>(null);
  const fromTop = useRef(true);
  /** Where the list was last placed; a scroll since is the person's. */
  const placedAt = useRef<number | null>(null);
  const place = useCallback(() => {
    const list = listRef.current;
    const { why: at, holding: kept } = now.current;
    // Only for something changed: a change of height alone, or a drawing
    // that changed nothing it is placed for, places it as it was placed.
    if (!samePlace(placedFor.current, at)) {
      fromTop.current = placedFromTop(
        placedFor.current,
        at,
        movedTo.current,
        fromTop.current,
      );
      placedFor.current = at;
      movedTo.current = undefined;
    }
    if (!list || kept || list.clientHeight === 0) return;
    list.scrollTop = placeList({
      ...listSpans(list, at.selected),
      top: list.scrollTop,
      height: list.clientHeight,
      max: list.scrollHeight - list.clientHeight,
      below: Number.parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0,
      fromTop: fromTop.current,
    });
    placedAt.current = list.scrollTop;
  }, [listRef, movedTo]);

  useLayoutEffect(place, [
    place,
    selected,
    selectedId,
    query,
    shown,
    rows,
    opened,
    free,
  ]);

  // The list as it is drawn: it is drawn anew as views open and close.
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const listRefSet = useCallback(
    (element: HTMLDivElement | null) => {
      listRef.current = element;
      setList(element);
    },
    [listRef],
  );
  useEffect(() => {
    if (!list) return;
    let height = list.clientHeight;
    const observer = new ResizeObserver(() => {
      if (list.clientHeight === height) return;
      height = list.clientHeight;
      // A list the person has scrolled is left where they put it.
      const max = list.scrollHeight - list.clientHeight;
      if (scrolledSincePlaced(placedAt.current, list.scrollTop, max)) return;
      place();
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [list, place]);
  return listRefSet;
}

/** Whether the list is placed for the same as before. */
const samePlace = (before: PlaceWhy | null, now: PlaceWhy): boolean =>
  before !== null &&
  before.shown === now.shown &&
  before.rows === now.rows &&
  before.free === now.free &&
  before.query === now.query &&
  before.opened === now.opened &&
  before.selected === now.selected &&
  before.selectedId === now.selectedId;

/** The list's headings, its row at `selected` and that row's heading, as
 *  far down as they are in what the list scrolls. Measured in the page's
 *  own lengths, as the list scrolls in them, not in the zoomed ones of the
 *  Interface Size. */
function listSpans(list: HTMLElement, selected: number) {
  const span = (element: HTMLElement) => {
    const top = offsetIn(element, list);
    return { top, bottom: top + element.offsetHeight };
  };
  const headingSelector = `[id^="${RESULTS_ID}-heading-"]`;
  const headings = [...list.querySelectorAll<HTMLElement>(headingSelector)];
  const row = selected < 0 ? null : document.getElementById(resultId(selected));
  const inList = row !== null && list.contains(row);
  // A section's rows and its heading share one parent, which is not a
  // group: the list must have the rows as its own for accessibility.
  const heading = inList
    ? row.parentElement?.querySelector<HTMLElement>(headingSelector)
    : null;
  return {
    headings: headings.map(span),
    row: inList ? span(row) : null,
    heading: heading ? span(heading) : null,
    first: inList && !!heading && row.previousElementSibling === heading,
  };
}

/** How far down `element` is in what `list` scrolls, whatever its scroll:
 *  offsets never count it. */
function offsetIn(element: HTMLElement, list: HTMLElement): number {
  let top = 0;
  let at: Element | null = element;
  while (at instanceof HTMLElement && at !== list.offsetParent) {
    top += at.offsetTop;
    at = at.offsetParent;
  }
  return top - list.offsetTop;
}
