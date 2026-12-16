import { useEffect, useRef } from 'react';

import { useCanvas } from './Canvas';
import { RESULT_GROUP, followResult, resultGroupOf } from './resultReveal';
import { revealResultNow } from './runKeys';

/** The nearest element above `element` that has a box of its own: one
 *  drawn as its children alone has no size to watch. */
function boxedParent(element: Element) {
  let up = element.parentElement;
  while (up && getComputedStyle(up).display === 'contents') {
    up = up.parentElement;
  }
  return up;
}

/**
 * Brings a run's results into view once the run has ended, whether it went
 * well or not, as they may sit below the window: a failed run's under the
 * form left open. The whole group, from its pill to its last card, or from
 * the pill down when it is taller than the window. Its size is watched
 * from the run's end, and it is revealed once, gliding, only when it has
 * kept that size for a moment (see RESULT_STILL_MS): a failed card's
 * message, help and button can arrive after the run's final state, and a
 * reveal before them leaves them below the window. Again if it grows
 * later, until the person moves the canvas or another run starts. Drawn
 * on the page's canvas, so it moves the canvas's camera (see
 * Canvas.reveal), and nothing else that scrolls. Each run is shown once:
 * `run` counts the runs started on the page, and one counted before it
 * was drawn (the tab opened again) isn't shown.
 */
export function RevealResult({
  run,
  settled,
}: {
  run: number;
  /** The newest run's jobs have all ended. */
  settled: boolean;
}) {
  const canvas = useCanvas();
  const marker = useRef<HTMLSpanElement>(null);
  const shown = useRef(run);
  useEffect(() => {
    if (!revealResultNow({ pending: run > shown.current, settled })) return;
    shown.current = run;
    const page = marker.current?.closest('main') ?? null;
    if (!page || !canvas) return;
    const target = resultGroupOf(page);
    if (!target) return;
    const follow = followResult({
      reveal: () => canvas.reveal(target, 'nearest'),
      later: (go, ms) => window.setTimeout(go, ms),
      cancel: (id) => window.clearTimeout(id),
    });
    // The group, and what holds it, as the form above it comes back. The
    // group is looked for again each time, as it can be drawn anew.
    let watched: Element | null = null;
    const watch = () => {
      const group = page.querySelector(RESULT_GROUP);
      if (!group || group === watched) return;
      if (watched) observer.unobserve(watched);
      observer.observe(group);
      watched = group;
    };
    const observer = new ResizeObserver(() => {
      watch();
      follow.resized();
    });
    // The person moving the canvas, or using the keys, has it from here.
    const stop = () => {
      follow.stop();
      observer.disconnect();
    };
    page.addEventListener('wheel', stop, { passive: true });
    page.addEventListener('pointerdown', stop);
    page.addEventListener('keydown', stop);
    watch();
    const group = page.querySelector(RESULT_GROUP);
    const column = group && boxedParent(group);
    if (column) observer.observe(column);
    // Watched from now, even if nothing changes size: then it is revealed
    // as it is, once it has been still for a moment.
    follow.resized();
    return () => {
      stop();
      page.removeEventListener('wheel', stop);
      page.removeEventListener('pointerdown', stop);
      page.removeEventListener('keydown', stop);
    };
  }, [run, settled, canvas]);
  return <span ref={marker} hidden />;
}
