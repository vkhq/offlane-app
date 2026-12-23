import { useEffect, useState } from 'react';

import {
  type HeldSavesAnswer,
  type HeldSavesAsk,
  shownLine,
} from '../../shared/launcher/heldSavesTo';
import { savesToLine } from '../../shared/savesTo';

/** One question, as a key: the same row, or the same file for the same
 *  tool, run the same way gives the same. */
const keyOf = (ask: HeldSavesAsk | null) =>
  ask
    ? JSON.stringify([ask.row, ask.tool, ask.file, ask.elsewhere === true])
    : null;

/**
 * The line that says where a held row's run will save its results, or the
 * run of a tool picked first for a file listed under it, as the core
 * answers for it (see shared/launcher/heldSavesTo.ts):
 * null while it isn't known, for no row, or when it can't be told. A line
 * is only ever shown for the question it answers, so a row moved to never
 * shows the last row's place. Asked again as the row or the way it would
 * run changes (a row's id is new with each hold), when the launcher shows,
 * and when its settings change, Save Results among them: then the line
 * stays until the new answer replaces it. Forgotten as the panel hides.
 */
export function useHeldSavesTo(ask: HeldSavesAsk | null): string | null {
  const [answered, setAnswered] = useState<HeldSavesAnswer | null>(null);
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
  const key = keyOf(ask);
  useEffect(() => {
    if (!ask || key === null) return;
    let current = true;
    window.launcher
      .savesTo(ask)
      .then((targets) => {
        if (current) setAnswered({ ask, line: savesToLine(targets) });
      })
      .catch(() => {
        // Not known, so nothing is said: never a place that may be wrong.
        if (current) setAnswered({ ask, line: null });
      });
    return () => {
      current = false;
    };
    // Only when the question, by its key, changes or is asked again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, asked]);
  return shownLine(answered, ask);
}
