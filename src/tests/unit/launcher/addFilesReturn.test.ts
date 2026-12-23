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
  chosenCount,
  chosenFirst,
  enterAdds,
  footerSaysChosen,
  enterHolds,
  pressAdds,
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

const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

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

describe('a press on a row in Add Files: a click, or VoiceOver’s', () => {
  const other = file({ id: 'file:2', title: 'fell.png' });
  const third = file({ id: 'file:3', title: 'beck.png' });

  test('adds the file pressed, where it used to open it', () => {
    // The rows to add: main is asked to hold them, never to open one.
    assert.deepEqual(pressAdds(file(), [], true), [file()]);
    assert.deepEqual(pressAdds(file({ source: 'output' }), [], true), [
      file({ source: 'output' }),
    ]);
  });

  test('with rows chosen, adds those, by the rule ↵ follows', () => {
    // One chosen by ⌘-click, which need not be the row pressed.
    assert.deepEqual(pressAdds(file(), [other], true), [other]);
    assert.deepEqual(pressAdds(file(), [other, third], true), [other, third]);
    // Whichever file's row is pressed, as ↵ adds them whichever is selected.
    assert.deepEqual(pressAdds(third, [other], true), [other]);
    for (const chosen of [[], [other], [other, third]]) {
      assert.equal(
        pressAdds(file(), chosen, true)?.every((row) => chosen.includes(row)),
        returnAddsChosen(chosen, true),
      );
    }
  });

  test('outside Add Files a press does what it did', () => {
    assert.equal(pressAdds(file(), [], false), null);
    assert.equal(pressAdds(file({ source: 'output' }), [], false), null);
    assert.equal(pressAdds(file(), [other, third], false), null);
  });

  test('a row that is no file to add is pressed as before', () => {
    assert.equal(pressAdds(file({ folder: true }), [], true), null);
    assert.equal(pressAdds(file({ source: 'held' }), [], true), null);
  });

  const app = readFileSync(
    path.join(
      import.meta.dirname,
      '../../../renderer/launcher/LauncherApp.tsx',
    ),
    'utf8',
  );

  test('is how the launcher takes a press: held, and only else run', () => {
    assert.match(
      app,
      /onRun=\{\(item\) => \{\s+const added = pressAdds\(\s+item,\s+tickedInOrder\(ticks, rows\),\s+addingFiles,\s+\);\s+if \(added\) holdRows\(added\);\s+else run\(item\);\s+\}\}/,
    );
  });

  test('the row’s button is called Add there, as the footer calls ↵', () => {
    const rows = (adds?: (item: LauncherItem) => boolean) =>
      renderToStaticMarkup(
        createElement(ResultList, {
          sections: [{ heading: 'Files', items: [file()] }],
          selected: 0,
          onSelect: () => {},
          onRun: () => {},
          ...(adds && { adds }),
        }),
      );
    assert.match(rows(), /<button[^>]*aria-label="Open"/);
    const adding = rows((item) => enterAdds(item, true));
    assert.match(adding, /<button[^>]*aria-label="Add"/);
    assert.doesNotMatch(adding, /aria-label="Open"/);
    assert.match(
      rows((item) => enterAdds(item, false)),
      /aria-label="Open"/,
    );
    assert.match(app, /adds=\{\(item\) => enterAdds\(item, addingFiles\)\}/);
  });
});

describe('⌘C with several rows chosen', () => {
  test('names the key the footer offers for them', () => {
    assert.equal(chosenFirst(3, true), 'Press ↵ to add the 3 files first');
    assert.equal(chosenFirst(3, false), 'Press ⇥ to hold the 3 files first');
  });

  test('is what the launcher says', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(app, /setToast\(chosenFirst\(chosen, addingFiles\)\);/);
    assert.doesNotMatch(app, /files first`/);
  });
});

describe('a press on a folder’s own row in Add Files', () => {
  const folder = file({ id: 'file:9', title: 'Tarns', folder: true });
  const picture = file({ id: 'file:2', title: 'fell.png' });
  const second = file({ id: 'file:3', title: 'beck.png' });

  test('opens the folder while a file is chosen: it used to add that file', () => {
    // Null: the press is run as the row's own, which opens the folder.
    assert.equal(pressAdds(folder, [picture], true), null);
    assert.equal(pressAdds(folder, [picture, second], true), null);
    assert.equal(pressAdds(folder, [], true), null);
  });

  test('a press on a file’s row does what it did', () => {
    assert.deepEqual(pressAdds(picture, [], true), [picture]);
    assert.deepEqual(pressAdds(second, [picture], true), [picture]);
    assert.deepEqual(pressAdds(picture, [picture, second], true), [
      picture,
      second,
    ]);
  });

  test('its button is called Open, never Add, so the name and the press agree', () => {
    const markup = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Files', items: [folder, picture] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
        adds: (item: LauncherItem) => enterAdds(item, true),
        ticks: { ids: [picture.id], anchor: picture.id, base: [] },
      }),
    );
    const names = [...markup.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(
      ([, name]) => name,
    );
    assert.deepEqual(names, ['Open', 'Add']);
  });
});

describe('the footer in Add Files, with files chosen', () => {
  const folder = file({ id: 'file:9', title: 'Tarns', folder: true });
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, { item: file(), toast: null, ...props }),
    );
  /** The footer's words in order, keys too, as they are drawn and read. */
  const words = (markup: string) =>
    markup
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  test('the rule: any chosen in Add Files, only several elsewhere', () => {
    assert.equal(footerSaysChosen(0, true), false);
    assert.equal(footerSaysChosen(1, true), true);
    assert.equal(footerSaysChosen(2, true), true);
    assert.equal(footerSaysChosen(0, false), false);
    assert.equal(footerSaysChosen(1, false), false);
    assert.equal(footerSaysChosen(2, false), true);
    assert.equal(chosenCount(1), '1 file');
    assert.equal(chosenCount(2), '2 files');
  });

  test('one chosen with a folder selected: ↵ adds the file, and it says so', () => {
    // As the launcher draws it: the folder's own ↵ would be Open.
    const markup = footer({ item: folder, ticked: 1, adding: true });
    assert.equal(words(markup), '1 file · Add ↵');
    assert.doesNotMatch(markup, /Open|Reveal in Finder|Actions/);
  });

  test('one chosen with a file selected says the same', () => {
    const markup = footer({
      item: file(),
      ticked: 1,
      adding: true,
      enterTitle: ADD_FILE,
    });
    assert.equal(words(markup), '1 file · Add ↵');
  });

  test('two chosen, as before', () => {
    for (const item of [folder, file()]) {
      assert.equal(
        words(footer({ item, ticked: 2, adding: true })),
        '2 files · Add ↵',
      );
    }
  });

  test('none chosen: the selected row’s own ↵', () => {
    const onFolder = footer({ item: folder, ticked: 0, adding: true });
    assert.match(onFolder, />Open<\/span><kbd[^>]*>↵<\/kbd>/);
    assert.doesNotMatch(onFolder, /\bfiles?\b/);
    const onFile = footer({ ticked: 0, adding: true, enterTitle: ADD_FILE });
    assert.match(onFile, />Add<\/span><kbd[^>]*>↵<\/kbd>/);
    assert.doesNotMatch(onFile, /1 file/);
  });

  test('outside Add Files, one chosen reads exactly as none does', () => {
    for (const item of [folder, file()]) {
      assert.equal(footer({ item, ticked: 1 }), footer({ item, ticked: 0 }));
    }
    assert.match(footer({ ticked: 1 }), />Hold<\/span><kbd[^>]*>⇥<\/kbd>/);
    assert.equal(words(footer({ ticked: 2 })), '2 files · Hold ⇥');
  });

  test('what is read is what is drawn: plain words, none hidden or renamed', () => {
    const markup = footer({ item: folder, ticked: 1, adding: true });
    assert.doesNotMatch(markup, /aria-label|aria-hidden|sr-only/);
  });

  test('the launcher counts the rows chosen for it, and ↵ adds them', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(app, /ticked=\{tickedInOrder\(ticks, rows\)\.length\}/);
    assert.match(
      app,
      /if \(!meta && returnAddsChosen\(ticked, addingFiles\)\) \{\s+holdRows\(ticked\);/,
    );
  });
});
