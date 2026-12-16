// SPDX-License-Identifier: GPL-3.0-or-later
// How Convert to PDF is found by the names of the Office files it takes:
// in Home's search, which lists every tool that matches, and among the
// launcher's first rows for what is typed.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { matches, named, rank } from 'offlane-core/shared/launcher/rank';
import { toolItems } from './launcherItems';

const convertToPdf = catalog.find(
  ({ manifest }) => manifest.id === 'convert-to-pdf',
)?.manifest;

/** Words for Office files and the programs that make them. */
const OFFICE_WORDS = ['excel', 'word', 'powerpoint', 'docx', 'xlsx', 'pptx'];

describe('finding Convert to PDF by the Office files it takes', () => {
  test('it is in the catalogue', () => {
    assert.ok(convertToPdf);
  });

  for (const query of OFFICE_WORDS) {
    test(`"${query}" lists it on Home`, () => {
      assert.ok(convertToPdf && matches(query, named(convertToPdf)), query);
    });

    test(`"${query}" puts it among the launcher’s first rows`, () => {
      const found = rank(query, toolItems).map(({ id }) => id);
      assert.ok(found.includes('tool:convert-to-pdf'), `${query}: ${found}`);
    });
  }

  // Its words are the core's, and don't have it yet: Excel files are
  // found by "excel" and "xlsx" until they do.
  test(
    '"spreadsheet" lists it on Home',
    { todo: 'the core’s words for it lack “spreadsheet”' },
    () => {
      assert.ok(convertToPdf && matches('spreadsheet', named(convertToPdf)));
    },
  );
});
