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
import { documentNoteLines } from '../../tools/documents/convert-document/fit';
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
    assert.match(markup, /truncate text-\[12px\] text-brand-text">Failed</);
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

describe('a run waiting on a step it can’t count', () => {
  // As the core words Extract Text's wait for macOS to get its text
  // recognition ready, the first time in a while.
  const GETTING_READY = 'Getting text recognition ready…';
  const mac = { kind: 'macos' } as EngineOffer;
  const words = cardWords({ runningNote }, mac);

  test('says what the core says it is doing, in place of how long it takes', () => {
    for (const input of ['scan.pdf', 'photo.heic']) {
      assert.deepEqual(
        cardLines({ status: 'running', input, step: GETTING_READY }, words),
        ['Getting text recognition ready…'],
        input,
      );
    }
    // Without a tool's words of its own, as on any card.
    assert.deepEqual(
      cardLines({ status: 'running', input: 'a.png', step: GETTING_READY }),
      [GETTING_READY],
    );
  });

  test('says what it did before once the step has passed', () => {
    const running = { status: 'running' as const, input: 'scan.pdf' };
    assert.deepEqual(cardLines(running, words), [TAKES_A_WHILE]);
    for (const step of ['', '  ', undefined]) {
      assert.deepEqual(cardLines({ ...running, step }, words), [TAKES_A_WHILE]);
    }
  });

  test('is never said once the run has ended', () => {
    for (const status of ['queued', 'done', 'cancelled'] as const) {
      assert.deepEqual(
        cardLines({ status, input: 'scan.pdf', step: GETTING_READY }, words),
        [],
        status,
      );
    }
    assert.deepEqual(
      cardLines(
        {
          status: 'failed',
          input: 'scan.pdf',
          error: 'It couldn’t be read.',
          step: GETTING_READY,
        },
        words,
      ),
      ['It couldn’t be read.'],
    );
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
  const recording = {
    status: 'done' as const,
    input: 'Recording.m4a',
    outputs: ['Recording.txt'],
    savedTo: 'download-folder' as const,
  };
  const rest = 'Some words may be wrong.';
  /** Each core note alone, and with more after it, as the core joins them;
   *  and a note that says nothing of where. */
  const cases = [
    ...folderNotes.flatMap(([savedWhy, note]) => [
      { savedWhy, note, kept: undefined },
      { savedWhy, note: `${note} ${rest}`, kept: rest },
    ]),
    { savedWhy: 'unwritable' as const, note: rest, kept: rest },
  ];
  const lineOf = (savedWhy: string) =>
    savedCardLine({ ...recording, savedWhy: savedWhy as 'capture' });
  /** The words of the elements in `markup` that hold `words` and are cut
   *  short to one line. */
  const cutShort = (markup: string, words: RegExp) =>
    [...markup.matchAll(/<(p|span)([^>]*)>([^<]*)</g)].filter(
      ([, , attributes, text]) =>
        /truncate/.test(attributes) && words.test(text),
    );

  test('the generic card: its line says it, once, heard with its button', () => {
    // As the review found it: a recording's transcript, in the captures
    // folder, whose note says where it went.
    for (const { savedWhy, note, kept } of cases) {
      const job = { ...recording, savedWhy, note };
      const line = lineOf(savedWhy);
      assert.ok(line, savedWhy);
      const markup = renderToStaticMarkup(
        createElement(ResultCard, {
          icon: FileIcon,
          title: 'Recording.txt',
          details: 'TXT',
          note: cardLines(job),
          saved: savedCardLine(job),
          action: { label: 'Show in Finder', run: () => {} },
          onMenu: () => {},
        }),
      );
      assert.match(
        describedBy(markup, /<button[^>]*data-result-action[^>]*>/) ?? '',
        /Download Folder/,
      );
      assert.equal(markup.split('Download Folder').length - 1, 1, note);
      assert.ok(markup.includes(line), note);
      assert.doesNotMatch(markup, /Saved in the Download Folder/);
      if (kept) assert.ok(markup.includes(kept), note);
      assert.deepEqual(cardLines(job), kept ? [kept] : [], note);
    }
  });

  test('the text card: said in full, never cut short, and heard', () => {
    for (const { savedWhy, note, kept } of cases) {
      const job = { ...recording, savedWhy, note };
      // Its details and note as the run's card gives them (see JobCard):
      // the note in lines of its own, not on the line under its name.
      const details = 'TXT · 4 KB';
      const markup = renderToStaticMarkup(
        createElement(TextResult, {
          title: 'Recording.txt',
          details,
          text: { kind: 'plain', text: 'Hello.' },
          saved: savedCardLine(job),
          note: cardLines(job),
        }),
      );
      // Some element not cut short holds where it went.
      assert.ok(
        [...markup.matchAll(/<(p|span)([^>]*)>([^<]*)</g)].some(
          ([, , attributes, text]) =>
            !/truncate/.test(attributes) && /Download Folder/.test(text),
        ),
        note,
      );
      assert.deepEqual(cutShort(markup, /Download Folder/), [], note);
      assert.equal(markup.split('Download Folder').length - 1, 1, note);
      assert.match(
        describedBy(markup, /<div role="group"[^>]*>/) ?? '',
        /Download Folder/,
      );
      // The rest of its note is said once, whole, at the card's foot.
      assert.equal(markup.includes(rest), kept !== undefined, note);
      assert.deepEqual(cutShort(markup, new RegExp(escape(rest))), [], note);
    }
  });

  test('the sound player: said in full, never cut short, and heard', () => {
    for (const { savedWhy, note, kept } of cases) {
      const job = { ...recording, outputs: ['Recording.m4a'], savedWhy, note };
      // Its details as the run's card gives them (see AudioResult).
      const details = ['M4A', cardNote(job)].filter(Boolean).join(' · ');
      const markup = renderToStaticMarkup(
        createElement(AudioPlayer, {
          file: { id: 'job-1' } as PlayerFile,
          title: 'Recording.m4a',
          details,
          saved: savedCardLine(job),
        }),
      );
      assert.deepEqual(cutShort(markup, /Download Folder/), [], note);
      assert.equal(markup.split('Download Folder').length - 1, 1, note);
      assert.match(
        describedBy(markup, /<button[^>]*aria-label="Play"[^>]*>/) ?? '',
        /Download Folder/,
      );
      assert.equal(details.includes(rest), kept !== undefined, note);
    }
  });

  describe('a run that made nothing', () => {
    // Already as small as it gets, in a folder Offlane can't write: nothing
    // went to the Download Folder, so no card says it did.
    const none = (note: string) => ({
      ...recording,
      outputs: [],
      savedWhy: 'unwritable' as const,
      note: `${note} Already as small as it gets.`,
    });

    test('its note says only why nothing was made', () => {
      for (const [, note] of folderNotes) {
        const job = none(note);
        assert.equal(savedCardLine(job), null);
        assert.equal(cardNote(job), 'Already as small as it gets.');
        assert.deepEqual(cardLines(job), ['Already as small as it gets.']);
      }
    });

    test('on each card, as the run’s card gives it', () => {
      for (const [, note] of folderNotes) {
        const job = none(note);
        const cards = [
          // The input's card (see JobCard), with the note across it.
          createElement(ResultCard, {
            icon: FileIcon,
            title: job.input,
            details: 'Done',
            note: cardLines(job),
            saved: savedCardLine(job),
            onMenu: () => {},
          }),
          // The text and sound cards, with the note in their details.
          createElement(TextResult, {
            title: 'Recording.txt',
            details: ['TXT', cardNote(job)].filter(Boolean).join(' · '),
            text: { kind: 'plain', text: 'Hello.' },
            saved: savedCardLine(job),
          }),
          createElement(AudioPlayer, {
            file: { id: 'job-1' } as PlayerFile,
            title: 'Recording.m4a',
            details: ['M4A', cardNote(job)].filter(Boolean).join(' · '),
            saved: savedCardLine(job),
          }),
        ];
        for (const card of cards) {
          const markup = renderToStaticMarkup(card);
          assert.doesNotMatch(markup, /Download Folder/, note);
          assert.match(markup, /Already as small as it gets\./, note);
        }
      }
    });
  });
});

describe('every button of a result saved away is described by why', () => {
  const line = 'Saved in your Download Folder: a link has no folder.';

  test('the text card’s Copy, Read Aloud, Open, Show in Finder and menu', () => {
    const markup = renderToStaticMarkup(
      createElement(TextResult, {
        title: 'talk.txt',
        details: 'TXT',
        text: { kind: 'plain', text: 'Hello.' },
        saved: line,
        onOpen: () => {},
        onReveal: () => {},
        onReadAloud: async () => null,
        onMenu: () => {},
      }),
    );
    for (const name of ['Copy', 'Read Aloud', 'Open', 'Show in']) {
      const tag = new RegExp(`<button[^>]*>${name}`).exec(markup)?.[0];
      assert.ok(tag, name);
      assert.equal(describedBy(markup, new RegExp(escape(tag))), line, name);
    }
    assert.equal(
      describedBy(markup, /<button[^>]*data-result-menu[^>]*>/),
      line,
    );
  });

  test('the sound player’s Play and menu', () => {
    const markup = renderToStaticMarkup(
      createElement(AudioPlayer, {
        file: { id: 'job-1' } as PlayerFile,
        title: 'talk.m4a',
        details: 'M4A',
        saved: line,
        onMenu: () => {},
      }),
    );
    assert.equal(
      describedBy(markup, /<button[^>]*aria-label="Play"[^>]*>/),
      line,
    );
    assert.equal(
      describedBy(markup, /<button[^>]*data-result-menu[^>]*>/),
      line,
    );
  });

  test('none of them described without a line', () => {
    const markup = renderToStaticMarkup(
      createElement(TextResult, {
        title: 'talk.txt',
        details: 'TXT',
        text: { kind: 'plain', text: 'Hello.' },
        onOpen: () => {},
        onReveal: () => {},
        onMenu: () => {},
      }),
    );
    assert.doesNotMatch(markup, /aria-describedby/);
  });
});

describe('a text result’s note', () => {
  // Convert Document's note on a Markdown file made from a Word document
  // with a picture: two sentences on different things.
  const design =
    'Page design isn’t kept: headers, footers, columns and exact fonts are left out.';
  const pictures = 'Its pictures are in the folder “lookpic_files” beside it.';
  const job = {
    status: 'done' as const,
    input: 'lookpic.docx',
    note: `${design} ${pictures}`,
  };
  const words = cardWords({ noteLines: documentNoteLines }, null);
  const markup = renderToStaticMarkup(
    createElement(TextResult, {
      title: 'lookpic.md',
      details: 'MD · 486 B',
      text: { kind: 'markdown', text: '# Look' },
      note: cardLines(job, words),
    }),
  );
  /** The elements of `markup` that hold exactly `line`. */
  const holding = (line: string) =>
    [...markup.matchAll(/<(p|span)([^>]*)>([^<]*)</g)].filter(
      ([, , , text]) => text === line,
    );

  test('shows each sentence whole, a paragraph of its own', () => {
    for (const line of [design, pictures]) {
      const found = holding(line);
      assert.equal(found.length, 1, line);
      assert.equal(found[0][1], 'p', line);
      assert.doesNotMatch(found[0][2], /truncate/, line);
    }
    // In the order the core said them.
    assert.ok(markup.indexOf(design) < markup.indexOf(pictures));
  });

  test('leaves the line under its name to what the file is', () => {
    assert.ok(markup.includes('>MD · 486 B<'));
    assert.doesNotMatch(markup, /486 B · /);
  });

  test('says nothing more without one', () => {
    const plain = renderToStaticMarkup(
      createElement(TextResult, {
        title: 'lookpic.md',
        details: 'MD · 486 B',
        text: { kind: 'markdown', text: '# Look' },
        note: [],
      }),
    );
    assert.doesNotMatch(plain, /Page design|pictures are/);
  });
});

/** `text` as a regular expression matches it, literally. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
