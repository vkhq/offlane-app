// SPDX-License-Identifier: GPL-3.0-or-later
// One file has one size wherever Offlane says it: the tools' pages, the
// toolkits' screens, the launcher and its list of captures all count 1000
// bytes to a kilobyte, as Finder does.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sizeText } from 'offlane-core/shared/launcher/held';
import { keptSize } from '../../shared/capture/keptList';
import { sizeWords } from '../../shared/stillNeeded';
import { formatBytes } from '../../renderer/downloads';

describe('sizes of files', () => {
  test('a tool’s page says a size as the launcher does', () => {
    // The file that was "255.7 KB" on a tool's page and "259 KB" in the
    // launcher.
    const bytes = 261_837;
    assert.equal(formatBytes(bytes), '262 KB');
    assert.equal(formatBytes(bytes), sizeText(bytes));
    assert.equal(formatBytes(4_200_000), '4.2 MB');
    assert.equal(formatBytes(1), '1 byte');
  });

  test('every place says the same size for one file', () => {
    const capture = {
      id: '11111111-1111-4111-8111-111111111111',
      kind: 'picture' as const,
      width: 1536,
      height: 1067,
      scale: 2,
      at: 0,
    };
    for (const bytes of [0, 999, 1000, 259_000, 2_400_000, 1_500_000_000]) {
      const said = formatBytes(bytes);
      assert.equal(sizeWords(bytes), said);
      assert.equal(keptSize(capture, bytes), `1536 × 1067, ${said}`);
    }
  });
});
