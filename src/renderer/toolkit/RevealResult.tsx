import { useEffect, useRef } from 'react';

import { useCanvas } from './Canvas';
import { revealResult, revealResultNow } from './runKeys';

/**
 * Brings a run's result card into view once the run has ended, whether it
 * went well or not, as it may sit below the window: a failed run's under
 * the form left open. Drawn on the page's canvas, so it moves the canvas's
 * camera (see Canvas.reveal) rather than scrolling the window, which would
 * move the sidebar too. Each run is shown once: `run` counts the runs
 * started on the page, and one counted before it was drawn (the tab opened
 * again) isn't shown.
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
    // Once the card is drawn in its ended state, and the form above it has
    // come back, so it is measured where it will stay.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        revealResult(marker.current?.closest('main') ?? null, canvas),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [run, settled, canvas]);
  return <span ref={marker} hidden />;
}
