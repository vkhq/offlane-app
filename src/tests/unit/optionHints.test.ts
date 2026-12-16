// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  SHEET_FORMAT_NAMES,
  TEXT_SHEET_FORMATS,
} from 'offlane-core/shared/sheets/formats';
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

  test('Convert Spreadsheet’s page goes by the core’s formats', () => {
    // Its Format menu says which formats make a file for each sheet from
    // the core's own list, so the two can't differ; the list must still
    // name formats the option has.
    assert.ok(TEXT_SHEET_FORMATS.length > 0);
    for (const format of TEXT_SHEET_FORMATS) {
      assert.ok(SHEET_FORMAT_NAMES.includes(format), format);
    }
    const page = readFileSync(
      path.join(
        import.meta.dirname,
        '../../tools/documents/convert-spreadsheet/page.tsx',
      ),
      'utf8',
    );
    assert.match(page, /TEXT_SHEET_FORMATS\.includes\(format\)/);
  });
});
