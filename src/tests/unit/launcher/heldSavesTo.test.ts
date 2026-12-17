// The launcher's footer says where a held row's run will save its results:
// which rows are asked about, what the page may ask, and the line drawn at
// the footer's left, which ↵'s action names in its description. Drawn to
// markup, as the page would draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  heldSavesAsk,
  heldSavesParams,
} from '../../../shared/launcher/heldSavesTo';
import { describedBy } from '../describedBy';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here; the
// footer needs only the word Compress Video's ↵ is said by.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = {
  toolEntries: new Map(),
  toolLaunches: new Map([['compress-video', { action: 'Compress' }]]),
};
require.cache[toolsPath] = tools;

const { Footer } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');

const recipeId = 'ab'.repeat(16);

/** A row offered for what is held. */
const heldRow = (
  key: string,
  extra: Partial<LauncherItem> = {},
): LauncherItem => ({
  id: `held:h1:${key}`,
  source: 'held',
  title: key,
  actions: ['do', 'adjust'],
  does: 'run',
  ...extra,
});

const toolRow = heldRow('compress-video');
const recipeRow = heldRow(`recipe-${recipeId}`, { title: 'Web Pictures' });

describe('which rows say where their run will save', () => {
  test('a held row that runs a tool, or a kept recipe', () => {
    assert.deepEqual(heldSavesAsk(toolRow, false), { row: toolRow.id });
    assert.deepEqual(
      heldSavesAsk(heldRow('compress-video:small@video'), false),
      {
        row: 'held:h1:compress-video:small@video',
      },
    );
    assert.deepEqual(heldSavesAsk(recipeRow, false), { row: recipeRow.id });
  });

  test('as ⌘K’s Run and Save Elsewhere would run it, while that is chosen', () => {
    assert.deepEqual(heldSavesAsk(toolRow, true), {
      row: toolRow.id,
      elsewhere: true,
    });
  });

  test('no row that doesn’t run, or isn’t held', () => {
    for (const item of [
      undefined,
      // Opens its tool rather than running it.
      heldRow('compress-video', { does: 'open' }),
      heldRow('compress-video', { does: undefined }),
      // A File row, a folder's files, and doing two runs again.
      heldRow('file-reveal'),
      heldRow('inside-video'),
      heldRow('again'),
      // The same id, but not a row of what is held.
      { ...toolRow, source: 'tool' } as LauncherItem,
      { ...toolRow, id: 'tool:compress-video' },
      { ...toolRow, id: `${toolRow.id}${'x'.repeat(200)}` },
    ]) {
      assert.equal(heldSavesAsk(item, false), null, JSON.stringify(item));
    }
  });
});

describe('what the page may ask', () => {
  test('a held row that runs, and plainly whether it is for ⌘K’s choice', () => {
    assert.deepEqual(heldSavesParams(toolRow.id, false), { row: toolRow.id });
    assert.deepEqual(heldSavesParams(toolRow.id, undefined), {
      row: toolRow.id,
    });
    assert.deepEqual(heldSavesParams(recipeRow.id, true), {
      row: recipeRow.id,
      elsewhere: true,
    });
  });

  test('nothing else', () => {
    for (const [row, elsewhere] of [
      [undefined, false],
      [7, false],
      [[toolRow.id], false],
      ['held:h1:file-open', false],
      ['held:h1:inside-all', false],
      ['held:h1:again', false],
      ['app:Finder', false],
      [`held:h1:${'a'.repeat(250)}`, false],
      [toolRow.id, 'true'],
      [toolRow.id, null],
    ] as [unknown, unknown][]) {
      assert.throws(
        () => heldSavesParams(row, elsewhere),
        /Invalid request/,
        JSON.stringify([row, elsewhere]),
      );
    }
  });
});

describe('the footer’s line', () => {
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, { item: toolRow, toast: null, ...props }),
    );
  /** The pill that says what ↵ does. */
  const pill = /<div[^>]*>(?=<span[^>]*>(?:Compress|Run)<\/span><kbd)/;

  test('a tool’s row says where it saves, cut short with its whole text as a tooltip', () => {
    const markup = footer({ savesTo: 'Saves beside the original' });
    assert.match(
      markup,
      /<span id="[^"]+" title="Saves beside the original" class="truncate launcher-saves-to">Saves beside the original<\/span>/,
    );
    // Its colour and size are its own token's, not the note's.
    assert.doesNotMatch(markup, /launcher-saves-to[^"]*text-launcher/);
  });

  test('↵’s action is read with it', () => {
    const markup = footer({ savesTo: 'Saves to: Download Folder' });
    assert.equal(describedBy(markup, pill), 'Saves to: Download Folder');
  });

  test('a recipe’s row says its Results choice, as the core words it', () => {
    for (const line of [
      'Saves to the recipe’s folder',
      'Saves beside the originals',
      'Saves to: Download Folder',
    ]) {
      const markup = footer({ item: recipeRow, savesTo: line });
      assert.equal(describedBy(markup, pill), line);
    }
  });

  test('a mixed answer is said whole, beside what is known of what is held', () => {
    const line = 'Beside the originals; captures to the Download Folder';
    const markup = footer({ savesTo: line, details: '3 files · 48 MB' });
    // The note is announced; the line isn't, as it is read with ↵.
    assert.match(
      markup,
      /<span role="status"[^>]*>.*3 files · 48 MB.*<\/span><span[^>]*><span id/,
    );
    assert.doesNotMatch(
      /<span role="status"[^>]*>(.*?)<\/span><span/.exec(markup)?.[1] ?? '',
      /Beside/,
    );
    assert.equal(describedBy(markup, pill), line);
  });

  test('nothing is said while it isn’t known, nor for a row that doesn’t run', () => {
    for (const markup of [
      footer({ savesTo: null }),
      footer({ savesTo: undefined }),
      footer({
        item: heldRow('file-reveal', { actions: ['do'], does: undefined }),
      }),
    ]) {
      assert.doesNotMatch(markup, /launcher-saves-to/);
      assert.doesNotMatch(markup, /aria-describedby/);
    }
  });

  test('with no action to describe, there is no line', () => {
    const markup = footer({
      item: undefined,
      details: '1 file',
      savesTo: 'Saves beside the original',
    });
    assert.doesNotMatch(markup, /Saves beside/);
  });
});
