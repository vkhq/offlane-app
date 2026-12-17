import { useEffect, useState } from 'react';

import type { HeldSavesAsk } from '../../shared/launcher/heldSavesTo';
import { savesToLine } from '../../shared/savesTo';

/** One question, as a key: the same row, the same way and the same asking
 *  give the same. */
const keyOf = (ask: HeldSavesAsk | null, asked: number) =>
  ask ? `${ask.row}\n${ask.elsewhere ? 'elsewhere' : ''}\n${asked}` : null;

/**
 * The footer's line that says where a held row's run will save its
 * results, as the core answers for it (see shared/launcher/heldSavesTo.ts):
 * null while it isn't known, for no row, or when it can't be told. A line
 * is only ever shown for the question it answers, so a row moved to never
 * shows the last row's place, nor a row the place it had before Save
 * Results changed. Asked again as the row or the way it would
 * run changes (a row's id is new with each hold), when the launcher shows,
 * and when its settings change, Save Results among them; forgotten as it
 * hides.
 */
export function useHeldSavesTo(ask: HeldSavesAsk | null): string | null {
  const [answered, setAnswered] = useState<{
    key: string;
    line: string | null;
  } | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const again = () => setAsked((count) => count + 1);
    const stopShown = window.launcher.onShown(again);
    const stopChanged = window.launcher.onPreparingChanged(again);
    // Nothing is kept of what was said while the panel is hidden.
    const stopHiding = window.launcher.onWillHide(() => setAnswered(null));
    return () => {
      stopShown();
      stopChanged();
      stopHiding();
    };
  }, []);
  const key = keyOf(ask, asked);
  useEffect(() => {
    if (!ask || key === null) return;
    let current = true;
    window.launcher
      .savesTo(ask.row, ask.elsewhere === true)
      .then((targets) => {
        if (current) setAnswered({ key, line: savesToLine(targets) });
      })
      .catch(() => {
        // Not known, so nothing is said: never a place that may be wrong.
        if (current) setAnswered({ key, line: null });
      });
    return () => {
      current = false;
    };
    // Only when the question, by its key, changes or is asked again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return answered !== null && answered.key === key ? answered.line : null;
}
