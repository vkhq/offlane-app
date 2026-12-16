import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { options } from 'offlane-core/tools/images/convert-images/options';
import { options as pdfOptions } from 'offlane-core/tools/documents/convert-to-pdf/options';
import { optionsShownFor } from '../../renderer/toolkit/rawOptions';

describe('options for camera RAW files alone', () => {
  test('show while a RAW file is among the files', () => {
    assert.equal(optionsShownFor(options, ['a.jpg', 'IMG_1.CR3']), options);
  });

  test('are left out for other pictures, and with no files', () => {
    for (const names of [['a.jpg', 'b.heic'], []]) {
      assert.deepEqual(Object.keys(optionsShownFor(options, names)), [
        'format',
      ]);
    }
  });
});

describe('options for some files alone', () => {
  test('Paper Size shows while a Markdown file or a book is among the files', () => {
    for (const names of [['notes.MD'], ['a.docx', 'b.epub']]) {
      assert.deepEqual(Object.keys(optionsShownFor(pdfOptions, names)), [
        'paper',
      ]);
    }
  });

  test('Paper Size is left out for Office files, comics, and with no files', () => {
    for (const names of [['a.docx', 'b.pptx'], ['c.cbz'], []]) {
      assert.deepEqual(Object.keys(optionsShownFor(pdfOptions, names)), []);
    }
  });
});
