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
 * the pill down when it is taller than the window; again as its cards
 * finish laying out (a picture, a failed card's button), until the person
 * moves the canvas. Drawn on the page's canvas, so it moves the canvas's
 * camera (see Canvas.reveal), and nothing else that scrolls. Each run is
 * shown once: `run` counts the runs started on the page, and one counted
 * before it was drawn (the tab opened again) isn't shown.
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
    let follow: ReturnType<typeof followResult> | null = null;
    let stopped = false;
    const observer = new ResizeObserver(() => follow?.resized());
    // The person moving the canvas, or using the keys, has it from here.
    const stop = () => {
      stopped = true;
      follow?.stop();
      observer.disconnect();
    };
    page.addEventListener('wheel', stop, { passive: true });
    page.addEventListener('pointerdown', stop);
    page.addEventListener('keydown', stop);
    // Once the group is drawn in its ended state, and the form above it has
    // come back; then as it, and what holds it, change size.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const target = resultGroupOf(page);
        const group = page.querySelector(RESULT_GROUP);
        if (stopped || !target || !group) return;
        follow = followResult(
          () => canvas.reveal(target, 'nearest'),
          () => performance.now(),
        );
        observer.observe(group);
        const column = boxedParent(group);
        if (column) observer.observe(column);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
      page.removeEventListener('wheel', stop);
      page.removeEventListener('pointerdown', stop);
      page.removeEventListener('keydown', stop);
    };
  }, [run, settled, canvas]);
  return <span ref={marker} hidden />;
}
