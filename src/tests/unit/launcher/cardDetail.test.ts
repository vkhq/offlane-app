// The lines under a run's title on its launcher card: each line the core
// broke its note into on its own, and a long saved name cut in the middle
// so the size after it stays in view. Drawn to markup, as the page would
// draw the card before any effect runs.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  type QuickJob,
  sizesSaid,
} from 'offlane-core/shared/launcher/quickJobs';
import { savedAwayLine } from 'offlane-core/shared/saveTargets';
import { JobCards } from '../../../renderer/launcher/JobCards';
import {
  CARD_NAME_LETTERS,
  detailLines,
  middleCut,
  savedName,
  shortNames,
} from '../../../shared/launcher/cardDetail';

const LONG =
  'Quarterly report for the board meeting with every appendix and the final reviewed figures-v3.pdf';
const SHORT = 'notes.pdf';

/** Where and why, as the core says it of a folder Offlane can't save in. */
const REASON =
  savedAwayLine({
    savedTo: 'download-folder',
    savedWhy: 'unwritable',
  }) ?? '';

/** The size of a compressed file, as the core says it. */
const SIZES = sizesSaid([{ inputSize: 244_000_000, outputSize: 61_000_000 }], {
  smaller: true,
});

/** A finished run's note as the core puts it together. */
const noteOf = (name: string, unwritable: boolean) => {
  const saved = `Saved as ${name} (${SIZES}).`;
  return unwritable ? `${REASON}\n${saved}` : saved;
};

const jobOf = (detail: string, state: QuickJob['state'] = 'done') =>
  ({
    id: 'job-1',
    toolId: 'compress-pdf',
    label: 'report.pdf',
    title: 'Compressed report.pdf',
    detail,
    state,
    progress: state === 'running' ? 40 : null,
    made: state === 'done' ? 1 : 0,
    endedAt: 0,
  }) satisfies QuickJob;

const draw = (job: QuickJob) =>
  renderToStaticMarkup(
    createElement(JobCards, {
      jobs: [job],
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
    }),
  );

/** Each of the card's note lines: its classes and what is drawn in it. */
const linesOf = (markup: string) =>
  [
    ...markup.matchAll(
      /<p class="([^"]*\btext-launcher-small\b[^"]*)">(.*?)<\/p>/g,
    ),
  ].map(([, classes = '', inner = '']) => ({ classes, inner }));

describe('a run’s note in lines', () => {
  test('the core’s wording is what is checked here', () => {
    assert.equal(
      REASON,
      'Saved in your Download Folder: Offlane can’t save in that folder.',
    );
    assert.equal(SIZES, '61 MB, 75% smaller');
  });

  test('the reason is a line of its own, then what was saved', () => {
    assert.deepEqual(detailLines(noteOf(SHORT, true)), [
      REASON,
      `Saved as ${SHORT} (${SIZES}).`,
    ]);
  });

  test('one line stays one, and blank lines and spaces about them go', () => {
    assert.deepEqual(detailLines(noteOf(SHORT, false)), [
      `Saved as ${SHORT} (${SIZES}).`,
    ]);
    assert.deepEqual(detailLines('  45%\r\n\n  It can take a few minutes. '), [
      '45%',
      'It can take a few minutes.',
    ]);
    assert.deepEqual(detailLines(''), []);
    assert.deepEqual(detailLines('\n \n'), []);
  });

  test('each sentence on a line of its own, never wrapped mid-sentence', () => {
    // Two sentences the core put on one line: each its own line, as the
    // reason and what was saved are.
    assert.deepEqual(
      detailLines(
        'Saved as look-three-test.txt (110 bytes) in the Download Folder. Saved as plain text, as Markdown has no other kind.',
      ),
      [
        'Saved as look-three-test.txt (110 bytes) in the Download Folder.',
        'Saved as plain text, as Markdown has no other kind.',
      ],
    );
    assert.deepEqual(detailLines(`${REASON} Saved as ${SHORT} (${SIZES}).`), [
      REASON,
      `Saved as ${SHORT} (${SIZES}).`,
    ]);
    // A name with a sentence's end in it stays whole, up to its size.
    assert.deepEqual(
      detailLines('Saved as Dr. Who. Part 2.mov (61 MB). It took a while.'),
      ['Saved as Dr. Who. Part 2.mov (61 MB).', 'It took a while.'],
    );
    // A name in quotes, as the folder beside a Markdown result, stays
    // whole whatever stops are in it.
    assert.deepEqual(
      detailLines(
        'Saved as Dr. Who.md (81 bytes). Its pictures are in the folder “Dr. Who_files” beside it. Its pictures are kept.',
      ),
      [
        'Saved as Dr. Who.md (81 bytes).',
        'Its pictures are in the folder “Dr. Who_files” beside it.',
        'Its pictures are kept.',
      ],
    );
    // No capital after the stop: one sentence, as in "1.2 GB" or "v2. b".
    assert.deepEqual(detailLines('Saved as a.b (1.2 GB) in e.g. here.'), [
      'Saved as a.b (1.2 GB) in e.g. here.',
    ]);
  });

  test('a note far too long for the card is drawn only in part', () => {
    const lines = detailLines('line\n'.repeat(50));
    assert.equal(lines.length, 6);
    assert.equal(detailLines('One. '.repeat(50)).length, 6);
    const [only] = detailLines('x'.repeat(100_000));
    assert.equal(only?.length, 2000);
  });
});

describe('a long saved name, cut in the middle', () => {
  test('as the held file’s chip cuts one: its start, then its end', () => {
    const cut = middleCut(LONG);
    // A space before the cut goes, so it may be a letter shorter.
    assert.ok(Array.from(cut).length <= CARD_NAME_LETTERS);
    assert.ok(Array.from(cut).length >= CARD_NAME_LETTERS - 1);
    assert.ok(cut.startsWith('Quarterly report for'));
    assert.ok(cut.endsWith('…s-v3.pdf'), cut);
    assert.equal(middleCut(SHORT), SHORT);
    assert.equal(middleCut('x'.repeat(CARD_NAME_LETTERS)), 'x'.repeat(40));
  });

  test('a name with no extension keeps its last letters', () => {
    const cut = middleCut('a'.repeat(60) + 'WXYZ');
    assert.equal(Array.from(cut).length, CARD_NAME_LETTERS);
    assert.ok(cut.endsWith('…WXYZ'));
  });

  test('letters made of two halves are never split', () => {
    const cut = middleCut('📄'.repeat(60) + '.pdf');
    assert.equal(Array.from(cut).length, CARD_NAME_LETTERS);
    assert.ok(cut.isWellFormed());
  });

  test('the size and how much smaller stay after it', () => {
    const line = `Saved as ${LONG} (${SIZES}).`;
    assert.equal(shortNames(line), `Saved as ${middleCut(LONG)} (${SIZES}).`);
    assert.ok(shortNames(line).length < line.length);
  });

  test('a short name, or a line with no size, is left as it is', () => {
    const short = `Saved as ${SHORT} (${SIZES}).`;
    assert.equal(shortNames(short), short);
    assert.equal(shortNames(`Saved as ${LONG}.`), `Saved as ${LONG}.`);
    assert.equal(shortNames(REASON), REASON);
  });

  test('a size in the name itself is not taken for the size after it', () => {
    for (const name of [
      `Lecture recording (720 MB) ${LONG}`,
      `${LONG.slice(0, -4)} (720 MB).pdf`,
    ]) {
      const line = `Saved as ${name} (${SIZES}).`;
      assert.equal(shortNames(line), `Saved as ${middleCut(name)} (${SIZES}).`);
      const away = `Saved as ${name} (${SIZES}) in the Download Folder.`;
      assert.equal(
        shortNames(away),
        `Saved as ${middleCut(name)} (${SIZES}) in the Download Folder.`,
      );
    }
  });

  test('every size the core says marks where the names end', () => {
    for (const ran of [
      [{ outputSize: 1 }],
      [{ outputSize: 999 }],
      [{ outputSize: 1_234_567 }],
      [{ outputSize: 5_000_000_000 }],
      [{ outputSize: 2_000 }, { outputSize: 3_000 }],
    ]) {
      const sizes = sizesSaid(ran);
      if (sizes === null) assert.fail('each size is known');
      const line = `Saved as ${LONG} (${sizes}) in the Download Folder.`;
      assert.equal(
        shortNames(line),
        `Saved as ${middleCut(LONG)} (${sizes}) in the Download Folder.`,
        sizes,
      );
    }
  });
});

describe('the lines on a run’s card', () => {
  test('folder read-only: the reason on its own line, then “Saved as …”', () => {
    const lines = linesOf(draw(jobOf(noteOf(SHORT, true))));
    assert.deepEqual(
      lines.map(({ inner }) => inner),
      [
        'Saved in your Download Folder: Offlane can’t save in that folder.',
        'Saved as notes.pdf (61 MB, 75% smaller).',
      ],
    );
    for (const { classes } of lines) {
      // Wrapped whole, never cut short.
      assert.doesNotMatch(classes, /\bline-clamp-\d\b|\btruncate\b/);
      assert.match(classes, /\bbreak-words\b/);
      assert.match(classes, /\btext-launcher-soft\b/);
    }
  });

  test('folder writable: a short name is one line, whole', () => {
    const lines = linesOf(draw(jobOf(noteOf(SHORT, false))));
    assert.deepEqual(
      lines.map(({ inner }) => inner),
      ['Saved as notes.pdf (61 MB, 75% smaller).'],
    );
  });

  for (const unwritable of [false, true]) {
    test(`a very long name is cut, and its size shown (folder ${unwritable ? 'read-only' : 'writable'})`, () => {
      const markup = draw(jobOf(noteOf(LONG, unwritable)));
      const lines = linesOf(markup);
      assert.equal(lines.length, unwritable ? 2 : 1);
      const saved = lines.at(-1)?.inner ?? '';
      // Shown cut, but read whole.
      assert.ok(
        saved.includes(
          `<span aria-hidden="true">Saved as ${middleCut(LONG)} (61 MB, 75% smaller).</span>`,
        ),
        saved,
      );
      assert.ok(
        saved.includes(
          `<span class="sr-only">Saved as ${LONG} (61 MB, 75% smaller).</span>`,
        ),
        saved,
      );
      // Hovering the note shows it whole too.
      assert.ok(markup.includes(`title="${noteOf(LONG, unwritable)}"`));
    });
  }

  test('a failed run’s lines are in its colour', () => {
    const lines = linesOf(draw(jobOf('report.pdf: It is damaged.', 'failed')));
    assert.equal(lines.length, 1);
    assert.match(lines[0]?.classes ?? '', /\btext-launcher-error-soft\b/);
  });

  test('a run under way says how far it is, and that it can take a while, on lines of their own', () => {
    const lines = linesOf(
      draw(jobOf('40%\nThis can take a few minutes.', 'running')),
    );
    assert.deepEqual(
      lines.map(({ inner }) => inner),
      ['40%', 'This can take a few minutes.'],
    );
  });
});

describe('a Markdown result’s card', () => {
  // As the core says it of a document made into Markdown in the Download
  // Folder: where it was saved, then what the conversion couldn't keep.
  const saved = 'Saved as look-big (2).md (81 bytes) in the Download Folder.';
  const design =
    'Page design isn’t kept: headers, footers, columns and exact fonts are left out.';
  const pictures =
    'Its pictures are in the folder “look-big (2)_files” beside it.';
  const lost = `${design} ${pictures}`;
  const job: QuickJob = {
    ...jobOf(`${saved}\n${lost}`),
    toolId: 'convert-document',
    label: 'look-big.docx',
    title: 'Converted look-big.docx',
  };

  test('shows its note whole, each sentence on a line of its own', () => {
    const lines = linesOf(draw(job));
    assert.deepEqual(
      lines.map(({ inner }) => inner),
      [saved, design, pictures],
    );
    for (const { classes } of lines) {
      assert.doesNotMatch(classes, /\bline-clamp-\d\b|\btruncate\b/);
      assert.match(classes, /\bbreak-words\b/);
    }
  });
});

describe('a long stack of run cards', () => {
  test('keeps each card its own height, and scrolls', () => {
    // Runs under way, as their cards are never folded away.
    const jobs = Array.from({ length: 7 }, (_, index) => ({
      ...jobOf(`${index * 10}%\nThis can take a few minutes.`, 'running'),
      id: `job-${index}`,
    }));
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs,
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    const cards = [
      ...markup.matchAll(/<div data-job="[^"]+" class="([^"]*)"/g),
    ];
    assert.equal(cards.length, 7);
    // A card whose overflow is hidden may shrink in the stack, below its
    // lines, unless it is told not to.
    for (const [, classes = ''] of cards) {
      assert.match(classes, /\bshrink-0\b/);
      assert.match(classes, /\boverflow-hidden\b/);
    }
    // The stack scrolls past its height rather than squeezing them.
    assert.match(
      markup,
      /<div id="launcher-jobs" role="region" aria-label="Jobs" class="[^"]*\bmax-h-launcher-jobs\b[^"]*\boverflow-y-auto\b/,
    );
  });
});

describe('the one name a run saved', () => {
  test('is read from its note, whatever is in the name', () => {
    assert.equal(
      savedName('Saved as look-pic-rotated (3).png (4.2 MB).'),
      'look-pic-rotated (3).png',
    );
    assert.equal(savedName('Saved as Dr. Who.mov (61 MB).'), 'Dr. Who.mov');
    assert.equal(
      savedName('Saved as clip.mov (61 MB, 75% smaller).'),
      'clip.mov',
    );
    // With where and why on a line before it, and after its size.
    assert.equal(savedName(`${REASON}\nSaved as ${SHORT} (2 MB).`), SHORT);
    assert.equal(
      savedName(
        'Saved as clip.mov (18 KB) in the Download Folder, so it isn’t deleted with the original.',
      ),
      'clip.mov',
    );
  });

  test('is none where the note names several, no size, or nothing saved', () => {
    assert.equal(savedName('Saved as a.png, b.png (2 files, 1 MB).'), null);
    assert.equal(savedName('Saved as clip.mov.'), null);
    assert.equal(savedName('All saved: 3 files, 1 MB.'), null);
    assert.equal(savedName(''), null);
  });
});
