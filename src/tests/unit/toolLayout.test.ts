// SPDX-License-Identifier: GPL-3.0-or-later
// The column a tool that edits its file is drawn in: 720 pt, or in a
// smaller window what there is less the room kept at its sides, so that the
// canvas, which shows no more than its own width, cuts nothing off.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

import type { Tool } from '../../renderer/toolkit/types';

const require = createRequire(import.meta.filename);

// The later steps draw every tool, whose list is gathered by the page's
// bundler, which isn't here; a page just opened has none.
const cards = require.resolve('../../renderer/toolkit/StepCard');
const none = new Module(cards);
none.filename = cards;
none.loaded = true;
none.exports = { Branches: () => null };
require.cache[cards] = none;

Object.assign(globalThis, { window: { usage: {} } });
const { ToolLayout } =
  require('../../renderer/toolkit/ToolLayout') as typeof import('../../renderer/toolkit/ToolLayout');

/** The page's markup, as a wide one or not. */
const drawn = (wide: boolean) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ToolLayout, {
        tool: { id: 'trim-video', name: 'Trim Video' } as Tool,
        wide,
        children: 'The editor',
      }),
    ),
  );

test('a wide column is never wider than the canvas less its sides', () => {
  const page = drawn(true);
  assert.match(page, /class="flow-canvas @container /);
  assert.match(page, /w-180 max-w-\[calc\(100cqw-6rem\)\]/);
  // The room at each side is the canvas's own: 6rem is twice 48.
  const canvas = readFileSync(
    path.join(import.meta.dirname, '../../renderer/toolkit/Canvas.tsx'),
    'utf8',
  );
  assert.match(canvas, /const side = 48;/);
});

test('the content ends above the strip the zoom buttons float in', () => {
  const page = drawn(true);
  // What the content is cut to ends 52 px (13 × 4) above the window's foot:
  // the buttons' 28, the 4 round them at each side, and the 16 under them.
  const [, area] = /class="(absolute inset-x-0 top-0 [^"]*)"/.exec(page) ?? [];
  assert.ok(area?.split(' ').includes('bottom-13'));
  assert.ok(area?.split(' ').includes('overflow-hidden'));
  assert.match(page, /class="absolute right-4 bottom-4 [^"]*\bp-1\b/);
  assert.match(page, /aria-label="Zoom In"[^>]*class="grid size-7 /);
  // The buttons are beside what is cut, not in it.
  assert.ok(page.indexOf('The editor') < page.indexOf('Zoom Out'));
});

test('any other column fits the smallest window as it is', () => {
  const page = drawn(false);
  assert.match(page, /\bw-132\b/);
  assert.doesNotMatch(page, /w-180/);
});
