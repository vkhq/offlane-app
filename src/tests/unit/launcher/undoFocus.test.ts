// SPDX-License-Identifier: GPL-3.0-or-later
// Once ⌘Z has undone something from the launcher, the search field has the
// keys again, with its caret, unless the person took them elsewhere.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { fieldTakesKeysBack } from '../../../renderer/launcher/undoFocus';

const body = { isConnected: true };
const field = { isConnected: true };
const cardButton = { isConnected: true };

describe('the keys after ⌘Z', () => {
  test('go back to the field where they were lost meanwhile', () => {
    for (const now of [null, body, { isConnected: false }]) {
      assert.equal(
        fieldTakesKeysBack({ sameShow: true, from: field, now, body }),
        true,
      );
    }
  });

  test('stay with the field where it still has them', () => {
    assert.equal(
      fieldTakesKeysBack({ sameShow: true, from: field, now: field, body }),
      true,
    );
  });

  test('stay where the person took them meanwhile', () => {
    assert.equal(
      fieldTakesKeysBack({
        sameShow: true,
        from: field,
        now: cardButton,
        body,
      }),
      false,
    );
  });

  test('are left alone once the panel has hidden since', () => {
    for (const now of [null, body, field]) {
      assert.equal(
        fieldTakesKeysBack({ sameShow: false, from: field, now, body }),
        false,
      );
    }
  });
});
