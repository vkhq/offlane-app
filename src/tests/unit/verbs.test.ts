import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  countedAction,
  madeLabel,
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
