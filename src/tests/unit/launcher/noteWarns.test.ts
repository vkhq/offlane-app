// SPDX-License-Identifier: GPL-3.0-or-later
// A run that ended well but whose note says part of it was left out or
// skipped is drawn with a warning, not the plain tick; a name that happens
// to hold those words never is.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { savedAwayLine } from 'offlane-core/shared/saveTargets';
import { SHEET_WORDS } from 'offlane-core/shared/sheets/formats';
import { JobCards } from '../../../renderer/launcher/JobCards';
import { Check, CircleAlert } from '../../../renderer/components/icons';
import { noteWarns } from '../../../shared/launcher/cardDetail';

/** Where and why, as the core says it of a folder Offlane can't save in. */
const REASON =
  savedAwayLine({ savedTo: 'download-folder', savedWhy: 'unwritable' }) ?? '';

const job = (detail: string, state: QuickJob['state'] = 'done'): QuickJob => ({
  id: 'job-1',
  toolId: 'convert-document',
  label: 'report.docx',
  title: 'Converted report.docx',
  detail,
  state,
  progress: null,
  made: state === 'done' ? 1 : 0,
  endedAt: 0,
});

/** The card's state icon: its classes and its drawing. */
const glyph = (detail: string, state: QuickJob['state'] = 'done') => {
  const markup = renderToStaticMarkup(
    createElement(JobCards, {
      jobs: [job(detail, state)],
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
    }),
  );
  const [, classes = '', drawn = ''] =
    /<svg [^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/svg>/.exec(markup) ?? [];
  return { classes, drawn };
};

const drawnOf = (icon: typeof Check) =>
  /<svg[^>]*>([\s\S]*?)<\/svg>/.exec(
    renderToStaticMarkup(createElement(icon, {})),
  )?.[1] ?? '';

describe('a run’s note that warns', () => {
  test('says pictures or pages were left out or skipped', () => {
    for (const note of [
      'Saved as report.pdf (2 MB). Some pictures were left out to keep the file small.',
      'Saved as report.pdf (2 MB). Its pictures couldn’t be brought in, so they were left out.',
      'Saved as scan.txt (4 KB). 1 page couldn’t be drawn to be read, so it was left out.',
      'Saved as photos.zip (12 MB). 2 files were skipped, as they couldn’t be read.',
      `${REASON}\nSaved as report.pdf (2 MB). Some pictures were left out to keep the file small.`,
      'Nothing needed saving. 3 pages were skipped.',
      // Convert PDF's words for pictures it couldn't keep.
      'Saved as report.docx (2 MB). The pictures of 3 pages couldn’t be kept, so only their text is there.',
      'Saved as report.docx (2 MB). The picture of 1 page couldn’t be kept, so only its text is there.',
      // A chosen format's own note doesn't hide a warning said beside it.
      'Saved as report.md (4 KB). Page design isn’t kept: headers, footers, columns and exact fonts are left out. Some pictures were left out to keep the file small.',
      `Saved as sales.csv (2 KB). ${SHEET_WORDS.valuesOnly} ${SHEET_WORDS.macros}`,
    ]) {
      assert.equal(noteWarns(note), true, note);
    }
  });

  test('never for a name that holds the words, or a plain note', () => {
    for (const note of [
      'Saved as clip.mov (4.2 MB).',
      'Saved as skipped intro.mov (4.2 MB).',
      'Saved as left out takes.mov (4.2 MB, 75% smaller).',
      'Saved as a.mov, skipped.mov (2 files, 1 MB).',
      // No size: the whole line is names.
      'Saved as skipped.mov.',
      'Its pictures are in the folder “skipped_files” beside it.',
      `${REASON}\nSaved as report.pdf (2 MB).`,
      'All saved: 3 files, 1 MB.',
      // Plain text is what the person chose: what it leaves out is no
      // warning, wherever its note is said.
      'Saved as notes.txt (4 KB). Saved as plain text: formatting and pictures are left out.',
      'Saved as plain text: formatting and pictures are left out.',
      `${REASON}\nSaved as notes.txt (4 KB). Saved as plain text: formatting and pictures are left out.`,
      // The notes said with every result in a format the person chose:
      // a PDF's text alone, a spreadsheet's values alone, and a laid-out
      // document whose words now flow. Warning on each would mean every
      // such card warned.
      'Saved as report.md (4 KB). Only the PDF’s text was kept: pictures, and where things sat on its pages, were left out.',
      `Saved as sales.csv (2 KB). ${SHEET_WORDS.valuesOnly}`,
      'Saved as report.md (4 KB). Page design isn’t kept: headers, footers, columns and exact fonts are left out.',
      'Saved as couldn’t be kept.txt (4 KB).',
      '',
    ]) {
      assert.equal(noteWarns(note), false, note);
    }
  });
});

describe('the card of a run whose note warns', () => {
  test('shows a warning in its own colour, not the tick or a failure’s red', () => {
    const warned = glyph(
      'Saved as report.pdf (2 MB). Some pictures were left out to keep the file small.',
    );
    assert.equal(warned.drawn, drawnOf(CircleAlert));
    assert.match(warned.classes, /\btext-launcher-warning\b/);
    assert.doesNotMatch(warned.classes, /\btext-launcher-(?:done|error)\b/);
  });

  test('keeps the tick for a plain note, and the red for a failure', () => {
    const plain = glyph('Saved as report.pdf (2 MB).');
    assert.equal(plain.drawn, drawnOf(Check));
    assert.match(plain.classes, /\btext-launcher-done\b/);
    // A failed run is a failure, whatever its note says.
    const failed = glyph('report.docx: 2 pages were skipped.', 'failed');
    assert.equal(failed.drawn, drawnOf(CircleAlert));
    assert.match(failed.classes, /\btext-launcher-error\b/);
  });
});
