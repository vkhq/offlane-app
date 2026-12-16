// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { withOwnHints } from '../../renderer/toolkit/optionHints';

describe('the words beside an option’s choices', () => {
  test('a page’s own, with its editor’s over them choice by choice', () => {
    const own = { format: { CSV: 'A file for each sheet', Excel: 'One file' } };
    assert.equal(withOwnHints(undefined, undefined), undefined);
    assert.equal(withOwnHints(own, undefined), own);
    const edited = { size: { '720p': '→ 608 × 1080' } };
    assert.equal(withOwnHints(undefined, edited), edited);
    assert.deepEqual(
      withOwnHints(own, { format: { CSV: 'Two sheets' }, ...edited }),
      {
        format: { CSV: 'Two sheets', Excel: 'One file' },
        size: { '720p': '→ 608 × 1080' },
      },
    );
    // Neither is changed.
    assert.deepEqual(own.format, {
      CSV: 'A file for each sheet',
      Excel: 'One file',
    });
  });
});
