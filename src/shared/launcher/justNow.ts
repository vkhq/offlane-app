// The Just Now row of the empty launcher: the file that came into Downloads
// or the screenshots folder a moment ago, which main hands the page as it
// shows. The page keeps it until the panel hides, so it is the page that
// lets it go: when the person dismisses it from ⌘K, and once its file has
// been moved to the Trash, which leaves nothing for the row to open. No
// Electron, Node or React imports, so the launcher page and the unit tests
// load it.
import type {
  ActionDescriptor,
  ActionId,
  RunResult,
} from 'offlane-core/shared/launcher/types';

/** The ⌘K action that puts the row away, as a finished run's Dismiss. */
export const DISMISS_JUST_NOW: ActionDescriptor = {
  id: 'dismiss',
  title: 'Dismiss',
  group: 'main',
};

/**
 * The ⌘K actions of the Just Now row: its file's, as main gives them, with
 * Dismiss last among the row's own, before those on its file and those
 * that can't be undone, as a finished run's row has it. Given once only.
 */
export function justNowActions(
  actions: readonly ActionDescriptor[],
): ActionDescriptor[] {
  if (actions.some(({ id }) => id === DISMISS_JUST_NOW.id)) return [...actions];
  const after = actions.findIndex(({ group }) => group !== 'main');
  const at = after === -1 ? actions.length : after;
  return [...actions.slice(0, at), DISMISS_JUST_NOW, ...actions.slice(at)];
}

/**
 * Whether the Just Now row goes after `action` was done to it with this
 * result: its file moved to the Trash, and not only asked about. Dismiss
 * is the page's own, and never reaches main.
 */
export const goneAfter = (action: ActionId, result: RunResult): boolean =>
  action === 'trash' && result.kind === 'done' && !result.confirm;
