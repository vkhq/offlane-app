// Where the handle between a page as it is and as it would be made sits:
// a share of the page's width from its left edge, from 0 (all of it shown
// as it would be) to 100 (all as it is). Moved by dragging, or by keys as
// any slider is. Pure, so the tests load it.

/** Where the handle starts: half and half. */
export const HALF = 50;
/** How far one press of an arrow moves it, and with ⇧ or Page Up/Down. */
export const STEP = 2;
export const BIG_STEP = 20;

const within = (at: number) =>
  Number.isFinite(at) ? Math.min(100, Math.max(0, at)) : HALF;

/** Where the handle goes for `key` from `at`; null for a key it doesn't
 *  take, which is left to the page. */
export function handleKey(key: string, at: number, shift = false) {
  const step = shift ? BIG_STEP : STEP;
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return within(at - step);
    case 'ArrowRight':
    case 'ArrowUp':
      return within(at + step);
    case 'PageDown':
      return within(at - BIG_STEP);
    case 'PageUp':
      return within(at + BIG_STEP);
    case 'Home':
      return 0;
    case 'End':
      return 100;
    default:
      return null;
  }
}

/** Where the handle goes for a pointer at `x`, over a page drawn from
 *  `left` and `width` wide, in the same unit. */
export function handleAt(x: number, left: number, width: number): number {
  if (!(width > 0)) return HALF;
  return within(((x - left) / width) * 100);
}

/** What a screen reader hears of the handle: how much of each is shown. */
export function handleWords(at: number): string {
  const before = Math.round(within(at));
  return `${before}% as it is, ${100 - before}% smaller`;
}
