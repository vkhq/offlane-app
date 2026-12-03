// SPDX-License-Identifier: GPL-3.0-or-later
import { defineLaunch } from 'offlane-core/tools/launch';

// A recording is made on its page, so the launcher opens it rather than
// running it.
export default defineLaunch({
  kind: 'editor',
  action: 'Save Recording',
});
