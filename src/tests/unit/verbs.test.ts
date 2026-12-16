import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  countedAction,
  countedFiles,
  madeLabel,
  warnedLabel,
  wordedKind,
} from '../../renderer/toolkit/verbs';

describe('a run’s words, of documents', () => {
  test('a document is counted as a file', () => {
    assert.equal(wordedKind('document'), 'file');
    assert.equal(wordedKind('video'), 'video');
    assert.equal(wordedKind('file'), 'file');
  });

  test('labels count documents with no word missing', () => {
    assert.equal(
      countedAction('Translate', 3, wordedKind('document')),
      'Translate 3 Files',
    );
    assert.equal(
      madeLabel('Save', wordedKind('document'), 2, 2),
      '2 Files Saved',
    );
  });
});

describe('a run’s words, with a warning', () => {
  test('runs with a warning never read as all well', () => {
    assert.equal(warnedLabel(1, 1), 'Done, with a Warning');
    assert.equal(warnedLabel(3, 3), 'Done, with Warnings');
    assert.equal(warnedLabel(1, 3), 'Done · 1 of 3 with a Warning');
    for (const label of [warnedLabel(1, 1), warnedLabel(2, 4)]) {
      assert.doesNotMatch(label, /Converted/);
    }
  });

  test('a run that failed beside them isn’t counted as done', () => {
    // Of two runs, one failed and one is warned of: not "1 of 2 with a
    // Warning", which would say the other went well.
    assert.equal(warnedLabel(1, 2, 1), '1 of 2 done · 1 with a Warning');
    assert.equal(warnedLabel(2, 3, 2), '2 of 3 done · 2 with Warnings');
  });
});

describe('a button that leaves out files it knows will fail', () => {
  test('counts only the rest', () => {
    // A short scan beside two PDFs with text: Convert 2 PDFs; beside one,
    // the button says its action alone, as for any one file.
    assert.equal(
      countedAction('Convert', countedFiles(3, 1), 'pdf'),
      'Convert 2 PDFs',
    );
    assert.equal(
      countedAction('Convert', countedFiles(2, 1), 'pdf'),
      'Convert',
    );
    assert.equal(countedFiles(5, 2), 3);
    assert.equal(countedFiles(3, 0), 3);
  });

  test('counts them all when it would leave out every one', () => {
    // Every file a scan, or an earlier list's readings while a new one is
    // read: never "Convert 0 PDFs".
    assert.equal(countedFiles(1, 1), 1);
    assert.equal(countedFiles(1, 2), 1);
    assert.equal(countedFiles(0, 0), 0);
  });
});
