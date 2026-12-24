// SPDX-License-Identifier: GPL-3.0-or-later
// A picture held to the height of its box is held to the grid's row, which
// is as tall as the picture itself unless it is told to be the box's: a tall
// one was then cut off. There is no layout here to measure, so the screens'
// source is read, and every such box must have a row of its own height.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = path.resolve(import.meta.dirname, '..', '..');

/** Every box laid out as a grid around the middle that cuts what is outside
 *  it, in the files that hold a picture to its box. */
const boxes = ['renderer', 'tools'].flatMap((folder) =>
  readdirSync(path.join(src, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => path.join(folder, name))
    .flatMap((name) => {
      const text = readFileSync(path.join(src, name), 'utf8');
      if (!text.includes('max-h-full max-w-full')) return [];
      return text
        .split('\n')
        .filter((line) =>
          ['grid', 'place-items-center', 'overflow-hidden'].every((word) =>
            new RegExp(`(^|[\\s"\`])${word}(?=[\\s"\`])`).test(line),
          ),
        )
        .map((line) => ({ name, line: line.trim() }));
    }),
);

test('a box that holds a picture to its height has a row of that height', () => {
  const names = boxes.map(({ name }) => path.basename(name));
  assert.ok(names.includes('GifPreview.tsx'), names.join());
  assert.ok(names.includes('FromPicture.tsx'), names.join());
  for (const { name, line } of boxes) {
    assert.match(line, /\bgrid-rows-1\b/, name);
  }
});
