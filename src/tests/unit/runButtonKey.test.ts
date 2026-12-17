// A tool's button shows the key that runs it (⌘↵) only while it would:
// held, the key does nothing, so it isn't offered.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { RUN_SHORTCUT } from '../../renderer/toolkit/runKeys';
import { heldByScans } from '../../shared/pdf/convertNotes';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler and isn't here; the
// bar needs none of it with no options.
const toolsPath = require.resolve('../../renderer/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = { tools: [] };
require.cache[toolsPath] = tools;

// Whether the core is away, which also holds the button, as a test sets
// it; the page hears it from its preload.
let away: string | null = null;
const statePath = require.resolve('../../renderer/coreState');
const state = new Module(statePath);
state.filename = statePath;
state.loaded = true;
state.exports = { useCoreAway: () => away };
require.cache[statePath] = state;

const { OptionsBar } =
  require('../../renderer/toolkit/OptionsBar') as typeof import('../../renderer/toolkit/OptionsBar');

const bar = (busy: boolean, heldBecause: string | null = null) =>
  renderToStaticMarkup(
    createElement(OptionsBar, {
      options: {},
      values: {},
      onChange: () => {},
      action: 'Convert',
      shortcut: RUN_SHORTCUT,
      busy,
      heldBecause,
    }),
  );

describe('the run button’s key', () => {
  test('is shown while the button runs', () => {
    const markup = bar(false);
    assert.match(markup, /aria-disabled="false"/);
    assert.ok(markup.includes(`>${RUN_SHORTCUT}</kbd>`));
    assert.match(markup, /aria-keyshortcuts="Meta\+Enter"/);
  });

  test('is hidden while the button is held', () => {
    const markup = bar(true);
    assert.match(markup, /aria-disabled="true"/);
    assert.ok(!markup.includes(RUN_SHORTCUT));
    assert.doesNotMatch(markup, /aria-keyshortcuts/);
  });

  test('is hidden while the core is away', () => {
    away = 'Reconnecting…';
    try {
      const markup = bar(false);
      assert.match(markup, /aria-disabled="true"/);
      assert.ok(!markup.includes(RUN_SHORTCUT));
    } finally {
      away = null;
    }
  });
});

describe('the run button held for a reason', () => {
  test('is off, and described by why, on a scan Convert PDF can’t convert', () => {
    const why = heldByScans([{ name: 'scan.pdf', scanned: 'all' }], 1, 'Word');
    assert.ok(why);
    const markup = bar(true, why);
    assert.match(markup, /aria-disabled="true"/);
    assert.ok(markup.includes(`aria-description="${why}"`));
  });

  test('has no description while it runs', () => {
    assert.doesNotMatch(bar(false), /aria-description/);
    // Held only as a run starts: there is nothing to say.
    assert.doesNotMatch(bar(true), /aria-description/);
  });

  test('says the core is away before any other reason', () => {
    away = 'Reconnecting…';
    try {
      assert.match(
        bar(true, 'scan.pdf is a scan'),
        /aria-description="Reconnecting…"/,
      );
    } finally {
      away = null;
    }
  });
});
