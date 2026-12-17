// A What's Next? row is an option of the list its search field controls,
// heard by its title alone and the rest of its line its description: not its
// words and its Run button's run together, as they used to be. A tool's own
// row says what the tool does; its choices' rows under it don't say that
// again, each only what is its own.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { NextRow, rowLine, rowTitle } from '../../renderer/toolkit/NextRow';
import type { MenuRow } from '../../renderer/toolkit/nextRuns';
import type { Tool } from '../../renderer/tools';

const Icon = () => createElement('svg');
const tool = {
  id: 'convert-pdf',
  name: 'Convert PDF',
  description: 'Make PDFs into Word, Excel or PDF/A files.',
  group: 'documents',
  icon: Icon,
} as unknown as Tool;

const row = (line: MenuRow<Tool>, inTab = false, lit = false) =>
  renderToStaticMarkup(
    createElement(NextRow, {
      id: 'next-0',
      line,
      lit,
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

  test('is an option named by its title, the rest of its line its description', () => {
    const markup = row({
      tool,
      run: { toolId: tool.id, choice: 'Word', title: 'Convert PDF to Word' },
    });
    assert.match(
      markup,
      /^<div id="next-0" role="option" aria-selected="false" aria-label="Convert PDF to Word" aria-description="Run Now: ⌘↵"/,
    );
    assert.match(markup, /aria-keyshortcuts="Meta\+Enter"/);
    // Its Run button is the pointer's: out of the option's name, and out
    // of Tab's way.
    assert.match(markup, /<button[^>]*tabindex="-1" aria-hidden="true"/);
    assert.match(markup, /<button[^>]*title="Run Now"/);
    assert.doesNotMatch(markup, /<button[^>]*aria-label/);
    assert.doesNotMatch(markup, /Run Convert PDF to Word Now/);
  });

  test('is selected while it is lit', () => {
    assert.match(
      row({ tool }, false, true),
      /role="option" aria-selected="true"/,
    );
  });

  test('says why a run is refused, or that it opens in a tab, after its title', () => {
    const refused = row({
      tool,
      run: { toolId: tool.id, title: 'Convert', blocked: 'It’s locked' },
    });
    assert.match(refused, /aria-label="Convert PDF"/);
    assert.match(
      refused,
      /aria-description="Make PDFs into Word, Excel or PDF\/A files, It’s locked"/,
    );
    assert.equal(
      rowLine(
        {
          tool,
          run: { toolId: tool.id, title: 'Convert', blocked: 'It’s locked' },
        },
        false,
      ),
      'Make PDFs into Word, Excel or PDF/A files, It’s locked',
    );
    assert.equal(
      rowLine({ tool }, false),
      'Make PDFs into Word, Excel or PDF/A files.',
    );
    assert.equal(
      rowLine({ tool: { ...tool, description: '' } }, false),
      undefined,
    );
    assert.doesNotMatch(refused, /<button/);
    assert.doesNotMatch(refused, /aria-keyshortcuts/);

    const tabbed = row({ tool }, true);
    assert.match(
      tabbed,
      /aria-description="Make PDFs into Word, Excel or PDF\/A files, New Tab"/,
    );
    assert.doesNotMatch(tabbed, /<button/);
  });

  test('says what its tool does on the tool’s row alone, not on each choice', () => {
    const own = 'Make PDFs into Word, Excel or PDF/A files.';
    // The tool's own row, which can be run as it is, says what the tool
    // does, before Run Now.
    assert.equal(
      rowLine({ tool, run: { toolId: tool.id, title: 'Convert' } }, false),
      'Make PDFs into Word, Excel or PDF/A files, Run Now: ⌘↵',
    );
    // Its choices' rows don't repeat it: each is heard only as what it
    // can do now, so a list of many choices isn't the description again
    // and again.
    const choices: MenuRow<Tool>[] = [
      {
        tool,
        run: { toolId: tool.id, choice: 'Word', title: 'Convert PDF to Word' },
      },
      {
        tool,
        run: {
          toolId: tool.id,
          choice: 'Excel',
          title: 'Convert PDF to Excel',
        },
      },
    ];
    for (const line of choices) {
      assert.equal(rowLine(line, false), 'Run Now: ⌘↵');
      // Not that it opens in a tab either: a choice runs, as its tool does.
      assert.equal(rowLine(line, true), 'Run Now: ⌘↵');
    }
    // A choice that is refused says only why.
    assert.equal(
      rowLine(
        {
          tool,
          run: {
            toolId: tool.id,
            choice: 'Word',
            title: 'Convert PDF to Word',
            blocked: 'It’s locked',
          },
        },
        false,
      ),
      'It’s locked',
    );
    // A tool's row with nothing to run at once says what it does too, as
    // the tool list shows it, its full stop kept as nothing follows it.
    assert.equal(rowLine({ tool }, false), own);
  });

  test('is named for the search field that lights it', () => {
    assert.match(row({ tool }), /id="next-0"/);
  });
});
