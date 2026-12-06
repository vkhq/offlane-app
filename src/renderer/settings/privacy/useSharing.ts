// SPDX-License-Identifier: GPL-3.0-or-later
import { useSyncExternalStore } from 'react';

import { createSharing } from './sharing';

/** How sharing anonymous usage data stands, one copy for the whole page:
 *  Settings › Privacy and the question read and change the same one. */
export const sharing = createSharing(window.usage);

export const useSharing = () =>
  useSyncExternalStore(sharing.subscribe, sharing.get);
