// SPDX-License-Identifier: GPL-3.0-or-later
// ↵ in Add Files. The field asks for files to add, so ↵ on a file found
// adds it to what is held, and the footer says so; it used to open the file
// in its app, as ↵ does on a file anywhere else. Open stays in the ⌘K
// panel, and ⌘↵ shows the file in Finder as before.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  ADD_FILE,
  enterAdds,
  enterHolds,
  returnAddsChosen,
} from '../../../shared/launcher/returnOnFile';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here; the
// footer of a file's row needs none of it.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = tools;

const { Footer } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');

/** A file found, as the core lists it. */
const file = (extra: Partial<LauncherItem> = {}): LauncherItem => ({
  id: 'file:1',
  source: 'file',
  title: 'tarn.png',
  actions: ['open', 'reveal', 'quick-look', 'copy-file'],
  ...extra,
});

describe('what ↵ does on a row in Add Files', () => {
  test('adds a file found, or one Offlane made', () => {
    assert.equal(enterAdds(file(), true), true);
    assert.equal(enterAdds(file({ source: 'output' }), true), true);
  });

  test('whatever Settings says ↵ does on a file elsewhere', () => {
    // Return on a File is Open: elsewhere ↵ opens, here it adds.
    assert.equal(enterHolds(file(), 'open'), false);
    assert.equal(enterAdds(file(), true), true);
  });

  test('never outside Add Files', () => {
    assert.equal(enterAdds(file(), false), false);
    assert.equal(enterAdds(file({ source: 'output' }), false), false);
  });

  test('not a folder, which isn’t held so, nor a row that is no file', () => {
    assert.equal(enterAdds(file({ folder: true }), true), false);
    assert.equal(enterAdds(file({ source: 'app' }), true), false);
    assert.equal(enterAdds(file({ source: 'held' }), true), false);
    assert.equal(enterAdds(undefined, true), false);
  });
});

describe('the rows chosen, in Add Files', () => {
  const other = file({ id: 'file:2', title: 'fell.png' });

  test('are what ↵ adds, as ⇥ does, even one alone', () => {
    // ⌘-click chooses a row without selecting it: with the selected row
    // added instead, a file the person didn't pick was added.
    assert.equal(returnAddsChosen([other], true), true);
    assert.equal(returnAddsChosen([file(), other], true), true);
  });

  test('with none chosen, ↵ is the selected row’s own', () => {
    assert.equal(returnAddsChosen([], true), false);
  });

  test('never outside Add Files, where they are held with ⇥', () => {
    assert.equal(returnAddsChosen([other], false), false);
    assert.equal(returnAddsChosen([file(), other], false), false);
  });
});

describe('the footer in Add Files', () => {
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, { item: file(), toast: null, ...props }),
    );

  test('elsewhere ↵ opens the file and ⇥ holds it', () => {
    const markup = footer();
    assert.match(markup, />Open<\/span><kbd[^>]*>↵<\/kbd>/);
    assert.match(markup, />Hold<\/span><kbd[^>]*>⇥<\/kbd>/);
  });

  test('says ↵ adds it, and offers no second key for the same thing', () => {
    const markup = footer({ enterTitle: ADD_FILE, adding: true });
    assert.match(markup, />Add<\/span><kbd[^>]*>↵<\/kbd>/);
    assert.doesNotMatch(markup, />Open</);
    assert.doesNotMatch(markup, />Hold</);
    // ⌘↵ and the ⌘K panel, where Open is, are as they were.
    assert.match(
      markup,
      />Reveal in Finder<\/span><kbd[^>]*>⌘<\/kbd><kbd[^>]*>↵<\/kbd>/,
    );
    assert.match(
      markup,
      />Actions<\/span><kbd[^>]*>⌘<\/kbd><kbd[^>]*>K<\/kbd>/,
    );
  });

  test('with several chosen, ↵ adds them all', () => {
    const markup = footer({ ticked: 3, adding: true });
    assert.match(markup, />3 files<\/span>/);
    assert.match(markup, />· Add<\/span><kbd[^>]*>↵<\/kbd>/);
    assert.doesNotMatch(markup, /Hold/);
    // Elsewhere they are held with ⇥.
    assert.match(footer({ ticked: 3 }), />· Hold<\/span><kbd[^>]*>⇥<\/kbd>/);
  });
});

describe('the launcher’s ↵', () => {
  const app = readFileSync(
    path.join(
      import.meta.dirname,
      '../../../renderer/launcher/LauncherApp.tsx',
    ),
    'utf8',
  );

  test('adds in Add Files before anything else it would do on a file', () => {
    assert.match(
      app,
      /const enter = \(item: LauncherItem \| undefined\) => \{\s+if \(item && enterAdds\(item, addingFiles\)\) holdRows\(\[item\]\);/,
    );
    // Only while files are held and searched for to add.
    assert.match(app, /const addingFiles = adding && attached !== null;/);
  });

  test('adds every file chosen, where it would else ask for ⇥', () => {
    assert.match(
      app,
      /if \(!meta && returnAddsChosen\(ticked, addingFiles\)\) \{\s+holdRows\(ticked\);\s+return;/,
    );
  });

  test('⌘↵ with several chosen names the key the footer offers there', () => {
    assert.match(
      app,
      /addingFiles\s+\? `Press ↵ to add the \$\{chosen\} files`\s+: `Press ⇥ to hold the \$\{chosen\} files`/,
    );
  });

  test('the footer is told, so it says Add', () => {
    assert.match(
      app,
      /enterAdds\(rows\[selected\], addingFiles\)\s+\? ADD_FILE/,
    );
    assert.match(app, /adding=\{addingFiles\}/);
  });
});
