// SPDX-License-Identifier: GPL-3.0-or-later
// The person's Offlane account, as the main window's page and the app's
// main speak of it. The core keeps the account and tells how it stands on
// its topic; main passes that to the main window.
//
// No Electron, Node or React here: the preload and the pages load it.
import { ACCOUNT_TOPIC } from 'offlane-core/shared/account/api';

export const ACCOUNT_IPC = {
  /** main → page: how the account stands, whenever it changes. */
  changed: ACCOUNT_TOPIC,
} as const;
