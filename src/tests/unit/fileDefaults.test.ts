// SPDX-License-Identifier: GPL-3.0-or-later
// A format option moving off the format its files are already in, as
// Convert Spreadsheet's Format does for a workbook.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  SAME_FORMAT,
  SHEET_FORMAT_NAMES,
} from 'offlane-core/shared/sheets/formats';
import { options } from 'offlane-core/tools/documents/convert-spreadsheet/options';
import { awayFromOwn } from '../../shared/fileDefaults';
import { formatFor } from '../../tools/documents/convert-spreadsheet/fit';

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

  test('Convert Spreadsheet moves off the format its files are in', () => {
    // Its Format starts on Excel, which a workbook already is.
    assert.equal(options.format.value, 'Excel');
    for (const format of SHEET_FORMAT_NAMES) {
      assert.ok(Object.hasOwn(SAME_FORMAT, format), format);
    }
    assert.equal(formatFor(['Fruit.xlsx'], 'Excel'), 'CSV');
    assert.equal(formatFor(['two.xlsx', 'three.xlsx'], 'Excel'), 'CSV');
    assert.equal(formatFor(['list.csv'], 'CSV'), 'Excel');
    assert.equal(formatFor(['old.xls'], 'Excel 97–2004'), 'CSV');
    // A choice that changes the files, or files of mixed kinds, stays.
    assert.equal(formatFor(['Fruit.xlsx'], 'JSON'), null);
    assert.equal(formatFor(['a.xlsx', 'b.csv'], 'Excel'), null);
    assert.equal(formatFor([], 'Excel'), null);
  });
});
