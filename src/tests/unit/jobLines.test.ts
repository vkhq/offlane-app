// What a run's card says of it: how it is going under its name, and, in
// full across the card, the core's note or why it failed.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  cardLines,
  cardNote,
  cardWords,
  statusLine,
} from '../../renderer/toolkit/jobLines';
import { convertNoteLines } from '../../shared/pdf/convertNotes';
import {
  TAKES_A_WHILE,
  runningNote,
} from '../../tools/text/extract-text/running';
import type { EngineOffer } from 'offlane-core/shared/engines';
import { ResultCard } from '../../renderer/toolkit/ResultCard';
import { File as FileIcon } from '../../renderer/components/icons';

const reason =
  'long-scan-20.pdf is a scan: its pages are pictures with no text, so converting it would give pictures and no words. Make a searchable copy with Extract Text’s Searchable PDF first, then convert that.';

describe('a run’s card', () => {
  test('says how a run is going under its name', () => {
    assert.equal(statusLine({ status: 'queued', progress: null }), 'Waiting');
    assert.equal(
      statusLine({ status: 'running', progress: null }),
      'Starting…',
    );
    assert.equal(statusLine({ status: 'running', progress: 42.7 }), '42%');
    assert.equal(
      statusLine({ status: 'cancelled', progress: null }),
      'Cancelled',
    );
  });

  test('gives a failed run’s reason in full, not on the line under its name', () => {
    const failed = { status: 'failed' as const, progress: null, error: reason };
    assert.equal(statusLine(failed), 'Failed');
    assert.equal(cardNote(failed), reason);
    // With no reason, the line says it failed and there is no note.
    assert.equal(cardNote({ status: 'failed', error: '  ' }), undefined);
    assert.equal(cardNote({ status: 'failed' }), undefined);
  });

  test('gives the core’s note once done, and nothing while under way', () => {
    assert.equal(
      cardNote({ status: 'done', note: 'Saved as PDF/A-2b.' }),
      'Saved as PDF/A-2b.',
    );
    assert.equal(cardNote({ status: 'done' }), undefined);
    // An error kept from before isn't shown on a run that went on.
    assert.equal(cardNote({ status: 'running', error: reason }), undefined);
  });

  test('wraps the reason across the card’s width, never cut to a line', () => {
    const failed = { status: 'failed' as const, progress: null, error: reason };
    const markup = renderToStaticMarkup(
      createElement(ResultCard, {
        icon: FileIcon,
        title: 'long-scan-20.pdf',
        details: statusLine(failed),
        note: cardNote(failed),
        failed: true,
        onMenu: () => {},
      }),
    );
    // The reason is a paragraph of its own, which wraps, and not on the
    // line that is cut short with "…".
    const at = markup.indexOf('long-scan-20.pdf is a scan');
    assert.ok(at > 0);
    const tag = markup.slice(markup.lastIndexOf('<', at), at);
    assert.match(tag, /^<p /);
    assert.doesNotMatch(tag, /truncate/);
    assert.match(markup, /truncate text-\[12px\] text-brand">Failed</);
  });
});

describe('what a tool adds to its runs’ cards', () => {
  const scansNote =
    'Some pages were scans with a text layer, so the document was built from their text; their layout isn’t kept. Pages may break in other places than in the PDF.';
  const mac = { kind: 'macos' } as EngineOffer;
  const downloaded = { kind: 'download' } as EngineOffer;

  test('a done run’s note is in its tool’s lines, each a paragraph', () => {
    const job = { status: 'done' as const, note: scansNote, input: 'a.pdf' };
    const lines = cardLines(
      job,
      cardWords({ noteLines: convertNoteLines }, null),
    );
    assert.deepEqual(lines, [
      'Some pages were scans with a text layer, so the document was built from their text; their layout isn’t kept.',
      'Pages may break in other places than in the PDF.',
    ]);
    const markup = renderToStaticMarkup(
      createElement(ResultCard, {
        icon: FileIcon,
        title: 'a.docx',
        details: 'DOCX',
        note: lines,
        onMenu: () => {},
      }),
    );
    // Two paragraphs, not one sentence run on into the other.
    assert.match(markup, /isn’t kept\.<\/p><p [^>]*>Pages may break/);
    // A tool without lines says the note as one paragraph, as before.
    assert.deepEqual(cardLines(job), [scansNote]);
    // Lines that would blank the note aren't used.
    assert.deepEqual(cardLines(job, { lines: () => ['', ' '] }), [scansNote]);
  });

  test('a failed run’s reason is never split', () => {
    const failed = {
      status: 'failed' as const,
      error: scansNote,
      input: 'a.pdf',
    };
    assert.deepEqual(cardLines(failed, { lines: convertNoteLines }), [
      scansNote,
    ]);
  });

  test('a run under way says what its tool says of a long one', () => {
    const words = cardWords({ runningNote }, mac);
    const running = { status: 'running' as const, input: 'scan.pdf' };
    assert.deepEqual(cardLines(running, words), [TAKES_A_WHILE]);
    // Not before it starts, nor once it has ended without a note.
    assert.deepEqual(cardLines({ ...running, status: 'queued' }, words), []);
    assert.deepEqual(cardLines({ ...running, status: 'done' }, words), []);
    // A picture is read in moments, and another engine says nothing.
    assert.deepEqual(cardLines({ ...running, input: 'photo.heic' }, words), []);
    assert.deepEqual(
      cardLines(running, cardWords({ runningNote }, downloaded)),
      [],
    );
    assert.deepEqual(cardLines(running, cardWords({ runningNote }, null)), []);
    // A tool that says nothing adds nothing.
    assert.deepEqual(cardLines(running, cardWords({}, mac)), []);
  });
});

describe('a result card, as VoiceOver reads it', () => {
  const markup = (progress?: number) =>
    renderToStaticMarkup(
      createElement(ResultCard, {
        icon: FileIcon,
        title: 'scan.pdf',
        details: '46%',
        progress,
        onMenu: () => {},
      }),
    );

  test('its menu button names its file', () => {
    assert.match(markup(), /aria-label="More actions for scan\.pdf"/);
    assert.doesNotMatch(markup(), /aria-label="More actions"/);
  });

  test('its progress bar names its file', () => {
    assert.match(markup(46), /<progress aria-label="scan\.pdf"/);
  });
});
