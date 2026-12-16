import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  countedAction,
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
