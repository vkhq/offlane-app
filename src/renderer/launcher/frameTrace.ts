// The launcher page's half of the frame trace (see shared/launcher/
// frameTrace.ts): when a key changes what the panel shows, the time from
// the key to the first frame after the change; and for each scroll of the
// list, every frame drawn while it moves. Main checks what is sent and
// writes the lines. With the trace off nothing here listens, reads the
// clock or sends anything.
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import {
  droppedFrames,
  type FrameScreen,
} from '../../shared/launcher/frameTrace';
import { eventAt, pageNow } from './trace';

/** How long the list stays still before a scroll is taken as over. */
const SCROLL_END_MS = 150;

/**
 * Times what `screen` changes to after a key, and the frames of each scroll
 * of `list`, while the trace is on.
 */
export function useFrameTrace(
  screen: FrameScreen,
  list: RefObject<HTMLElement | null>,
): void {
  const on = window.launcher.traceOn;
  /** When the last key went down, until a change of screen takes it. */
  const key = useRef<number | null>(null);
  /** The screen drawn before, so that only a change is timed. */
  const before = useRef(screen);

  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      key.current = eventAt(event.timeStamp);
    };
    // Captured first, so the time is the key's whatever handles it.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on]);

  useLayoutEffect(() => {
    if (!on || before.current === screen) return;
    before.current = screen;
    const at = key.current;
    key.current = null;
    // Changed without a key (the core pushed a view): nothing to time.
    if (at === null) return;
    // The frame after this render is the first that shows the change.
    const frame = requestAnimationFrame(() => {
      window.launcher.frameTrace({
        kind: 'view',
        view: screen,
        at,
        paint: pageNow(),
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [on, screen]);

  useEffect(() => {
    const element = list.current;
    if (!on || !element) return;
    /** The frames of the scroll under way, in epoch ms; null when still. */
    let frames: number[] | null = null;
    let lastScroll = 0;
    let frame = 0;
    const tick = () => {
      if (!frames) return;
      const now = pageNow();
      if (now - lastScroll > SCROLL_END_MS) {
        // Only the frames up to the last move count: the still ones after
        // it were waited through to know it had ended.
        const moving = frames.filter((time) => time <= lastScroll + 50);
        frames = null;
        if (moving.length === 0) return;
        const first = moving[0];
        const { dropped, interval } = droppedFrames(moving);
        window.launcher.frameTrace({
          kind: 'scroll',
          at: first,
          ms: moving[moving.length - 1] - first,
          frames: moving.length,
          dropped,
          interval,
        });
        return;
      }
      frames.push(now);
      frame = requestAnimationFrame(tick);
    };
    const onScroll = () => {
      lastScroll = pageNow();
      if (frames) return;
      frames = [];
      frame = requestAnimationFrame(tick);
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      frames = null;
    };
  }, [on, list]);
}
