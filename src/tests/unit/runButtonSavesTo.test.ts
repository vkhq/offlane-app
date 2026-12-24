// SPDX-License-Identifier: GPL-3.0-or-later
// A tool's button says where its results will be saved, under it, as part
// of its description: a link to Save Results where there is a launcher,
// plain words where there isn't.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { afterEach, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler and isn't here; the
// bar needs none of it with no options.
const toolsPath = require.resolve('../../renderer/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = { tools: [] };
require.cache[toolsPath] = tools;

// The core is here: the button is not held.
const statePath = require.resolve('../../renderer/coreState');
const state = new Module(statePath);
state.filename = statePath;
state.loaded = true;
state.exports = { useCoreAway: () => null };
require.cache[statePath] = state;

const { OptionsBar } =
  require('../../renderer/toolkit/OptionsBar') as typeof import('../../renderer/toolkit/OptionsBar');

const page = globalThis as { window?: unknown };
afterEach(() => {
  delete page.window;
});

const bar = (savesTo: string | null, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(OptionsBar, {
      options: {},
      values: {},
      onChange: () => {},
      action: 'Convert',
      savesTo,
      engineOffers: null,
      ...extra,
    }),
  );

/** The id the button names in its description, and what has that id. */
function described(markup: string) {
  const id = /aria-describedby="([^"]+)"/.exec(markup)?.[1];
  assert.ok(id, 'the button has a description');
  const named = new RegExp(`<(\\w+)[^>]* id="${id}"[^>]*>([^<]*)<`).exec(
    markup,
  );
  assert.ok(named, 'something has its id');
  return { tag: named[1], text: named[2] };
}

describe('where the results will be saved, under the run button', () => {
  test('a link to Save Results, read as the button’s description', () => {
    page.window = { launcherSettings: {} };
    const markup = bar('Saves to: Download Folder');
    assert.deepEqual(described(markup), {
      tag: 'button',
      text: 'Saves to: Download Folder',
    });
    // Its whole text on hover, should it be cut short.
    assert.match(markup, /title="Saves to: Download Folder"/);
  });

  test('plain words without a launcher, as there is no such setting', () => {
    page.window = {};
    assert.deepEqual(described(bar('Saves beside the original')), {
      tag: 'p',
      text: 'Saves beside the original',
    });
  });

  test('nothing while not known, nor in place of the button', () => {
    page.window = { launcherSettings: {} };
    const unknown = bar(null);
    assert.doesNotMatch(unknown, /aria-describedby/);
    assert.doesNotMatch(unknown, /Saves/);
    // Run, the bar is a record: no button, so no line.
    assert.doesNotMatch(
      bar('Saves to: Download Folder', { disabled: true }),
      /Saves/,
    );
    // Why this Mac can't run it, in the button's place.
    assert.doesNotMatch(
      bar('Saves to: Download Folder', { inPlaceOfAction: 'Needs macOS 26' }),
      /Saves/,
    );
  });
});
