// SPDX-License-Identifier: GPL-3.0-or-later
// Measures the box of every picture the launcher draws itself, into
// src/renderer/launcher/artBoxes.json, which fits each to its tile. Run it
// after drawing or changing a picture in rowArt.ts or captureArt.ts:
//
//   npm run art-boxes
//
// A unit test checks every picture has a box and that each is up to date.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { measureArt } from '../src/renderer/launcher/measureArt';
import { artTables } from '../src/renderer/launcher/rowArt';

const out = join(
  import.meta.dirname,
  '../src/renderer/launcher/artBoxes.json',
);

const lines: string[] = [];
for (const [table, rows] of Object.entries(artTables)) {
  for (const [key, art] of Object.entries(rows)) {
    const box = measureArt(art.marks);
    if (!box) throw new Error(`${table}/${key} has no white to measure`);
    lines.push(`  ${JSON.stringify(`${table}/${key}`)}: [${box.join(', ')}]`);
  }
}
writeFileSync(out, `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} boxes measured into ${out}`);
