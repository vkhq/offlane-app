// What ⌘Z with nothing typed would undo now, as the core tells the panel
// each time that changes: something just hidden or disabled, what Quick Add
// just added, or the run that just ended, and until when. The page keeps
// the latest, so the launcher can say that ⌘Z undoes it exactly while it
// does. Pure: no Electron, Node or React imports.
import type { LauncherTopic } from 'offlane-core/shared/core/launcherApi';
import type { UndoNext } from 'offlane-core/shared/launcher/undo';

/** The core's own topic, sent on to the page as it comes. */
export const UNDO_NEXT_IPC = {
  changed: 'launcher:undo-next' satisfies LauncherTopic,
} as const;

/** ⌘Z would undo nothing: as the page starts, until the core says. */
export const NOTHING_TO_UNDO: UndoNext = Object.freeze({
  what: null,
  until: null,
});

/** The longest run id taken: far more than any the core makes. */
const MAX_RUN_ID = 200;

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * What the core said, as the page keeps it: only the parts a later note
 * reads, and nothing to undo for anything that isn't one of its answers,
 * so a note never says ⌘Z undoes what it doesn't.
 */
export function undoNextOf(data: unknown): UndoNext {
  if (typeof data !== 'object' || data === null) return NOTHING_TO_UNDO;
  const { what, until, runId } = data as Record<string, unknown>;
  if (!isTime(until)) return NOTHING_TO_UNDO;
  if (what === 'hide' || what === 'quickAdd') return { what, until };
  if (
    what === 'run' &&
    typeof runId === 'string' &&
    runId.length > 0 &&
    runId.length <= MAX_RUN_ID
  ) {
    return { what, runId, until };
  }
  return NOTHING_TO_UNDO;
}
