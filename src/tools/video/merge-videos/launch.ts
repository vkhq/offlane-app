// SPDX-License-Identifier: GPL-3.0-or-later
import { defineLaunch } from 'offlane-core/tools/launch';

// Opens with the videos in name order, where that order can be changed.
export default defineLaunch({ kind: 'combine', action: 'Merge' });
