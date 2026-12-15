// SPDX-License-Identifier: GPL-3.0-or-later
// A tool's address the app has no tool for: it says so, with a way Home,
// rather than going there without a word.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import {
  UNKNOWN_TOOL,
  UnknownTool,
} from '../../renderer/components/UnknownTool';

const rendered = () =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/convert-to-pdf'] },
      createElement(UnknownTool),
    ),
  );

describe('a tool the app doesn’t have', () => {
  test('says so, where it can be heard', () => {
    const html = rendered();
    assert.match(html, /role="status"/);
    assert.ok(html.includes(UNKNOWN_TOOL));
  });

  test('offers the way Home', () => {
    assert.match(rendered(), /<a [^>]*href="\/"[^>]*>Go to Home<\/a>/);
  });

  test('is what a tool’s address shows when the app has no such tool', () => {
    // The route can't be rendered here (it bundles every tool's page), so
    // its source is read: an unknown id shows this, never Home silently.
    const shell = readFileSync(
      path.join(import.meta.dirname, '../../renderer/components/AppShell.tsx'),
      'utf8',
    );
    assert.match(shell, /if \(!tool\) return <UnknownTool \/>;/);
    assert.doesNotMatch(shell, /if \(!tool\) return <Navigate/);
  });
});
