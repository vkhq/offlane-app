// SPDX-License-Identifier: GPL-3.0-or-later
// Sharing anonymous usage data, as the main window's page and the app's main
// speak of it. The core keeps the person's answer and does the sending; the
// page asks how it stands, changes it, and reports what only the window
// sees (a screen shown, a tool opened), as names from the core's fixed list.
//
// No Electron, Node or React here: the preload and the pages load it.
import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import {
  USAGE_TOPIC,
  type UsageSent,
  type UsageState,
} from 'offlane-core/shared/usage/api';

export const USAGE_IPC = {
  state: 'usage:state',
  set: 'usage:set',
  asked: 'usage:asked',
  track: 'usage:track',
  recent: 'usage:recent',
  /** main → page: how sharing stands, whenever it changes. */
  changed: USAGE_TOPIC,
} as const;

/**
 * A page main asks the window to open, with how it came to be asked for
 * where a tool opened that way is counted: picked in the launcher, or opened
 * by an `offlane://` link. Only which of the two, never the row or the link.
 * A page opened any other way (a job shown from the menu bar) says nothing.
 */
export type PageRequest = OpenRequest & { via?: 'launcher' | 'link' };

/** `window.usage`: the main window's page only. */
export interface UsageApi {
  /** How sharing stands now. */
  state(): Promise<UsageState>;
  /** Turns sharing on or off. Off deletes what was kept for sending. */
  set(on: boolean): Promise<UsageState>;
  /** Notes that the question was answered without turning sharing on. */
  asked(): Promise<UsageState>;
  /** Reports something the window saw. Never fails and answers nothing:
   *  what isn't on the core's list, or comes while sharing is off, is
   *  dropped without a word. */
  track(name: string, params?: Record<string, string | number | boolean>): void;
  /** The last events sent, oldest first, for the person to look at. */
  recent(): Promise<UsageSent[]>;
  /** Told how sharing stands whenever it changes. Returns an unsubscribe. */
  onState(listener: (state: UsageState) => void): () => void;
}
