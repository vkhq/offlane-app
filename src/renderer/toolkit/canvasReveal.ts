/** A box on the screen, as getBoundingClientRect gives it. */
export type ScreenBox = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

/**
 * How far a canvas's camera moves for `element` to be in view of `view`,
 * kept `margin` clear of its edges: its top near the top (`start`), its
 * bottom near the bottom (`end`), or only as far as it must to be whole
 * (`nearest`), from its top if it is taller than the window. Centred
 * across, if it isn't in view across.
 *
 * `ahead` is how much further a glide under way will still carry the
 * camera. The element is measured where it is drawn now, part way, so it
 * is moved on by that much first: else a second reveal during a glide (a
 * run's result card after the focus moved onto it) adds to the first and
 * goes too far.
 */
export function revealShift(
  view: ScreenBox,
  element: ScreenBox,
  place: 'start' | 'end' | 'nearest',
  margin: number,
  ahead: { x: number; y: number } = { x: 0, y: 0 },
): { dx: number; dy: number } {
  const top = element.top + ahead.y;
  const bottom = element.bottom + ahead.y;
  const left = element.left + ahead.x;
  const right = element.right + ahead.x;
  const fromTop = view.top + margin - top;
  const fromBottom = view.bottom - margin - bottom;
  let dy = 0;
  if (place === 'start') dy = fromTop;
  else if (place === 'end') dy = fromBottom;
  else if (
    top < view.top + margin ||
    element.height > view.height - margin * 2
  ) {
    dy = fromTop;
  } else if (bottom > view.bottom - margin) dy = fromBottom;
  const dx =
    left < view.left + margin || right > view.right - margin
      ? view.left + view.width / 2 - (left + element.width / 2)
      : 0;
  return { dx, dy };
}

/**
 * How far up a card's foot is drawn from its own place, so that it stays
 * in view while the rest of the card passes behind it, as `position:
 * sticky` would have it if the canvas scrolled: 0 where it is in view as it
 * is, and never further than the top of its card. All in the content's own
 * pixels, down from its top: `foot` and `card` are where each is, and
 * `seen` is as far down as the window shows.
 */
export function footShift(
  foot: { top: number; height: number },
  card: { top: number },
  seen: number,
): number {
  const over = foot.top + foot.height - seen;
  return over > 0 ? -Math.min(over, Math.max(0, foot.top - card.top)) : 0;
}

/** Whether a foot drawn from `top` to `bottom` is in the last `fade` pixels
 *  before `seen`, where the content fades out: nothing fades there then, or
 *  its button would. */
export const footInFade = (
  { top, bottom }: { top: number; bottom: number },
  seen: number,
  fade: number,
) => top < seen && bottom > seen - fade;
