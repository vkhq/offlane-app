// SPDX-License-Identifier: GPL-3.0-or-later
// A format option moving off the format its files are already in, as
// Convert Spreadsheet's Format does for a workbook.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  SAME_FORMAT,
  SHEET_FORMAT_NAMES,
} from 'offlane-core/shared/sheets/formats';
import { options } from 'offlane-core/tools/documents/convert-spreadsheet/options';
import { awayFromOwn } from '../../renderer/toolkit/fileDefaults';

const order = ['CSV', 'Excel', 'JSON'];

describe('a format the files are already in', () => {
  test('moves to the first in order that none of them is', () => {
    assert.equal(
      awayFromOwn(['Fruit.xlsx'], 'Excel', SAME_FORMAT, order),
      'CSV',
    );
    assert.equal(
      awayFromOwn(['a.XLSX', 'b.xlsx'], 'Excel', SAME_FORMAT, order),
      'CSV',
    );
    assert.equal(awayFromOwn(['list.csv'], 'CSV', SAME_FORMAT, order), 'Excel');
  });

  test('stays where it would change a file, or there are none', () => {
    // Excel still makes the CSV a workbook.
    assert.equal(
      awayFromOwn(['a.xlsx', 'b.csv'], 'Excel', SAME_FORMAT, order),
      null,
    );
    assert.equal(awayFromOwn(['a.xlsx'], 'CSV', SAME_FORMAT, order), null);
    assert.equal(awayFromOwn([], 'Excel', SAME_FORMAT, order), null);
    assert.equal(awayFromOwn(['notes'], 'Excel', SAME_FORMAT, order), null);
  });

  test('stays when every format in order is one of theirs', () => {
    assert.equal(
      awayFromOwn(['a.xlsx', 'b.csv'], 'CSV', SAME_FORMAT, ['CSV', 'Excel']),
      null,
    );
  });

  test('Convert Spreadsheet starts on Excel, which a workbook already is', () => {
    // What the page moves off: if the default changes, so may this.
    assert.equal(options.format.value, 'Excel');
    for (const format of SHEET_FORMAT_NAMES) {
      assert.ok(Object.hasOwn(SAME_FORMAT, format), format);
    }
    const page = readFileSync(
      path.join(
        import.meta.dirname,
        '../../tools/documents/convert-spreadsheet/page.tsx',
      ),
      'utf8',
    );
    assert.match(page, /awayFromOwn\(names, values\.format, SAME_FORMAT/);
  });
});
