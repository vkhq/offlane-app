// SPDX-License-Identifier: GPL-3.0-or-later
import { useSyncExternalStore } from 'react';

import { FolderSteps } from './FolderSteps';

// Settings › Offlane Folder's screens for choosing a folder, kept open by
// the window itself rather than by the page that opened them. That page is
// drawn afresh whenever Settings shows another group, or opens again, and
// the screens it drew went with it, at whatever step they were, with
// nothing said. Held here, they end only when they say they are done.

/** Whether the screens are open, and how many times they have ended, so
 *  the page can show what changed once they do. */
type State = { open: boolean; ended: number };

let state: State = { open: false, ended: 0 };
const listeners = new Set<() => void>();

const set = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

/** Opens the screens; opened already, they stay at the step they are at. */
export const startFolderChoosing = () => {
  if (!state.open) set({ ...state, open: true });
};

/** Closes the screens: they are done, or put off. */
export const endFolderChoosing = () =>
  set({ open: false, ended: state.ended + 1 });

export const useFolderChoosing = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    // The same for a page rendered to markup, as tests do.
    () => state,
  );

/**
 * The screens, drawn by the window while they are open. Results stay where
 * they are, as for any install set up before. They stay open once the
 * folder is in use, which Settings shows behind them, until the person is
 * done with its password.
 */
export function SettingsFolderSteps() {
  const { open } = useFolderChoosing();
  return open ? <FolderSteps keepsResults onDone={endFolderChoosing} /> : null;
}
