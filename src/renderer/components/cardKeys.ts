// SPDX-License-Identifier: GPL-3.0-or-later
// Where an arrow key goes from one of Home's tools: to the next or the one
// before with → and ←, and to the nearest one in the row below or above with
// ↓ and ↑, whichever group that row is in. It goes by where the tools are
// drawn, so it is the same for cards that wrap, rows that scroll sideways
// and a list. No React or page here, so it is tested without them.

/** Where a tool is drawn. */
export type Box = { left: number; top: number; width: number; height: number };

/** The part of a key press this looks at. */
export type ArrowPress = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

// The middle of a card, which stays where it is as the card grows under the
// pointer or in focus.
const middle = (box: Box) => box.left + box.width / 2;
const centre = (box: Box) => box.top + box.height / 2;

/** How far apart two middles are still in one row, in px. */
const SAME_ROW = 1;

/**
 * Which of `boxes`, in the page's order, `press` goes to from the one at
 * `at`; null where it goes nowhere, and the key is the page's own. In a
 * list, one tool to a line, only ↓ and ↑ move.
 */
export function arrowTarget(
  press: ArrowPress,
  boxes: readonly Box[],
  at: number,
  list = false,
): number | null {
  if (press.metaKey || press.ctrlKey || press.altKey || press.shiftKey) {
    return null;
  }
  const from = boxes[at];
  if (!from) return null;
  if (press.key === 'ArrowRight' || press.key === 'ArrowLeft') {
    const next = at + (press.key === 'ArrowRight' ? 1 : -1);
    return list || !boxes[next] ? null : next;
  }
  if (press.key !== 'ArrowDown' && press.key !== 'ArrowUp') return null;
  const way = press.key === 'ArrowDown' ? 1 : -1;
  /** How far on a box's row is, and how far to the side the box is. */
  const on = (box: Box) => (centre(box) - centre(from)) * way;
  const aside = (box: Box) => Math.abs(middle(box) - middle(from));
  let best: number | null = null;
  boxes.forEach((box, index) => {
    if (on(box) <= SAME_ROW) return;
    const held = best === null ? null : boxes[best]!;
    const nearer = held && on(box) - on(held);
    if (
      held === null ||
      nearer! < -SAME_ROW ||
      (nearer! <= SAME_ROW && aside(box) < aside(held))
    ) {
      best = index;
    }
  });
  return best;
}
