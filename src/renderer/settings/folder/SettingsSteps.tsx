// SPDX-License-Identifier: GPL-3.0-or-later
import { endFolderChoosing, useFolderChoosing } from './choosing';
import { FolderSteps } from './FolderSteps';

// Settings › Offlane Folder's screens for choosing a folder, kept open by
// the window itself rather than by the page that opened them. That page is
// drawn afresh whenever Settings shows another group, or opens again, and
// the screens it drew went with it, at whatever step they were, with
// nothing said. Held here, they end only when they say they are done.

export {
  endFolderChoosing,
  startFolderChoosing,
  useFolderChoosing,
} from './choosing';

/**
 * The screens, drawn by the window while they are open. Results stay where
 * they are, as for any install set up before. They stay open once the
 * folder is in use, which Settings shows behind them, until the person is
 * done with its password; a password set is then said by Settings' page.
 */
export function SettingsFolderSteps() {
  const { open } = useFolderChoosing();
  return open ? (
    <FolderSteps
      keepsResults
      onDone={(_state, said) => endFolderChoosing(said)}
    />
  ) : null;
}
