// The words a person selects on a page in the Viewer: where each clear word
// is laid over the picture, what copying a selection gives (from words the
// real engine read, a word broken at a line's end among them), and what a
// page says when its text can't be selected.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// The type check reaches the stories through these, though a test can't
// draw them.
import type {} from '../../../../scripts/pdf-bench/stories/viewer-scan';
import type {} from '../../../../scripts/pdf-bench/stories/viewer-text';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import { loadEngine, openPdf } from '../../../main/pdf/worker/engine';
import { pageText } from '../../../main/pdf/worker/text';
import type { Box, PageText, Word } from 'offlane-core/shared/pdf/text';
import {
  COPY_LIMITED,
  ONLY_PICTURE,
  copiedText,
  pressNote,
  selectedWords,
  type WordPlace,
  wordPlace,
} from '../../../shared/pdf/textLayer';
import type { Turn } from 'offlane-core/shared/pdf/types';
import * as made from './documents';

/** The words on page `index` of `bytes`, as the worker reads them. */
async function wordsOf(bytes: Uint8Array, index = 0): Promise<PageText> {
  const document = await openPdf(bytes);
  try {
    return await pageText(document, index);
  } finally {
    document.destroy();
  }
}

/** One A4 page of Helvetica lines drawn by `content`. */
async function drawn(content: string): Promise<Uint8Array> {
  const engine = await loadEngine();
  const pdf = new engine.PDFDocument();
  const font = pdf.addObject({
    Type: 'Font',
    Subtype: 'Type1',
    BaseFont: 'Helvetica',
    Encoding: 'WinAnsiEncoding',
  });
  const resources = pdf.addObject({ Font: { F1: font } });
  pdf.insertPage(-1, pdf.addPage([0, 0, 595, 842], 0, resources, content));
  return pdf.saveToBuffer({}).asUint8Array().slice();
}

/** Two blocks: "an exam-" / "ple of it", then, apart, "Next part". */
const twoBlocks = `BT /F1 24 Tf 72 700 Td (an exam-) Tj 0 -30 Td (ple of it) Tj ET
BT /F1 24 Tf 72 400 Td (Next part) Tj ET`;

/** The box a laid word covers once turned, in CSS pixels, when it measures
 *  `measured` at a font size of 1: its corners turned about its start. */
function covered(place: WordPlace, measured: number): Box {
  const length = measured * place.size * place.stretch;
  const angle = (place.turn * Math.PI) / 180;
  const [cos, sin] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
  const corners = [
    [0, 0],
    [length, 0],
    [0, place.size],
    [length, place.size],
  ].map(([x, y]) => [
    place.left + x * cos - y * sin,
    place.top + x * sin + y * cos,
  ]);
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return [left, top, Math.max(...xs) - left, Math.max(...ys) - top];
}

const near = (a: Box, b: Box, what: string) =>
  a.forEach((n, i) =>
    assert.ok(Math.abs(n - b[i]) < 0.01, `${what}: ${a} is not ${b}`),
  );

const word = (text: string, line: number, block = 0, hyphen = false): Word => ({
  text,
  box: [0, 0, 10, 10],
  line,
  block,
  hyphen,
});

describe('where a clear word is laid', () => {
  test('in the page’s place, scaled, as tall as its box', () => {
    const place = wordPlace([72, 100, 50, 20], 1.5, 0.5);
    assert.equal(place.left, 108);
    assert.equal(place.top, 150);
    assert.equal(place.size, 30);
    // 0.5 × 30 = 15 pixels as measured; the box is 75 pixels wide.
    assert.equal(place.stretch, 5);
  });

  test('stretched to cover its box at every zoom', () => {
    for (const scale of [0.25, 0.5, 1, 1.75, 4]) {
      const place = wordPlace([10, 20, 60, 12], scale, 0.4);
      const across = 0.4 * place.size * place.stretch;
      assert.ok(Math.abs(across - 60 * scale) < 0.01, String(scale));
    }
  });

  test('covers its box at every turn of the page and every zoom', () => {
    const box: Box = [100, 200, 30, 80];
    for (const turn of [0, 90, 180, 270] as Turn[]) {
      for (const scale of [0.25, 1, 2.5, 4]) {
        const place = wordPlace(box, scale, 0.6, turn);
        assert.equal(place.turn, turn);
        near(
          covered(place, 0.6),
          [box[0] * scale, box[1] * scale, box[2] * scale, box[3] * scale],
          `turned ${turn} at ${scale}`,
        );
      }
    }
  });

  test('a page turned by its file: each word covers where it is seen', async () => {
    const bytes = await made.turned();
    for (const [index, turn] of made.turns.entries()) {
      const page = await wordsOf(bytes, index);
      assert.ok(page.words.length > 0, `page ${index}`);
      for (const one of page.words) {
        const measured = 0.55 * one.text.length;
        const place = wordPlace(one.box, 1.5, measured, turn);
        near(
          covered(place, measured),
          one.box.map((n) => n * 1.5) as unknown as Box,
          `${one.text} turned ${turn}`,
        );
        // The line runs the long way of a word's box, down the page when
        // the page is turned a quarter. A single figure is taller than wide
        // either way.
        const quarter = turn === 90 || turn === 270;
        if (one.text.length < 3) continue;
        assert.ok(
          quarter ? one.box[3] > one.box[2] : one.box[2] > one.box[3],
          `${one.text} turned ${turn}`,
        );
      }
    }
  });

  test('a word larger than its page is no taller than the page', () => {
    const place = wordPlace([0, 0, 50, 1e9], 4, 0.5, 0, 3368);
    assert.equal(place.size, 3368);
    assert.ok(Number.isFinite(place.stretch));
    assert.equal(wordPlace([0, 0, 50, 20], 1, 0.5, 0, 3368).size, 20);
  });

  test('a word that can’t be measured is not stretched', () => {
    assert.equal(wordPlace([0, 0, 50, 20], 1, 0).stretch, 1);
    assert.equal(wordPlace([0, 0, 50, 20], 1, NaN).stretch, 1);
    assert.equal(wordPlace([0, 0, 50, 0], 1, 0.5).stretch, 1);
  });

  test('a font far from the printed one is stretched within bounds', () => {
    assert.equal(wordPlace([0, 0, 10_000, 10], 1, 0.01).stretch, 20);
    assert.equal(wordPlace([0, 0, 0.001, 10], 1, 1).stretch, 0.05);
  });

  test('a real page’s words lie within it', async () => {
    const page = await wordsOf(await made.text(3), 1);
    assert.ok(page.words.length > 0);
    for (const one of page.words) {
      const place = wordPlace(one.box, 2, 0.5);
      assert.ok(place.left >= 0 && place.left < 595 * 2);
      assert.ok(place.top >= 0 && place.top < 842 * 2);
      assert.ok(place.size > 0);
    }
  });
});

describe('what copying gives', () => {
  test('the whole page: a broken word made whole, blocks on lines', async () => {
    const page = await wordsOf(await drawn(twoBlocks));
    assert.deepEqual(
      page.words.map((one) => one.text),
      ['an', 'exam-', 'ple', 'of', 'it', 'Next', 'part'],
    );
    const last = page.words.length - 1;
    const text = copiedText([
      {
        words: page.words,
        from: { word: 0, offset: 0 },
        to: { word: last, offset: page.words[last].text.length },
      },
    ]);
    assert.equal(text, 'an example of it\nNext part');
  });

  test('part of a word at each end', async () => {
    const { words } = await wordsOf(await drawn(twoBlocks));
    // From "xam-" to "o" of "of".
    assert.equal(
      copiedText([
        { words, from: { word: 1, offset: 1 }, to: { word: 3, offset: 1 } },
      ]),
      'xample o',
    );
  });

  test('a selection ending on a line-end hyphen keeps it', async () => {
    const { words } = await wordsOf(await drawn(twoBlocks));
    assert.equal(
      copiedText([
        { words, from: { word: 0, offset: 0 }, to: { word: 1, offset: 5 } },
      ]),
      'an exam-',
    );
    // Cut before the hyphen: nothing joins it, and no hyphen is there.
    assert.equal(
      copiedText([
        { words, from: { word: 1, offset: 0 }, to: { word: 1, offset: 4 } },
      ]),
      'exam',
    );
  });

  test('pages each on lines of their own, in order', () => {
    const one = [word('Last', 0), word('line', 0)];
    const two = [word('First', 0), word('words', 0)];
    assert.equal(
      copiedText([
        {
          words: one,
          from: { word: 1, offset: 0 },
          to: { word: 1, offset: 4 },
        },
        {
          words: two,
          from: { word: 0, offset: 0 },
          to: { word: 0, offset: 5 },
        },
      ]),
      'line\nFirst',
    );
  });

  test('nothing taken gives nothing', () => {
    const words = [word('Alone', 0)];
    assert.equal(
      copiedText([
        { words, from: { word: 0, offset: 2 }, to: { word: 0, offset: 2 } },
      ]),
      '',
    );
    assert.equal(
      copiedText([
        { words: [], from: { word: 0, offset: 0 }, to: { word: 0, offset: 0 } },
      ]),
      '',
    );
    // A start after its end takes nothing.
    assert.deepEqual(
      selectedWords({
        words: [word('a', 0), word('b', 0)],
        from: { word: 1, offset: 0 },
        to: { word: 0, offset: 1 },
      }),
      [],
    );
  });

  test('points past the words are kept within them', () => {
    const words = [word('one', 0), word('two', 1)];
    assert.equal(
      copiedText([
        {
          words,
          from: { word: -5, offset: -1 },
          to: { word: 99, offset: 99 },
        },
      ]),
      'one two',
    );
    assert.equal(
      copiedText([
        {
          words,
          from: { word: NaN, offset: NaN },
          to: { word: Infinity, offset: 2.7 },
        },
      ]),
      'one tw',
    );
  });

  test('words written right to left are copied as read', () => {
    const words = [word('שלום', 0), word('עולם', 0)];
    assert.equal(
      copiedText([
        { words, from: { word: 0, offset: 0 }, to: { word: 1, offset: 4 } },
      ]),
      'שלום עולם',
    );
  });

  test('copying is quick on a page of many words', () => {
    const words = Array.from({ length: 50_000 }, (_, i) =>
      word(`w${i}`, Math.floor(i / 10), Math.floor(i / 100)),
    );
    let best = Infinity;
    for (let k = 0; k < 5; k++) {
      const start = performance.now();
      copiedText([
        {
          words,
          from: { word: 0, offset: 0 },
          to: { word: 49_999, offset: 6 },
        },
      ]);
      best = Math.min(best, performance.now() - start);
    }
    assert.ok(best < 200, `${best} ms`);
  });
});

describe('what pressing on a page says', () => {
  test('a PDF that limits copying says so, whatever its page holds', async () => {
    const page = await wordsOf(await made.text(1));
    assert.equal(pressNote(page, true), COPY_LIMITED);
    assert.equal(pressNote(null, true), COPY_LIMITED);
  });

  test('a scan with no words read says it is a picture', async () => {
    const scan = await wordsOf(await made.scan(1));
    assert.equal(scan.scanned, true);
    assert.equal(pressNote(scan, false), ONLY_PICTURE);
    // With words read from it, they can be selected.
    assert.equal(pressNote({ ...scan, words: [word('Read', 0)] }, false), null);
  });

  test('a page of text, or one not read yet, says nothing', async () => {
    assert.equal(pressNote(await wordsOf(await made.text(1)), false), null);
    assert.equal(pressNote(null, false), null);
    const blank = await wordsOf(await made.blankPages(), made.blankAt[0]);
    assert.equal(pressNote(blank, false), null);
  });
});

describe('the bench', () => {
  test('the stories of selected text and of a scan build', async () => {
    for (const story of ['viewer-text', 'viewer-scan']) {
      const built = await buildStory(story);
      assert.ok(built.has('story.js'), story);
    }
  });
});
