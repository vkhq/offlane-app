// SPDX-License-Identifier: GPL-3.0-or-later
// Convert Document's page: the engine it runs on, the format it starts on
// for the files given, what its Format menu says of pictures, and the
// core's note on a result in lines.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { enginesOf } from 'offlane-core/shared/engines';
import {
  FORMAT_NAMES,
  SAME_FORMAT,
  options,
} from 'offlane-core/tools/documents/convert-document/options';
import {
  documentNoteLines,
  formatFor,
  pictureHint,
} from '../../tools/documents/convert-document/fit';

describe('Convert Document’s engine', () => {
  test('is the document converter, the only engine of its area', () => {
    assert.equal(options.engine.area, 'document');
    assert.deepEqual(
      enginesOf('document').map(({ id }) => id),
      ['pandoc'],
    );
  });
});

describe('Convert Document’s format for the files given', () => {
  test('moves off the format every file is already in', () => {
    // Its Format starts on Word, which a .docx already is.
    assert.equal(options.format.value, 'Word');
    for (const format of FORMAT_NAMES) {
      assert.ok(Object.hasOwn(SAME_FORMAT, format), format);
    }
    assert.equal(formatFor(['Letter.docx'], 'Word'), 'Markdown');
    assert.equal(formatFor(['a.DOCX', 'b.docx'], 'Word'), 'Markdown');
    assert.equal(formatFor(['notes.md'], 'Markdown'), 'Word');
    assert.equal(formatFor(['notes.markdown'], 'Markdown'), 'Word');
    assert.equal(formatFor(['page.htm'], 'HTML'), 'Word');
  });

  test('stays on a format that changes a file, or with none given', () => {
    assert.equal(formatFor(['Letter.docx'], 'Markdown'), null);
    assert.equal(formatFor(['a.docx', 'b.md'], 'Word'), null);
    assert.equal(formatFor([], 'Word'), null);
    assert.equal(formatFor(['paper.tex'], 'Word'), null);
  });
});

describe('what Convert Document’s Format menu says of pictures', () => {
  test('says where each format puts them', () => {
    assert.deepEqual(
      Object.fromEntries(
        FORMAT_NAMES.map((format) => [format, pictureHint(format)]),
      ),
      {
        Word: 'Pictures kept inside',
        Markdown: 'Pictures in a folder beside it',
        HTML: 'Pictures in a folder beside it',
        EPUB: 'Pictures kept inside',
        'Plain Text': 'Text only',
        OpenDocument: 'Pictures kept inside',
        RTF: 'Pictures kept inside',
      },
    );
  });
});

describe('the core’s note on a converted document', () => {
  test('is a line for each thing it says', () => {
    assert.deepEqual(
      documentNoteLines(
        'Page design isn’t kept: headers, footers, columns and exact fonts are left out. Its pictures are in the folder “Letter_files” beside it.',
      ),
      [
        'Page design isn’t kept: headers, footers, columns and exact fonts are left out.',
        'Its pictures are in the folder “Letter_files” beside it.',
      ],
    );
    assert.deepEqual(
      documentNoteLines(
        'Saved as plain text: formatting and pictures are left out.',
      ),
      ['Saved as plain text: formatting and pictures are left out.'],
    );
  });

  test('keeps a folder’s name whole, full stops and all', () => {
    assert.deepEqual(
      documentNoteLines(
        'LaTeX is read as text, not typeset, so its maths and layout may not come out as they would print. Its pictures are in the folder “v2. Final. Draft_files” beside it.',
      ),
      [
        'LaTeX is read as text, not typeset, so its maths and layout may not come out as they would print.',
        'Its pictures are in the folder “v2. Final. Draft_files” beside it.',
      ],
    );
  });

  test('keeps a folder’s name whole when it has quotes of its own', () => {
    assert.deepEqual(
      documentNoteLines(
        'Page design isn’t kept: headers, footers, columns and exact fonts are left out. Its pictures are in the folder “Say “hi”. Now_files” beside it.',
      ),
      [
        'Page design isn’t kept: headers, footers, columns and exact fonts are left out.',
        'Its pictures are in the folder “Say “hi”. Now_files” beside it.',
      ],
    );
    assert.deepEqual(
      documentNoteLines(
        'Its pictures are in the folder “Draft”. Two_files” beside it.',
      ),
      ['Its pictures are in the folder “Draft”. Two_files” beside it.'],
    );
  });

  test('gives nothing for an empty note', () => {
    assert.deepEqual(documentNoteLines(''), []);
    assert.deepEqual(documentNoteLines('  '), []);
  });
});
