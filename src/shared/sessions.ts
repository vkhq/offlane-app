// SPDX-License-Identifier: GPL-3.0-or-later
// History, as the main window's page speaks to it: the core's own API, but
// for what clearing it answers. The core says, when it clears, whatever
// there is to tell the person besides (that History's copy in the Offlane
// folder goes too, say), so clearing answers that, never nothing.
//
// No Electron, Node or React here: both sides load it.
import type { SessionsApi as CoreSessionsApi } from 'offlane-core/shared/types';
import type { Cleared } from 'offlane-core/dist/types/src/folder/history.js';

export type { Cleared };

/** The API the preload exposes as `window.sessions`. */
export type SessionsApi = Omit<CoreSessionsApi, 'clear'> & {
  /** Clears History; says what there is to tell besides, if anything. */
  clear(): Promise<Cleared>;
};
