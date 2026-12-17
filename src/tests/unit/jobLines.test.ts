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
  savedCardLine,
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
import { describedBy } from './describedBy';
import { TextResult } from '../../renderer/toolkit/TextResult';
import { AudioPlayer } from '../../renderer/toolkit/AudioPlayer';
import type { PlayerFile } from '../../renderer/toolkit/PlayerModal';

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

describe('a result card saved away from its original', () => {
  const line =
    'Saved in your Download Folder: the original is in a temporary folder.';
  const card = (saved?: string | null) =>
    renderToStaticMarkup(
      createElement(ResultCard, {
        icon: FileIcon,
        title: 'scan.pdf',
        details: 'PDF · 1 MB',
        saved,
        action: { label: 'Show in Finder', run: () => {} },
        onMenu: () => {},
      }),
    );

  test('says where and why under it, wrapping, in small grey words', () => {
    const markup = card(line);
    const at = markup.indexOf(line);
    assert.ok(at > 0);
    const tag = markup.slice(markup.lastIndexOf('<', at), at);
    assert.match(tag, /^<p /);
    assert.match(tag, /text-\[12px\]/);
    assert.match(tag, /text-ink-soft/);
    assert.doesNotMatch(tag, /truncate/);
  });

  test('is heard with its buttons, where a run’s end puts the focus', () => {
    const markup = card(line);
    assert.equal(
      describedBy(markup, /<button[^>]*data-result-action[^>]*>/),
      line,
    );
    assert.equal(
      describedBy(markup, /<button[^>]*data-result-menu[^>]*>/),
      line,
    );
  });

  test('adds nothing without a line: beside it, or by the setting', () => {
    for (const saved of [undefined, null, '']) {
      const markup = card(saved);
      assert.doesNotMatch(markup, /Saved in your/);
      assert.doesNotMatch(markup, /aria-describedby/);
      // No empty strip across the card's foot either.
      assert.doesNotMatch(markup, /border-t/);
    }
  });
});

describe('a text or sound result saved away from its original', () => {
  const line = 'Saved in your Download Folder: a link has no folder.';

  test('a text’s card says it, and is heard with it', () => {
    const markup = (saved?: string) =>
      renderToStaticMarkup(
        createElement(TextResult, {
          title: 'talk.srt',
          details: 'SRT · 2 KB',
          text: { kind: 'srt', text: '' },
          saved,
        }),
      );
    assert.match(
      markup(line),
      new RegExp(
        `<p id="[^"]+" class="text-\\[12px\\] text-ink-soft">${line}</p>`,
      ),
    );
    assert.equal(describedBy(markup(line), /<div role="group"[^>]*>/), line);
    assert.equal(
      describedBy(markup(line), /<button[^>]*data-result-action[^>]*>/),
      line,
    );
    assert.doesNotMatch(markup(), /Saved in your|aria-describedby/);
  });

  test('a sound’s player says it, and is heard with it', () => {
    const markup = (saved?: string) =>
      renderToStaticMarkup(
        createElement(AudioPlayer, {
          file: { id: 'job-1' } as PlayerFile,
          title: 'talk.m4a',
          details: 'M4A',
          saved,
        }),
      );
    assert.match(
      markup(line),
      new RegExp(
        `<p id="[^"]+" class="text-\\[12px\\] text-ink-soft">${line}</p>`,
      ),
    );
    assert.equal(describedBy(markup(line), /<div role="group"[^>]*>/), line);
    assert.equal(
      describedBy(markup(line), /<button[^>]*aria-label="Play"[^>]*>/),
      line,
    );
    assert.doesNotMatch(markup(), /Saved in your|aria-describedby/);
  });
});

describe('why a run’s card says its result was saved away', () => {
  const away = {
    status: 'done' as const,
    outputs: ['scan-small.pdf'],
    savedTo: 'download-folder' as const,
    savedWhy: 'pasted' as const,
  };

  test('says it of a run that saved a file', () => {
    assert.equal(
      savedCardLine(away),
      'Saved in your Download Folder: the original is in a temporary folder.',
    );
  });

  test('says nothing of a run that saved no file', () => {
    // Done with nothing made, as a PDF already as small as it gets: the
    // core still says where it would have gone, but nothing went there.
    assert.equal(savedCardLine({ ...away, outputs: [] }), null);
  });

  test('says nothing beside the original, or by the setting', () => {
    assert.equal(savedCardLine({ ...away, savedTo: 'beside' }), null);
    assert.equal(savedCardLine({ ...away, savedWhy: 'setting' }), null);
  });
});

/** The core's notes on a run it saved in the Download Folder instead of
 *  beside its original, each of which says where and why itself. */
const folderNotes = [
  [
    'unwritable',
    'Saved in the Download Folder, as Offlane can’t save beside the original.',
  ],
  [
    'split',
    'Saved in the Download Folder, as its files are in different folders.',
  ],
  [
    'capture',
    'Saved in the Download Folder, so it isn’t deleted with the original.',
  ],
] as const;

describe('a run whose note already says where it was saved', () => {
  const unwritable = {
    status: 'done' as const,
    input: 'Report.pdf',
    outputs: ['Report.docx'],
    savedTo: 'download-folder' as const,
  };

  test('its card says it once, in the note, with no line of its own', () => {
    for (const [savedWhy, note] of folderNotes) {
      const job = { ...unwritable, savedWhy, note };
      assert.equal(savedCardLine(job), null, savedWhy);
      const markup = renderToStaticMarkup(
        createElement(ResultCard, {
          icon: FileIcon,
          title: 'Report.docx',
          details: 'DOCX',
          note: cardLines(job),
          saved: savedCardLine(job),
          onMenu: () => {},
        }),
      );
      assert.equal(markup.split('Download Folder').length - 1, 1, savedWhy);
      assert.match(markup, new RegExp(note));
      assert.doesNotMatch(markup, /Saved in your/);
    }
    // Said in the middle of a longer note too.
    assert.equal(
      savedCardLine({
        ...unwritable,
        savedWhy: 'unwritable',
        note: `Some fonts were swapped. ${folderNotes[0][1]}`,
      }),
      null,
    );
  });

  test('a note that doesn’t say where keeps the line', () => {
    const job = {
      ...unwritable,
      savedWhy: 'unwritable' as const,
      note: 'Any fonts the converter doesn’t have are swapped for similar ones.',
    };
    const line =
      'Saved in your Download Folder: Offlane can’t save in that folder.';
    assert.equal(savedCardLine(job), line);
    const markup = renderToStaticMarkup(
      createElement(ResultCard, {
        icon: FileIcon,
        title: 'Report.docx',
        details: 'DOCX',
        note: cardLines(job),
        saved: savedCardLine(job),
        onMenu: () => {},
      }),
    );
    assert.match(markup, new RegExp(line));
    assert.match(markup, /fonts the converter/);
  });
});
