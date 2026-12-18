// SPDX-License-Identifier: GPL-3.0-or-later
import { useSyncExternalStore } from 'react';

// Whether Settings › Offlane Folder's screens for choosing a folder are
// open, kept by the window rather than by the page that opened them (see
// SettingsSteps.tsx). Kept apart from the screens, so whatever shows how the
// folder stands (Settings' page, Home's card) can look again once they end,
// without drawing them.

/** Whether the screens are open, and how many times they have ended, so
 *  a page can show what changed once they do. */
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
