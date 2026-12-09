// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's window: its messages, its hotkey and size, which page a route of
// the launcher's names, and where the window goes when it shows. Pure, so
// main, the page and the tests all load it. The pages themselves are the
// core's (offlane-core/shared/launcher/pad.ts).
import { isPadId } from 'offlane-core/shared/launcher/pad';

/** Every message between Pad's page and main. Each page channel reaches
 *  the one core method of the same name (see main/ipc/pages.ts); the rest
 *  are the window's own. */
export const PAD_IPC = {
  list: 'pad:list',
  search: 'pad:search',
  get: 'pad:get',
  create: 'pad:create',
  update: 'pad:update',
  pin: 'pad:pin',
  remove: 'pad:remove',
  restore: 'pad:restore',
  pictureStart: 'pad:picture-start',
  picturePart: 'pad:picture-part',
  pictureFinish: 'pad:picture-finish',
  pictureCancel: 'pad:picture-cancel',
  picture: 'pad:picture',
  /** page → main: put the window away. */
  hide: 'pad:hide',
  /** page → main: open a link of a page in the browser. */
  openLink: 'pad:open-link',
  /** main → page: show this page, or the one last shown (`null`). */
  open: 'pad:open',
} as const;

/** What main tells the page to open. */
export type PadOpen = { id: string | null };

/** The window's hotkey, ⌥⌘P, held while Offlane runs. */
export const PAD_HOTKEY = 'Alt+Command+P';

/** The window's size when first shown, and the least it may be. */
export const PAD_SIZE = { width: 440, height: 560 } as const;
export const PAD_MIN_SIZE = { width: 320, height: 240 } as const;

/** How much of the window must be on a screen for it to come back where it
 *  was: enough of its top to take hold of and drag. */
const KEEP_SEEN = { width: 80, height: 40 } as const;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The page a route of the main window's names: `/pad/<id>`, which the core
 *  asks for when a page's row is opened from the launcher. */
export function padIdFromRoute(route: unknown): string | null {
  if (typeof route !== 'string') return null;
  const match = /^\/pad\/([^/?#]+)$/.exec(route);
  return match && isPadId(match[1]) ? match[1] : null;
}

const isCoordinate = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  Math.abs(value) <= 100_000;

/** Where the window was, as kept in its file; null for anything that isn't
 *  a place, which the file may hold after a crash or by hand. */
export function readPlace(raw: unknown): Rect | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, width, height } = raw as Record<string, unknown>;
  if (![x, y, width, height].every(isCoordinate)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  return {
    x: x as number,
    y: y as number,
    width: width as number,
    height: height as number,
  };
}

/** How much of `a` lies in `b`, across and down. */
function overlap(a: Rect, b: Rect) {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

/** `size` no smaller than the least, and no larger than `area`. */
function fitted(size: { width: number; height: number }, area: Rect) {
  return {
    width: Math.max(
      Math.min(size.width, area.width),
      Math.min(PAD_MIN_SIZE.width, area.width),
    ),
    height: Math.max(
      Math.min(size.height, area.height),
      Math.min(PAD_MIN_SIZE.height, area.height),
    ),
  };
}

/**
 * Where the window shows. Where it was last, if its top is still on one of
 * the screens' work areas (a screen unplugged since may have taken it);
 * otherwise at its first size, in the middle of `near`, the work area of
 * the screen the pointer is on.
 */
export function placePad(
  saved: Rect | null,
  areas: readonly Rect[],
  near: Rect,
): Rect {
  if (saved) {
    const top = { ...saved, height: Math.min(saved.height, KEEP_SEEN.height) };
    const home = areas.find((area) => {
      const seen = overlap(top, area);
      return (
        seen.width >= Math.min(KEEP_SEEN.width, saved.width) &&
        seen.height >= Math.min(KEEP_SEEN.height, saved.height)
      );
    });
    if (home) return { x: saved.x, y: saved.y, ...fitted(saved, home) };
  }
  const size = fitted(PAD_SIZE, near);
  return {
    x: Math.round(near.x + (near.width - size.width) / 2),
    y: Math.round(near.y + (near.height - size.height) / 2),
    ...size,
  };
}

/** What the hotkey does: put the window away if it is in front, or bring
 *  it forward, from hidden or from behind another app. */
export const hotkeyDoes = (window: {
  visible: boolean;
  focused: boolean;
}): 'show' | 'hide' => (window.visible && window.focused ? 'hide' : 'show');

/** Whether a link in a page may be opened, in the browser or the mail
 *  app: never a file, nor anything that runs. */
export function openableLink(href: unknown): href is string {
  if (typeof href !== 'string' || href.length > 2048) return false;
  try {
    const { protocol } = new URL(href);
    return (
      protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}
