// SPDX-License-Identifier: GPL-3.0-or-later
// The line under Home's heading: counted from the tools listed, and naming
// every group they are in.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog, groups } from 'offlane-core/shared';
import { homeLine } from '../../renderer/components/homeLine';

describe('Home’s line under its heading', () => {
  test('counts the tools listed and names each group, in order', () => {
    assert.equal(
      homeLine([
        { name: 'Video', tools: [1, 2] },
        { name: 'PDF', tools: [3] },
        { name: 'Documents', tools: [4, 5, 6] },
      ]),
      '6 tools for video, PDFs and documents, all in one place.',
    );
  });

  test('leaves out a group with nothing listed, and says one tool', () => {
    assert.equal(
      homeLine([
        { name: 'Audio', tools: [] },
        { name: 'Text', tools: [1] },
      ]),
      '1 tool for text, all in one place.',
    );
    assert.equal(homeLine([]), '0 tools, all in one place.');
  });

  test('names documents among the catalogue’s groups, with every tool', () => {
    const line = homeLine(
      groups.map((group) => ({
        name: group.name,
        tools: catalog.filter((entry) => entry.group === group.id),
      })),
    );
    assert.ok(line.startsWith(`${catalog.length} tools for `), line);
    assert.match(line, /\bPDFs\b/);
    assert.match(line, /\bdocuments\b/);
  });
});
