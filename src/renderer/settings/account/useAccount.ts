// SPDX-License-Identifier: GPL-3.0-or-later
import { useSyncExternalStore } from 'react';

import { createAccount } from './store';

/** How the person's Offlane account stands, one copy for the whole page:
 *  the Settings list and Settings › Account read the same one. */
export const account = createAccount(window.account);

export const useAccount = () =>
  useSyncExternalStore(account.subscribe, account.get);
