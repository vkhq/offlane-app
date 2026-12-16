// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { offeredCatalog } from '../../renderer/tools/appTools';
import {
  filesNeeding,
  neededToolkits,
  toolkitNeededWords,
} from '../../renderer/toolkit/readiness';

const convert = catalog.find(
  ({ manifest }) => manifest.id === 'convert-to-pdf',
)?.manifest;

describe('a toolkit a tool needs only for some files', () => {
  test('Convert to PDF needs the Documents toolkit for Office files alone', () => {
    assert.ok(convert);
    const { requiresFor } = convert;
    for (const name of ['report.docx', 'Sheet.XLSX', 'deck.pptx', 'a.odt']) {
      assert.deepEqual(neededToolkits([], requiresFor, [name]), ['documents']);
    }
    for (const name of ['notes.md', 'page.html', 'book.epub', 'comic.cbz']) {
      assert.deepEqual(neededToolkits([], requiresFor, [name]), [], name);
    }
    // None before a file is chosen, so its page opens without asking.
    assert.deepEqual(neededToolkits([], requiresFor, []), []);
  });

  test('the Documents toolkit works both ways, as Settings says it does', () => {
    // It is described as making Office files into PDFs and PDFs back into
    // Office files: a tool must do each with it.
    const listed = offeredCatalog(catalog).map(({ manifest }) => manifest);
    assert.ok(
      listed.some(
        (tool) =>
          tool.accepts?.includes('document') &&
          tool.requiresFor?.documents?.includes('docx'),
      ),
    );
    assert.ok(
      listed.some(
        (tool) =>
          tool.accepts?.includes('pdf') &&
          tool.requires?.includes('documents') &&
          tool.description.includes('Word'),
      ),
    );
  });

  test('with its engine’s, each once, in the order toolkits are listed', () => {
    const requiresFor = { documents: ['docx'], media: ['mov'] };
    assert.deepEqual(
      neededToolkits(['ai', 'media'], requiresFor, ['a.docx', 'b.mov']),
      ['media', 'documents', 'ai'],
    );
    assert.deepEqual(neededToolkits(['media'], undefined, ['a.docx']), [
      'media',
    ]);
  });

  test('the files that need one missing, in their order', () => {
    assert.ok(convert);
    const names = ['a.md', 'b.docx', 'c.html', 'd.xlsx'];
    assert.deepEqual(filesNeeding(convert.requiresFor, names, ['documents']), [
      'b.docx',
      'd.xlsx',
    ]);
    assert.deepEqual(filesNeeding(convert.requiresFor, names, ['media']), []);
    assert.deepEqual(filesNeeding(undefined, names, ['documents']), []);
  });
});

describe('what a page says of a toolkit it needs', () => {
  test('for every file, or none in particular', () => {
    assert.equal(
      toolkitNeededWords(['Media']),
      'This needs the Media toolkit.',
    );
    assert.equal(
      toolkitNeededWords(['Documents'], ['a.docx', 'b.docx'], 2),
      'This needs the Documents toolkit.',
    );
    assert.equal(
      toolkitNeededWords(['Media', 'AI']),
      'This needs the Media and AI toolkits.',
    );
  });

  test('for some files: which, and that the rest run without it', () => {
    assert.equal(
      toolkitNeededWords(['Documents'], ['report.docx'], 3),
      '“report.docx” needs the Documents toolkit. Take it out to run the rest without it.',
    );
    assert.equal(
      toolkitNeededWords(['Documents'], ['a.docx', 'b.xlsx'], 5),
      '“a.docx” and 1 more need the Documents toolkit. Take them out to run the rest without it.',
    );
  });
});
