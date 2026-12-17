// The frames of each scroll of the launcher's list, for the frame trace
// (see shared/launcher/frameTrace.ts). It is told of every scroll in the
// page and counts only those of the list there is now: the list is mounted
// and unmounted as views come and go, so it is asked for each time rather
// than kept. The clock, the frames and the way to main are passed in, so
// the unit tests run it with fakes.
import {
  droppedFrames,
  type ScrollReport,
} from '../../shared/launcher/frameTrace';

/** How long the list stays still before a scroll is taken as over. */
export const SCROLL_END_MS = 150;

/** A still frame after the last move counts as part of the scroll only
 *  within this much of it. */
const LAST_MOVE_MS = 50;

export interface ScrollFramesDeps {
  /** The list as it is now; null while there is none. */
  list: () => EventTarget | null;
  /** Wall-clock time in epoch ms. */
  now: () => number;
  /** Asks for `tick` at the next frame, with that frame's time in epoch
   *  ms; gives a handle to cancel it. */
  frame: (tick: (time: number) => void) => number;
  cancel: (handle: number) => void;
  send: (report: ScrollReport) => void;
}

export interface ScrollFrames {
  /** Something in the page scrolled: counted if it is the list. */
  scrolled(target: EventTarget | null): void;
  /** Stops counting, and drops a scroll under way. */
  stop(): void;
}

export function scrollFrames(deps: ScrollFramesDeps): ScrollFrames {
  const { list, now, frame, cancel, send } = deps;
  /** The frames of the scroll under way, in epoch ms; null when still. */
  let frames: number[] | null = null;
  /** The list that scroll is of. */
  let scrolling: EventTarget | null = null;
  let lastScroll = 0;
  let handle = 0;

  const end = () => {
    const moving = (frames ?? []).filter(
      (time) => time <= lastScroll + LAST_MOVE_MS,
    );
    frames = null;
    scrolling = null;
    if (moving.length === 0) return;
    const first = moving[0];
    const { dropped, interval } = droppedFrames(moving);
    send({
      kind: 'scroll',
      at: first,
      ms: moving[moving.length - 1] - first,
      frames: moving.length,
      dropped,
      interval,
    });
  };

  // Each frame is counted at the frame's own time, not when its callback
  // happens to run: a callback runs a few ms late or early as the page is
  // busy, and those few ms would read as frames missed.
  const tick = (time: number) => {
    if (!frames) return;
    // The list went (its view closed) mid-scroll: nothing is said of it.
    if (list() !== scrolling) {
      frames = null;
      scrolling = null;
      return;
    }
    if (now() - lastScroll > SCROLL_END_MS) {
      end();
      return;
    }
    frames.push(time);
    handle = frame(tick);
  };

  return {
    scrolled(target) {
      const current = list();
      if (current === null || target !== current) return;
      lastScroll = now();
      if (frames && scrolling === current) return;
      if (frames) cancel(handle);
      frames = [];
      scrolling = current;
      handle = frame(tick);
    },
    stop() {
      if (frames) cancel(handle);
      frames = null;
      scrolling = null;
    },
  };
}
