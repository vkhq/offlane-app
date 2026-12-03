// Finding words in the Viewer, and going to links: what is found on which
// of the Viewer's pages, which find is shown and which comes next, the
// words that count them, the keys that work while finding, where a box on
// a page is drawn, and how far to scroll to bring one into view.
//
// The Viewer shows pages in an order of its own, which may come from more
// than one PDF and may be turned, so what main finds in a PDF is placed on
// the Viewer's pages here.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.
import type { Box } from 'offlane-core/shared/pdf/jobs';
import { turnBox } from 'offlane-core/shared/pdf/place';
import type { Hit } from 'offlane-core/shared/pdf/text';
import { MAX_HITS } from 'offlane-core/shared/pdf/text';
import type { PdfId, Turn } from 'offlane-core/shared/pdf/types';
import {
  type ViewBox,
  type ViewLayout,
  maxScroll,
} from 'offlane-core/shared/pdf/view';

/** What is found on one of the Viewer's pages: a box for each line. */
export interface Found {
  /** The page's place in the Viewer, from 0. */
  place: number;
  boxes: Box[];
}

/** A page as the Viewer shows it: the page of a PDF it comes from. */
export interface FindPage {
  doc: PdfId | null;
  page: number;
}

/**
 * What each PDF's search found, on the Viewer's pages, in their order: a
 * page shown twice has its finds twice, and one not shown has none.
 */
export function foundOn(
  pages: readonly FindPage[],
  hits: ReadonlyMap<PdfId, readonly Hit[]>,
): Found[] {
  const byPage = new Map<string, Hit[]>();
  for (const [doc, list] of hits) {
    for (const hit of list) {
      const key = `${doc}:${hit.page}`;
      const there = byPage.get(key);
      if (there) there.push(hit);
      else byPage.set(key, [hit]);
    }
  }
  const found: Found[] = [];
  pages.forEach((page, place) => {
    if (page.doc === null) return;
    for (const hit of byPage.get(`${page.doc}:${page.page}`) ?? []) {
      found.push({ place, boxes: hit.boxes.map((box) => [...box] as Box) });
    }
  });
  return found;
}

/** The first find on or after the page `place`, going round to the start;
 *  -1 when nothing was found. */
export function firstFrom(found: readonly Found[], place: number): number {
  if (found.length === 0) return -1;
  const at = found.findIndex((each) => each.place >= place);
  return at === -1 ? 0 : at;
}

/** The find after (`by` 1) or before (-1) `at`, going round at the ends. */
export function stepFound(at: number, count: number, by: 1 | -1): number {
  if (count <= 0) return -1;
  if (at < 0) return by === 1 ? 0 : count - 1;
  return (((at + by) % count) + count) % count;
}

/** The places of the pages that have something found on them. */
export const placesFound = (found: readonly Found[]): Set<number> =>
  new Set(found.map((each) => each.place));

const counted = (n: number) => n.toLocaleString('en-GB');

/**
 * How the finds are counted beside the field: "3 of 12", with "+" when a
 * search stopped at the most it finds; "Not Found" when there are none;
 * empty before anything is looked for.
 */
export function foundWords(
  at: number,
  count: number,
  capped: boolean,
  searched: boolean,
): string {
  if (!searched) return '';
  if (count === 0) return 'Not Found';
  const of = `${counted(count)}${capped ? '+' : ''}`;
  return at < 0 ? `${of} found` : `${counted(at + 1)} of ${of}`;
}

/** Whether a search found as many as it ever finds, so there may be more. */
export const isCapped = (hits: readonly Hit[]): boolean =>
  hits.length >= MAX_HITS;

/** A key press, as finding looks at it. */
export interface FindPress {
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

/** What a key does while the Viewer shows: ⌘F opens finding (or goes back
 *  to its field); ⌘G and ⇧⌘G go to the next and last find. */
export function viewerFindKey(
  press: FindPress,
): 'open' | 'next' | 'previous' | null {
  if (!press.metaKey || press.altKey || press.ctrlKey) return null;
  const key = press.key.toLowerCase();
  if (key === 'f' && !press.shiftKey) return 'open';
  if (key === 'g') return press.shiftKey ? 'previous' : 'next';
  return null;
}

/** What a key does in the find field: ↵ and ⇧↵ go through the finds, Esc
 *  closes it. */
export function fieldFindKey(
  press: FindPress,
): 'next' | 'previous' | 'close' | null {
  if (press.metaKey || press.altKey || press.ctrlKey) return null;
  if (press.key === 'Enter') return press.shiftKey ? 'previous' : 'next';
  if (press.key === 'Escape') return 'close';
  return null;
}

/**
 * Where a box on a page, in points on the page as its file shows it, is
 * drawn in what the Viewer scrolls: turned as the Viewer turns the page,
 * and placed on the page's box. `size` is the page's size as the file shows
 * it, in points.
 */
export function boxOnView(
  box: Box,
  size: readonly [number, number],
  turn: Turn,
  page: ViewBox,
  scale: number,
): ViewBox {
  const [x, y, w, h] = turnBox(box, size, turn);
  return {
    x: page.x + x * scale,
    y: page.y + y * scale,
    w: w * scale,
    h: h * scale,
  };
}

/** Room kept round a box scrolled into view, in CSS pixels. */
export const REVEAL_ROOM = 48;

/**
 * Where to scroll so that `rect` is in view: the scroll as it is when it
 * already is, with `REVEAL_ROOM` round it; otherwise with it a third of the
 * way down the view, and across as little as needed. A box larger than the
 * view shows its top left.
 */
export function revealScroll(
  layout: ViewLayout,
  scroll: { top: number; left: number },
  rect: ViewBox,
): { top: number; left: number } {
  const { width, height } = layout.view;
  const most = maxScroll(layout);
  const within = (value: number, top: number) =>
    Number.isFinite(value) ? Math.min(top, Math.max(0, value)) : 0;

  let { top, left } = scroll;
  const room = Math.min(REVEAL_ROOM, height / 4);
  if (rect.y < top + room || rect.y + rect.h > top + height - room) {
    top =
      rect.h + 2 * room > height
        ? rect.y - room
        : rect.y - Math.max(room, height / 3 - rect.h / 2);
  }
  const across = Math.min(REVEAL_ROOM, width / 4);
  if (rect.x < left + across) left = rect.x - across;
  else if (rect.x + rect.w > left + width - across) {
    left =
      rect.w + 2 * across > width
        ? rect.x - across
        : rect.x + rect.w + across - width;
  }
  return { top: within(top, most.top), left: within(left, most.left) };
}

/**
 * Where to scroll to go to `at` points down the page at `place`, as an
 * inside link says: that spot a little below the top of the view. The
 * scroll across is kept.
 */
export function linkScroll(
  layout: ViewLayout,
  scroll: { top: number; left: number },
  place: number,
  at: number,
  height: number,
  turn: Turn,
): { top: number; left: number } {
  const box = layout.boxes[place];
  if (!box) return scroll;
  // On a page turned on its side, down the page is across the view: the
  // page's top is shown instead.
  const down = turn === 0 ? at : turn === 180 ? Math.max(0, height - at) : 0;
  const most = maxScroll(layout);
  const top = box.y + down * layout.scale - REVEAL_ROOM / 2;
  return {
    top: Math.min(most.top, Math.max(0, top)),
    left: scroll.left,
  };
}
