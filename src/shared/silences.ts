// SPDX-License-Identifier: GPL-3.0-or-later
// Cut Silences' page, as the main window's page and the app's main speak
// of it: the one thing the page asks, what would be cut of the file it
// shows, which the core works out as its run would cut it. The page names
// the file as editors do, never by its path.
//
// No Electron, Node or React here: both sides load it.
import type { MediaRef } from 'offlane-core/shared/types';
import type { PausesView } from 'offlane-core/dist/types/src/methods/silences.js';

export type { PausesView };

export const SILENCES_IPC = {
  pauses: 'silences:pauses',
} as const;

/** The API the preload exposes as `window.silences`. */
export type SilencesApi = {
  /** What would be cut of the file `ref` names, with pauses of at least
   *  `shortest` seconds each shortened to `leave` seconds. */
  pauses(ref: MediaRef, shortest: number, leave: number): Promise<PausesView>;
};
