// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { notedWords, turned } from '../../../shared/capture/noted';

describe('what was noted of a recording', () => {
  test('is counted in words, and says where shortcuts weren’t', () => {
    const zooms: never[] = [];
    assert.equal(
      notedWords({ keys: 'on', clicks: 1, shortcuts: 2, zooms }),
      '1 click, 2 shortcuts',
    );
    for (const keys of ['off', 'refused'] as const) {
      assert.equal(
        notedWords({ keys, clicks: 3, shortcuts: 0, zooms }),
        '3 clicks, shortcuts not noted',
      );
    }
  });

  test('a zoom is turned off once, in order, and on again', () => {
    assert.deepEqual(turned([3], 1, false), [1, 3]);
    assert.deepEqual(turned([1, 3], 3, false), [1, 3]);
    assert.deepEqual(turned([1, 3], 1, true), [3]);
    assert.deepEqual(turned([], 2, true), []);
  });
});
