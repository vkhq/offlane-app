// SPDX-License-Identifier: GPL-3.0-or-later
// ⌘Q in the launcher's panel does nothing; other keys reach it as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { swallowedInPanel } from '../../shared/launcher/quitKey';

test('the panel swallows ⌘Q, and only ⌘Q', () => {
  assert.equal(swallowedInPanel({ key: 'q', meta: true }), true);
  assert.equal(swallowedInPanel({ key: 'Q', meta: true }), true);
  assert.equal(swallowedInPanel({ key: 'q', meta: false }), false);
  assert.equal(swallowedInPanel({ key: 'w', meta: true }), false);
  // Esc still puts the panel away.
  assert.equal(swallowedInPanel({ key: 'Escape', meta: false }), false);
});
