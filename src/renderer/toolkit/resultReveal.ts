// What is brought into view once a run on a tool's page has ended: its
// whole group of results, from the pill that says how it went to the last
// card, and again as the cards finish laying out (a picture, a failed
// card's button), until the person moves the canvas themselves. Plain
// logic, so the unit tests load it; RevealResult draws it.
import type { ScreenBox } from './canvasReveal';

/** A page's group of results (see Results.tsx), the newest first. */
export const RESULT_GROUP = '[data-result-group]';
/** The pill over a group, saying how its runs went (see FlowLink). */
export const RESULT_PILL = '[data-flow-pill]';
/** How long after a run ends its results are kept in view as they lay
 *  out: long enough for a card's picture and buttons to arrive. */
export const RESULT_SETTLE_MS = 2500;

/** Anything on the page that can be measured, as an element can. */
export type Measurable = { getBoundingClientRect(): ScreenBox };

/**
 * The box of a group of results: from its pill's top, as the line above
 * the pill is only a link to it, to the bottom of its last card.
 */
export function groupBox(group: ScreenBox, pill: ScreenBox | null): ScreenBox {
  const top = pill
    ? Math.min(Math.max(pill.top, group.top), group.bottom)
    : group.top;
  return { ...group, top, height: group.bottom - top };
}

/**
 * What is revealed of the page `root` once a run ends: its newest group of
 * results, measured afresh each time it is asked, as it lays out; null
 * with none.
 */
export function resultGroupOf<
  G extends Measurable & { querySelector(selector: string): Measurable | null },
>(
  root: { querySelector(selector: string): G | null } | null,
): Measurable | null {
  const group = root?.querySelector(RESULT_GROUP) ?? null;
  if (!group) return null;
  return {
    getBoundingClientRect: () =>
      groupBox(
        group.getBoundingClientRect(),
        group.querySelector(RESULT_PILL)?.getBoundingClientRect() ?? null,
      ),
  };
}

/**
 * Reveals at once, then again each time what is revealed is `resized`
 * (laid out anew), until `settleMs` have passed or it is stopped, as the
 * person moving the canvas does: never pulled back from where they went.
 */
export function followResult(
  reveal: () => void,
  now: () => number,
  settleMs = RESULT_SETTLE_MS,
) {
  const ends = now() + settleMs;
  let stopped = false;
  reveal();
  return {
    resized() {
      if (!stopped && now() <= ends) reveal();
    },
    stop() {
      stopped = true;
    },
  };
}
