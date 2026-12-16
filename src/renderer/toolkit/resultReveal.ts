// What is brought into view once a run on a tool's page has ended: its
// whole group of results, from the pill that says how it went to the last
// card, once it has stopped changing size, and again if a card grows later
// (a picture, a failed card's button), until the person moves the canvas
// themselves. Plain
// logic, so the unit tests load it; RevealResult draws it.
import type { ScreenBox } from './canvasReveal';

/** A page's group of results (see Results.tsx), the newest first. */
export const RESULT_GROUP = '[data-result-group]';
/** The pill over a group, saying how its runs went (see FlowLink). */
export const RESULT_PILL = '[data-flow-pill]';
/** How long after a run ends its results are watched as they lay out:
 *  long enough for what arrives after the run's final state (a failed
 *  card's help and button, once the PDF it ran on has been read, a
 *  picture, a font) to be shown too. */
export const RESULT_SETTLE_MS = 10_000;
/** How many frames the results must keep their size before they are
 *  revealed: the first can still be laid out by what a size change set
 *  off, so it takes two. */
export const RESULT_STILL_FRAMES = 2;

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
 * they are `resized`, it waits until `stillFrames` frames have passed with
 * no other change, then reveals once. So a card that grows after the run's
 * final state (its help and button arriving) is shown whole, rather than
 * as it was part way. A change after that, while they are still watched
 * (`settleMs` from the start), is revealed the same way once it, too, has
 * settled. Stopped, as the person moving the canvas stops it, nothing more
 * is revealed: they are never pulled back from where they went.
 */
export function followResult({
  reveal,
  now,
  frame,
  cancelFrame,
  settleMs = RESULT_SETTLE_MS,
  stillFrames = RESULT_STILL_FRAMES,
}: {
  reveal: () => void;
  now: () => number;
  /** Asks for `run` before the next frame is drawn, as
   *  requestAnimationFrame does; gives what cancelFrame takes. */
  frame: (run: () => void) => number;
  cancelFrame: (id: number) => void;
  settleMs?: number;
  stillFrames?: number;
}) {
  const ends = now() + settleMs;
  let stopped = false;
  let waiting: number | null = null;
  const wait = (left: number) => {
    waiting = frame(() => {
      waiting = null;
      if (stopped) return;
      if (left > 1) wait(left - 1);
      else reveal();
    });
  };
  const stop = () => {
    stopped = true;
    if (waiting !== null) cancelFrame(waiting);
    waiting = null;
  };
  return {
    /** They changed size (or were first drawn): wait for them to settle. */
    resized() {
      if (stopped) return;
      // Too late to wait for: a reveal already waiting for an earlier
      // change still goes ahead, as that change came in time.
      if (now() > ends) return;
      if (waiting !== null) cancelFrame(waiting);
      wait(Math.max(1, stillFrames));
    },
    stop,
  };
}
