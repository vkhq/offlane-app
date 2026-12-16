// What is brought into view once a run on a tool's page has ended: its
// whole group of results, from the pill that says how it went to the last
// card, once it has stopped changing size, and again if a card grows later
// (a picture, a failed card's button), until the person moves the canvas
// themselves. Plain logic, so the unit tests load it; RevealResult draws
// it.
import type { ScreenBox } from './canvasReveal';

/** A page's group of results (see Results.tsx), the newest first. */
export const RESULT_GROUP = '[data-result-group]';
/** The pill over a group, saying how its runs went (see FlowLink). */
export const RESULT_PILL = '[data-flow-pill]';
/** How long the results must keep their size before they are revealed:
 *  a failed card's message, help and button, a picture or a font can each
 *  land a frame or two after the last, and a reveal part way leaves the
 *  rest below the window. */
export const RESULT_STILL_MS = 300;

/** Anything on the page that can be measured, as an element can. */
export type Measurable = { getBoundingClientRect(): ScreenBox };

/**
 * The box of a group of results: from its pill's top, as the line above
 * the pill is only a link to it, to the bottom of its last card. Each side
 * is copied by name: a DOMRect keeps them on its prototype, so spreading
 * one copies none of them, and a box without its bottom is never moved up
 * to show it.
 */
export function groupBox(group: ScreenBox, pill: ScreenBox | null): ScreenBox {
  const top = pill
    ? Math.min(Math.max(pill.top, group.top), group.bottom)
    : group.top;
  return {
    top,
    bottom: group.bottom,
    left: group.left,
    right: group.right,
    width: group.width,
    height: group.bottom - top,
  };
}

/**
 * What is revealed of the page `root` once a run ends: its newest group of
 * results, found and measured afresh each time it is asked, as it lays
 * out and may be drawn anew; null with none.
 */
export function resultGroupOf<
  G extends Measurable & { querySelector(selector: string): Measurable | null },
>(
  root: { querySelector(selector: string): G | null } | null,
): Measurable | null {
  const first = root?.querySelector(RESULT_GROUP) ?? null;
  if (!root || !first) return null;
  return {
    getBoundingClientRect: () => {
      const group = root.querySelector(RESULT_GROUP) ?? first;
      return groupBox(
        group.getBoundingClientRect(),
        group.querySelector(RESULT_PILL)?.getBoundingClientRect() ?? null,
      );
    },
  };
}

/**
 * Reveals the results once they have stopped changing size: each time
 * they are `resized`, it waits until `stillMs` have passed with no other
 * change, then reveals once. So a card that grows after the run's final
 * state (its help and button arriving) is shown whole, rather than as it
 * was part way. It goes on watching: a change after that is revealed the
 * same way once it, too, has settled, however late it comes. Stopped, as
 * the person moving the canvas stops it, nothing more is revealed: they
 * are never pulled back from where they went.
 */
export function followResult({
  reveal,
  later,
  cancel,
  stillMs = RESULT_STILL_MS,
}: {
  reveal: () => void;
  /** Runs `run` once `ms` have passed, as setTimeout does; gives what
   *  cancel takes. */
  later: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
  stillMs?: number;
}) {
  let stopped = false;
  let waiting: number | null = null;
  const stop = () => {
    stopped = true;
    if (waiting !== null) cancel(waiting);
    waiting = null;
  };
  return {
    /** They changed size (or were first drawn): wait for them to settle. */
    resized() {
      if (stopped) return;
      if (waiting !== null) cancel(waiting);
      waiting = later(() => {
        waiting = null;
        if (!stopped) reveal();
      }, stillMs);
    },
    stop,
  };
}
