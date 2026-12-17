// SPDX-License-Identifier: GPL-3.0-or-later
// No two files in the app's code may have names that differ only in case.
// macOS's disks ignore case, so there the two are one file: an import of
// either finds whichever the disk has, and the type check fails on a Mac
// while it passes here.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = path.join(import.meta.dirname, '../..');

test('no two files in the code differ only in case', () => {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' });
  for (const file of files) {
    const folded = file.toLowerCase();
    const other = seen.get(folded);
    if (other !== undefined) clashes.push(`${other} and ${file}`);
    else seen.set(folded, file);
  }
  assert.ok(files.length > 500, `${files.length} found`);
  assert.deepEqual(clashes, []);
});
