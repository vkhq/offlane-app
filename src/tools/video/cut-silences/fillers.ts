import { manageEngines, openEngineSheet, useAreaOffers } from '../../ui';
import type { Reason } from 'offlane-core/shared/helper/reasons';
import { fillersHeldBy } from '../../../shared/silencesPage';

/**
 * Why "um" and "uh" can't be cut yet, shown in place of the button as the
 * Mac's reasons are: no Whisper is downloaded, in the core's words. Its
 * Download opens the sheet of the Whisper the core would use first, which
 * says how big it is before anything is downloaded; with none offered,
 * Settings › Engines. A hook: called on every render of the page.
 */
export function useFillersReason(
  fillers: boolean,
): { reason: Reason; onDownload: () => void } | null {
  const held = fillersHeldBy(fillers, useAreaOffers('speech'));
  if (!held) return null;
  const { download } = held;
  return {
    reason: held.reason,
    onDownload: () =>
      download
        ? openEngineSheet({ area: download.area, id: download.id })
        : manageEngines(),
  };
}
