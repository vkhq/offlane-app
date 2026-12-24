// What the launcher does once a file under Recent Outputs was asked to go to
// the Trash. The core moves only a file that is still as Offlane saved it,
// and says why it left one, or that it is gone; either way, what is listed may
// no longer be what is there. No Electron, Node or React imports, so the
// launcher page and the unit tests load it.
import type {
  ActionId,
  LauncherItem,
  RunResult,
} from 'offlane-core/shared/launcher/types';

import type { FooterNote } from './footerNote';

/** Whether `action` moves a file Offlane saved to the Trash. */
export const trashesResult = (
  item: Pick<LauncherItem, 'source'>,
  action: ActionId,
): boolean => item.source === 'output' && action === 'trash';

/** Whether the results are listed again after `result`: once the move was
 *  tried, whatever came of it, but not while it is only asked about. The
 *  core tells no use from it, so nothing else would list them again. */
export const listsResultsAgain = (
  item: Pick<LauncherItem, 'source'>,
  action: ActionId,
  result: RunResult,
): boolean =>
  trashesResult(item, action) && !(result.kind === 'done' && result.confirm);

/** Why a saved file couldn't go to the Trash, as a note: a sentence whose
 *  end matters as much as its start, so it is drawn whole. */
export const trashRefused = (reason: string): FooterNote => ({
  text: reason,
  slow: true,
  whole: true,
});
