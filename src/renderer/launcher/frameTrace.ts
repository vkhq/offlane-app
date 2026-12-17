// The launcher page's half of the frame trace (see shared/launcher/
// frameTrace.ts): when a key changes what the panel shows, the time from
// the key to the first frame after the change; and for each scroll of the
// list, every frame drawn while it moves. Main checks what is sent and
// writes the lines. With the trace off nothing here listens, reads the
// clock or sends anything.
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import { type FrameScreen } from '../../shared/launcher/frameTrace';
import { scrollFrames } from './scrollFrames';
import { eventAt, pageNow } from './trace';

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
    if (!on) return;
    // Every scroll in the page is heard, in the capture phase, and only the
    // list there is when it comes counts: the list is mounted again as
    // views come and go, so a listener on the first one would go deaf.
    const frames = scrollFrames({
      list: () => list.current,
      now: pageNow,
      // The frame's own time, on the same clock as pageNow.
      frame: (tick) =>
        requestAnimationFrame((stamp) => tick(performance.timeOrigin + stamp)),
      cancel: (handle) => cancelAnimationFrame(handle),
      send: (report) => window.launcher.frameTrace(report),
    });
    const onScroll = (event: Event) => frames.scrolled(event.target);
    document.addEventListener('scroll', onScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      frames.stop();
    };
  }, [on, list]);
}
