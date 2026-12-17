// A What's Next? row is heard by its title alone, and its Run button as
// "Run Now": not the two run together, as a row's words and its button's
// used to be.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { NextRow, rowTitle } from '../../renderer/toolkit/NextRow';
import type { MenuRow } from '../../renderer/toolkit/nextRuns';
import type { Tool } from '../../renderer/tools';

const Icon = () => createElement('svg');
const tool = {
  id: 'convert-pdf',
  name: 'Convert PDF',
  group: 'documents',
  icon: Icon,
} as unknown as Tool;

const row = (line: MenuRow<Tool>, inTab = false) =>
  renderToStaticMarkup(
    createElement(NextRow, {
      id: 'next-0',
      line,
      lit: false,
      inTab,
      onLight: () => {},
      onPick: () => {},
    }),
  );

describe('a What’s next? row', () => {
  test('a tool is named by its name, a choice by its run’s title', () => {
    assert.equal(rowTitle({ tool }), 'Convert PDF');
    assert.equal(
      rowTitle({
        tool,
        run: { toolId: tool.id, choice: 'Word', title: 'Convert PDF to Word' },
      }),
      'Convert PDF to Word',
    );
    // The run of the tool as it is goes by the tool's name, as shown.
    assert.equal(
      rowTitle({ tool, run: { toolId: tool.id, title: 'Convert' } }),
      'Convert PDF',
    );
  });

  test('is heard by its title, and its Run button as Run Now', () => {
    const markup = row({
      tool,
      run: { toolId: tool.id, choice: 'Word', title: 'Convert PDF to Word' },
    });
    assert.match(
      markup,
      /role="menuitem"[^>]*aria-label="Convert PDF to Word"/,
    );
    assert.match(markup, /<button[^>]*aria-label="Run Now"/);
    // Nothing reads the two together any more.
    assert.doesNotMatch(markup, /Run Convert PDF to Word Now/);
    assert.match(markup, /aria-keyshortcuts="Meta\+Enter"/);
    // Tab stays in the search field rather than stop on each Run.
    assert.match(markup, /<button[^>]*tabindex="-1"/);
  });

  test('says why a run is refused, or that it opens in a tab, after its title', () => {
    const refused = row({
      tool,
      run: { toolId: tool.id, title: 'Convert', blocked: 'It’s locked' },
    });
    assert.match(refused, /aria-label="Convert PDF"/);
    assert.match(refused, /aria-description="It’s locked"/);
    assert.doesNotMatch(refused, /<button/);
    assert.doesNotMatch(refused, /aria-keyshortcuts/);

    const tabbed = row({ tool }, true);
    assert.match(tabbed, /aria-description="New Tab"/);
    assert.doesNotMatch(tabbed, /<button/);
  });

  test('is named for the search field that lights it', () => {
    assert.match(row({ tool }), /id="next-0"/);
  });
});
