import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  placeList,
  scrolledSincePlaced,
} from '../../shared/launcher/resultStack';
import { RESULTS_ID, resultId } from './ResultList';

/**
 * The one owner of the launcher list's scroll. The list is placed as its
 * selection moves, as what it shows changes (a run's card comes or goes, a
 * file is held or let go, its sections change), and as its height changes
 * while the person hasn't scrolled it since it was last placed. At its top
 * (its first row, its starting row, or no row) it is placed from there, so
 * a scroll from before never leaves a heading cut off under the cards;
 * elsewhere, from where it is. Not while it keeps its place after a
 * re-rank. Gives the ref to draw the list with.
 */
export function useListPlace({
  listRef,
  selected,
  selectedId,
  query,
  shown,
  atTop,
  holding,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  selected: number;
  /** The selected row's item, as rows can move under the selection. */
  selectedId: string | undefined;
  query: string;
  /** What the list shows, in short: a new value places it again. */
  shown: string;
  /** Whether the selection is at the list's top (atListTop). */
  atTop: boolean;
  holding: boolean;
}): (list: HTMLDivElement | null) => void {
  const now = useRef({ selected, atTop, holding });
  now.current = { selected, atTop, holding };
  /** Where the list was last placed; a scroll since is the person's. */
  const placedAt = useRef<number | null>(null);
  const place = useCallback(() => {
    const list = listRef.current;
    const { selected: at, atTop: fromTop, holding: kept } = now.current;
    if (!list || kept || list.clientHeight === 0) return;
    list.scrollTop = placeList({
      ...listSpans(list, at),
      top: list.scrollTop,
      height: list.clientHeight,
      max: list.scrollHeight - list.clientHeight,
      below: Number.parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0,
      fromTop,
    });
    placedAt.current = list.scrollTop;
  }, [listRef]);

  useLayoutEffect(place, [place, selected, selectedId, query, shown]);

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
