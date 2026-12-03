// How one page's thumbnail is laid out and which picture it shows. A
// thumbnail has its page's shape from the start, so nothing around it moves
// when the picture arrives, and a turn given on the Board is drawn by
// turning the picture, never by asking for a new one.
//
// A page that has been drawn once is remembered by the URL it came from, so
// a thumbnail that grows shows the smaller picture scaled up until the sharp
// one comes, and one that shrinks reuses what it has.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.

import {
  type PageWidth,
  pageWidths,
  widthFor,
} from 'offlane-core/shared/pdf/pageUrl';
import type { PdfId, Turn } from 'offlane-core/shared/pdf/types';

/** The heights a thumbnail's page is shown at, in CSS pixels: what the
 *  Board's size slider steps through. */
export const thumbHeights = [96, 140, 200, 280] as const;
export type ThumbHeight = (typeof thumbHeights)[number];

/** Room round a page inside its cell, where the selection's colour shows. */
export const THUMB_PAD = 6;
/** The line under a page that holds its number. */
export const CAPTION_HEIGHT = 20;

/** The widest or tallest a page's box is drawn, as a ratio of its sides.
 *  A page longer than this (a till receipt, a banner) is drawn smaller
 *  inside a box this shape, so one odd page can't fill a whole row. */
export const ASPECT_LIMIT = 6;

/** The narrowest a page's box is where words still fit beside "Try
 *  Again"; a narrower one shows the button alone. */
export const WORDS_FIT = 120;

/** A size in CSS pixels. */
export interface Size {
  width: number;
  height: number;
}

export interface ThumbLayout {
  /** The page's box as it is seen, turn included. */
  box: Size;
  /** The picture before it is turned, centred in the box and then turned
   *  by `turn`, so after turning it fills the box exactly. */
  picture: Size;
  turn: Turn;
}

/** A4, for a page whose size is missing or makes no sense. */
const fallback: readonly [number, number] = [595, 842];

const sane = (side: number) => Number.isFinite(side) && side > 0;

/**
 * Where a page goes in a thumbnail `height` pixels tall. `size` is the page
 * as the file shows it, in points; `turn` is what the Board has added. The
 * box is rounded to whole pixels so rows line up; the picture keeps the
 * page's exact shape.
 */
export function thumbLayout(
  size: readonly [number, number],
  turn: Turn,
  height: number,
): ThumbLayout {
  const [w, h] = sane(size[0]) && sane(size[1]) ? size : fallback;
  const across = turn === 90 || turn === 270;
  const [shownW, shownH] = across ? [h, w] : [w, h];
  const tall = sane(height) ? height : thumbHeights[0];
  const aspect = Math.min(
    ASPECT_LIMIT,
    Math.max(1 / ASPECT_LIMIT, shownW / shownH),
  );
  const box = { width: Math.max(1, Math.round(tall * aspect)), height: tall };
  // Fitted to the box before it was rounded, so a page within the limit
  // fills the box's height exactly and is never blurred by a part pixel.
  const scale = Math.min((tall * aspect) / shownW, tall / shownH);
  const shown = { width: shownW * scale, height: shownH * scale };
  const picture = across ? { width: shown.height, height: shown.width } : shown;
  return { box, picture, turn };
}

/** The whole cell a thumbnail takes on the Board, padding and number
 *  included, so the Board can measure rows without drawing them. */
export function cellSize(
  size: readonly [number, number],
  turn: Turn,
  height: number,
): Size {
  const { box } = thumbLayout(size, turn, height);
  return {
    width: box.width + 2 * THUMB_PAD,
    height: box.height + 2 * THUMB_PAD + CAPTION_HEIGHT,
  };
}

/** The width to ask the page's picture for: sharp at the picture's own
 *  width on this screen. */
export const pictureWidth = (layout: ThumbLayout, pixelRatio = 1): PageWidth =>
  widthFor(layout.picture.width, pixelRatio);

/** What one page is remembered by. A new version of the file is a new
 *  page, so an old picture is never shown for it. */
export const pictureKey = (doc: PdfId, page: number, version: number) =>
  `${doc}/${page}/${version}`;

/** What a thumbnail shows now, and whether it still has to load the
 *  picture it wants. */
export interface PictureChoice {
  /** A picture already drawn: the one wanted, one a little larger, or a
   *  smaller one to scale up meanwhile. Null when there is none. */
  show: string | null;
  /** Whether `show` is the picture to keep; if not, the wanted one is
   *  loaded over it. */
  done: boolean;
}

/** How much larger than wanted a remembered picture may be and still be
 *  used instead of drawing the one wanted: one step of the width list. */
const largerLimit = 2;

/**
 * The pictures already drawn, by page and width, as their URLs. Kept for
 * the most recently used `limit` pages, so a long document scrolled end to
 * end doesn't keep every picture it ever showed. The page holds on to each
 * picture remembered here (pictures are never cached, so one nothing holds
 * would be asked for again), and lets go of those these calls give back.
 */
export class PictureMemory {
  private readonly pages = new Map<string, Map<PageWidth, string>>();

  constructor(private readonly limit = 400) {}

  /** Notes that `url` has been drawn and shown for this page and width.
   *  Gives back the URLs no longer remembered because of it. */
  remember(key: string, width: PageWidth, url: string): string[] {
    const dropped: string[] = [];
    const widths = this.pages.get(key) ?? new Map<PageWidth, string>();
    this.pages.delete(key);
    const before = widths.get(width);
    if (before !== undefined && before !== url) dropped.push(before);
    widths.set(width, url);
    this.pages.set(key, widths);
    while (this.pages.size > this.limit) {
      const oldest = this.pages.keys().next().value;
      if (oldest === undefined) break;
      dropped.push(...this.forget(oldest));
    }
    return dropped;
  }

  /** Forgets one page's pictures, one that failed to show again, say, and
   *  gives back their URLs. */
  forget(key: string): string[] {
    const widths = this.pages.get(key);
    this.pages.delete(key);
    return widths ? [...widths.values()] : [];
  }

  /** Forgets every picture of one PDF, as when it is closed, and gives
   *  back their URLs. */
  forgetDoc(doc: PdfId): string[] {
    const dropped: string[] = [];
    // Taking a key out of a Map while going through it is safe.
    for (const key of this.pages.keys())
      if (key.startsWith(`${doc}/`)) dropped.push(...this.forget(key));
    return dropped;
  }

  /**
   * What to show for a page wanted at `wanted`. The picture at that width
   * if it was drawn, or the next one up; otherwise the largest smaller one
   * to scale up while the wanted one loads.
   */
  pick(key: string, wanted: PageWidth): PictureChoice {
    const widths = this.pages.get(key);
    if (!widths) return { show: null, done: false };
    // Used again, so it is kept longest.
    this.pages.delete(key);
    this.pages.set(key, widths);

    let larger: string | null = null;
    let smaller: string | null = null;
    for (const width of pageWidths) {
      const url = widths.get(width);
      if (!url) continue;
      if (width < wanted) smaller = url;
      else if (width <= wanted * largerLimit && larger === null) larger = url;
    }
    if (larger) return { show: larger, done: true };
    return { show: smaller, done: false };
  }

  get size() {
    return this.pages.size;
  }
}
