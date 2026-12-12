// The view that asks for access to files, the rows of the files view and
// of System Settings' options, and "Preparing Offlane…" above the main
// results, drawn to markup as the page draws them before any effect runs:
// what each says, and what VoiceOver is told.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  FILE_ACCESS_BODY,
  FILE_ACCESS_NOTE,
  FILE_ACCESS_TITLE,
  FILE_ACCESS_WAITING,
  fileAccessView,
} from 'offlane-core/shared/launcher/fileAccess';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { preparingRow } from '../../../shared/launcher/preparing';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// none of these parts needs a tool: they are drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { FileAccess } =
  require('../../../renderer/launcher/FileAccess') as typeof import('../../../renderer/launcher/FileAccess');
const { ResultList, resultId } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
const { PreparingRow } =
  require('../../../renderer/launcher/PreparingRow') as typeof import('../../../renderer/launcher/PreparingRow');

/** The text of some markup, its tags taken out. */
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, '’')
    .replace(/\s+/g, ' ')
    .trim();

/** Each button's attributes and text, in order. */
const buttonsOf = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(
    ([, attributes, inner]) => ({
      keys: /aria-keyshortcuts="([^"]*)"/.exec(attributes)?.[1] ?? null,
      text: textOf(inner),
    }),
  );

describe('the view that asks for access to files', () => {
  const drawn = (waiting: boolean) =>
    renderToStaticMarkup(
      createElement(FileAccess, {
        view: fileAccessView(waiting),
        onChoose: () => {},
        onLeave: () => {},
      }),
    );

  test('says what the core describes, in order', () => {
    const text = textOf(drawn(false));
    assert.ok(text.startsWith(`${FILE_ACCESS_TITLE} ${FILE_ACCESS_BODY}`));
    assert.ok(text.endsWith(FILE_ACCESS_NOTE));
  });

  test('has the three buttons, each with its keys, said to VoiceOver', () => {
    assert.deepEqual(buttonsOf(drawn(false)), [
      { keys: 'Enter', text: 'Allow Full Disk Access ↵' },
      { keys: null, text: 'Home Folder Only' },
      { keys: 'Escape', text: 'Not Now Esc' },
    ]);
  });

  test('is a section named by its title and described by its body', () => {
    const html = drawn(false);
    const label = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
    const description = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    assert.ok(label && html.includes(`<h2 id="${label}"`));
    assert.ok(description && html.includes(`id="${description}"`));
  });

  test('while access is waited for, its line says so, as a status', () => {
    const html = drawn(true);
    assert.match(
      html,
      new RegExp(`role="status"[^>]*>${FILE_ACCESS_WAITING}<`),
    );
    assert.ok(!html.includes(FILE_ACCESS_NOTE));
  });
});

describe('the files view and System Settings’ options', () => {
  const file = {
    id: 'file:/Users/someone/Documents/report.pdf',
    source: 'file',
    title: 'report.pdf',
    subtitle: '~/Documents',
    kind: 'pdf',
    actions: ['open'],
  } satisfies LauncherItem;
  const option = {
    id: 'setting:com.apple.ControlCenter-Settings.extension/show-menu-bar-background',
    source: 'setting',
    title: 'Show menu bar background',
    subtitle: 'Menu Bar',
    actions: ['open'],
  } satisfies LauncherItem;
  const drawn = (sections: { heading: string; items: LauncherItem[] }[]) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections,
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );

  test('the newest files under Recent Files, each with its folder', () => {
    const text = textOf(drawn([{ heading: 'Recent Files', items: [file] }]));
    assert.match(text, /Recent Files/);
    assert.match(text, /report\.pdf ~\/Documents/);
  });

  test('an option reads as its name, with its pane under it', () => {
    const text = textOf(
      drawn([{ heading: 'System Settings', items: [option] }]),
    );
    assert.match(text, /System Settings/);
    assert.match(text, /Show menu bar background Menu Bar/);
  });
});

describe('“Preparing Offlane…” above the main results', () => {
  const app = {
    id: 'app:com.apple.Safari',
    source: 'app',
    title: 'Safari',
    actions: ['open'],
  } satisfies LauncherItem;
  const row = preparingRow(
    { files: 34000 },
    {
      scope: null,
      held: false,
      toolFirst: false,
      view: false,
      dropping: false,
    },
  );
  assert.ok(row);
  /** The line, then the results, as the page draws them. */
  const drawn = () =>
    renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(PreparingRow, { row }),
        createElement(ResultList, {
          sections: [{ heading: 'Results', items: [app] }],
          selected: 0,
          onSelect: () => {},
          onRun: () => {},
        }),
      ),
    );

  test('says the core’s title, then how many are listed so far', () => {
    assert.match(
      textOf(drawn()),
      /^Preparing Offlane… Listing your files · 34,000 so far Results Safari/,
    );
  });

  test('is a status VoiceOver is told, with no heading of its own', () => {
    const html = drawn();
    const status = html.slice(0, html.indexOf('role="listbox"'));
    assert.match(status, /role="status"/);
    assert.ok(!status.includes('<h'), 'no heading');
  });

  test('is no row: the keys and ↵ reach the first result, not it', () => {
    const html = drawn();
    const status = html.slice(0, html.indexOf('role="listbox"'));
    assert.ok(!status.includes('role="option"'));
    assert.ok(!status.includes('launcher-result-'));
    // The first row to choose, and the one chosen, is the first result.
    const options = [
      ...html.matchAll(/<div id="([^"]+)" data-item="([^"]+)" role="option"/g),
    ].map(([, id, item]) => ({ id, item }));
    assert.deepEqual(options, [{ id: resultId(0), item: app.id }]);
    assert.match(
      html,
      /data-item="app:com\.apple\.Safari" role="option" aria-selected="true"/,
    );
  });
});
