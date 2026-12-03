// Looking closely at one page of the Board: how big it is drawn, which page
// is next, what a key does there, and which page is looked at when the one
// being looked at goes. The page is shown fitted to the space it has, or at
// its real size, or twice it, and ← and → go through the pages without
// going back to the Board.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.

import { type Board, placesOf } from 'offlane-core/shared/pdf/board';
import type { BoardKeyAction, BoardKeyEvent } from './boardKeys';
import type { Size, ThumbLayout } from './thumb';
import { toggle } from './select';
import type { Turn } from 'offlane-core/shared/pdf/types';

/** How big the page is drawn: fitted to the space, or at 100% or 200% of
 *  its size in points. */
export const closeZooms = ['fit', 1, 2] as const;
export type CloseZoom = (typeof closeZooms)[number];

/** What each size is called on its button. */
export const zoomWords: Record<CloseZoom, string> = {
  fit: 'Fit',
  1: '100%',
  2: '200%',
};

/** Room left round the page inside the space it is fitted to. */
export const CLOSE_PAD = 24;

/** The most a fitted page is enlarged: a small page (a ticket, a label) is
 *  not blown up past the point its picture can stay sharp. */
export const FIT_MOST = 4;

/** A4, for a page whose size is missing or makes no sense. */
const fallback: readonly [number, number] = [595, 842];

const sane = (side: number) => Number.isFinite(side) && side > 0;

/** A page's layout when looked at closely: as a thumbnail's, with the
 *  scale it is drawn at, in CSS pixels to a point. */
export interface CloseLayout extends ThumbLayout {
  scale: number;
}

/**
 * Where a page goes when looked at closely. `size` is the page as the file
 * shows it, in points; `turn` is what the Board has added; `area` is the
 * space it is shown in, padding not yet taken off. Fitted, the whole page
 * is seen at once; at 100% and 200% it may be larger than the space, which
 * then scrolls.
 */
export function closeLayout(
  size: readonly [number, number],
  turn: Turn,
  zoom: CloseZoom,
  area: Size,
): CloseLayout {
  const [w, h] = sane(size[0]) && sane(size[1]) ? size : fallback;
  const across = turn === 90 || turn === 270;
  const [shownW, shownH] = across ? [h, w] : [w, h];
  let scale: number;
  if (zoom === 'fit') {
    const roomW = Math.max(1, area.width - 2 * CLOSE_PAD);
    const roomH = Math.max(1, area.height - 2 * CLOSE_PAD);
    scale = Math.min(FIT_MOST, roomW / shownW, roomH / shownH);
  } else scale = zoom;
  const box = {
    width: Math.max(1, Math.round(shownW * scale)),
    height: Math.max(1, Math.round(shownH * scale)),
  };
  const shown = { width: shownW * scale, height: shownH * scale };
  const picture = across ? { width: shown.height, height: shown.width } : shown;
  return { box, picture, turn, scale };
}

/** The next size up or down, staying at the ends. */
export function zoomStep(zoom: CloseZoom, by: 1 | -1): CloseZoom {
  const at = closeZooms.indexOf(zoom);
  return closeZooms[Math.max(0, Math.min(closeZooms.length - 1, at + by))];
}

/**
 * The page to look at now. The one asked for while it is on the Board;
 * while it is gone (removed, or undone away), the page that took its
 * `place`, or the last page if it was at the end. Null when the Board has
 * no pages left.
 */
export function lookingAt(
  board: Board,
  key: string,
  place: number,
): string | null {
  const { pages } = board;
  if (pages.length === 0) return null;
  if (pages.some((page) => page.key === key)) return key;
  const at = Math.max(0, Math.min(pages.length - 1, Math.floor(place) || 0));
  return pages[at].key;
}

/** The pages beside the one looked at, the next first, as ← and → would
 *  go to them: their pictures are fetched before they are asked for. */
export function neighbours(board: Board, key: string): string[] {
  const at = placesOf(board.pages).get(key);
  if (at === undefined) return [];
  return [board.pages[at + 1]?.key, board.pages[at - 1]?.key].filter(
    (each): each is string => each !== undefined,
  );
}

/** "Page 3 of 12", or "Page iv (3 of 12)" when the PDF numbers it
 *  itself; `number` is what the Board writes under it. */
export function closerTitle(number: string, place: number, count: number) {
  const position = `${place + 1} of ${count}`;
  return number === String(place + 1)
    ? `Page ${position}`
    : `Page ${number} (${position})`;
}

/** What a key does while a page is looked at closely: what the Board's
 *  keys do, to this page alone, and closing, going through the pages and
 *  changing the size. Null leaves the key to whatever has the focus. */
export type CloserAction =
  | Exclude<BoardKeyAction, { do: 'look' }>
  | { do: 'close' }
  | { do: 'go'; key: string }
  | { do: 'zoom'; zoom: CloseZoom };

export function closerKey(
  event: BoardKeyEvent,
  state: { board: Board; key: string; zoom: CloseZoom },
): CloserAction | null {
  const { board, key: looked, zoom } = state;
  if (event.ctrlKey) return null;
  const { metaKey: meta, shiftKey: shift, altKey: alt } = event;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const places = placesOf(board.pages);
  const at = places.get(looked);
  if (at === undefined) return key === 'Escape' ? { do: 'close' } : null;
  const go = (to: number) => {
    const next = board.pages[Math.max(0, Math.min(board.pages.length - 1, to))];
    return next.key === looked ? null : { do: 'go' as const, key: next.key };
  };

  if (meta && !alt) {
    if (key === 'z') return shift ? { do: 'redo' } : { do: 'undo' };
    if (key === 'Backspace' && !shift)
      return { do: 'command', command: { do: 'remove', keys: [looked] } };
    // ⌘+ and ⌘− are the app's own zoom, and stay so.
    return null;
  }
  if (meta || alt) return null;

  switch (key) {
    case 'Escape':
      return { do: 'close' };
    case 'ArrowLeft':
      return shift ? null : go(at - 1);
    case 'ArrowRight':
      return shift ? null : go(at + 1);
    case 'Home':
      return shift ? null : go(0);
    case 'End':
      return shift ? null : go(board.pages.length - 1);
    case ' ':
      return shift ? null : { do: 'board', board: toggle(board, looked) };
    case 'Backspace':
    case 'Delete':
      return shift
        ? null
        : { do: 'command', command: { do: 'remove', keys: [looked] } };
    case 'r':
      return {
        do: 'command',
        command: { do: 'turn', keys: [looked], by: shift ? -90 : 90 },
      };
    // Bigger and smaller without ⌘, which the app keeps for itself.
    case '=':
    case '+': {
      const next = zoomStep(zoom, 1);
      return next === zoom ? null : { do: 'zoom', zoom: next };
    }
    case '-': {
      const next = zoomStep(zoom, -1);
      return next === zoom ? null : { do: 'zoom', zoom: next };
    }
    case '0':
      return zoom === 'fit' ? null : { do: 'zoom', zoom: 'fit' };
    default:
      return null;
  }
}

/**
 * Where to scroll after the page's size changes, so the point in the middle
 * of the view stays in the middle. `middle` is that point as a share of the
 * old page (0 to 1), `content` the new scrolled size and `view` the space
 * it is seen in, along one side. Never before the start or past the end.
 */
export function keepMiddle(
  middle: number,
  content: number,
  view: number,
): number {
  const share = Number.isFinite(middle) ? Math.max(0, Math.min(1, middle)) : 0;
  const most = Math.max(0, content - view);
  return Math.max(0, Math.min(most, share * content - view / 2));
}
