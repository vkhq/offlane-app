// SPDX-License-Identifier: GPL-3.0-or-later
import { defineLaunch } from 'offlane-core/tools/launch';

// The words or picture are the person's to give, and to see on the pages,
// so the launcher opens it rather than running it.
export default defineLaunch({
  kind: 'editor',
  action: 'Add Watermark',
});
