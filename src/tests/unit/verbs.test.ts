import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { type FlowTone, FlowLink } from '../../renderer/toolkit/Flow';

import {
  countedAction,
  countedFiles,
  filesToRun,
  keptFiles,
  leftOutOf,
  madeLabel,
  warnedLabel,
  warnedTone,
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
    assert.equal(warnedLabel(1, 2, 1), '1 of 2 Done · 1 with a Warning');
    assert.equal(warnedLabel(2, 3, 2), '2 of 3 Done · 2 with Warnings');
  });
});

describe('a results link with a warning', () => {
  test('is drawn in the warning amber, not a success’s green', () => {
    assert.equal(warnedTone('done', 1), 'warning');
    assert.equal(warnedTone('done', 0), 'done');
    // Still under way, or none done: as it was.
    assert.equal(warnedTone('busy', 1), 'busy');
    assert.equal(warnedTone('failed', 1), 'failed');
  });

  test('so is one where some runs failed beside those done', () => {
    // "1 of 2 Files Converted": one failed, so not all went well.
    assert.equal(warnedTone('done', 0, 1), 'warning');
    assert.equal(warnedTone('done', 1, 1), 'warning');
    assert.equal(warnedTone('done', 0, 0), 'done');
    // None done is failed, and one still under way is busy, as they were.
    assert.equal(warnedTone('failed', 0, 2), 'failed');
    assert.equal(warnedTone('busy', 0, 1), 'busy');
  });

  test('its pill is amber, with the warning icon', () => {
    const pill = (tone: FlowTone) =>
      renderToStaticMarkup(
        createElement(FlowLink, { label: 'Done, with a Warning', tone }),
      );
    const warning = pill('warning');
    assert.match(warning, /bg-warning-soft text-warning-strong/);
    assert.doesNotMatch(warning, /success/);
    assert.match(warning, /<svg/);
    assert.match(pill('done'), /bg-success-soft/);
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

describe('a run that leaves out files it knows will fail', () => {
  const saved = [{ token: 'a' }, { token: 'scan' }, { token: 'c' }];

  test('is given only the rest', () => {
    assert.deepEqual(
      keptFiles(['a.pdf', 'scan.pdf', 'c.pdf'], saved, ['scan']),
      ['a.pdf', 'c.pdf'],
    );
    assert.deepEqual(keptFiles(['a.pdf', 'scan.pdf'], saved, []), [
      'a.pdf',
      'scan.pdf',
    ]);
  });

  test('is given every file rather than none', () => {
    // As the button counts them all then (see countedFiles).
    assert.deepEqual(keptFiles(['scan.pdf'], [{ token: 'scan' }], ['scan']), [
      'scan.pdf',
    ]);
  });

  test('knows which files it left out, to say so', () => {
    const files = ['a.pdf', 'scan.pdf', 'c.pdf'];
    const kept = keptFiles(files, saved, ['scan']);
    assert.deepEqual(leftOutOf(files, kept), ['scan.pdf']);
    assert.deepEqual(leftOutOf(files, files), []);
  });

  test('keeps a file whose saved token isn’t known', () => {
    assert.deepEqual(keptFiles(['a.pdf', 'b.pdf'], [], ['a']), [
      'a.pdf',
      'b.pdf',
    ]);
  });
});

describe('the files a run will be given, said before it starts', () => {
  const refs = [{ token: 'a' }, { token: 'cap' }, { token: 'c' }];

  test('leave out what the run leaves out', () => {
    // A capture left out says nothing of where its result would go.
    assert.deepEqual(
      filesToRun(['a.pdf', 'capture.pdf', 'c.pdf'], refs, ['cap']),
      ['a.pdf', 'c.pdf'],
    );
    assert.deepEqual(filesToRun(['a.pdf', 'c.pdf'], refs.slice(0, 2), []), [
      'a.pdf',
      'c.pdf',
    ]);
  });

  test('are all of them while the list read is of other files', () => {
    assert.deepEqual(filesToRun(['a.pdf', 'b.pdf'], refs, ['cap']), [
      'a.pdf',
      'b.pdf',
    ]);
    assert.deepEqual(filesToRun(['x.pdf'], [{ source: 'tool' }], ['cap']), [
      'x.pdf',
    ]);
  });

  test('are all of them rather than none', () => {
    assert.deepEqual(filesToRun(['capture.pdf'], [{ token: 'cap' }], ['cap']), [
      'capture.pdf',
    ]);
  });
});
