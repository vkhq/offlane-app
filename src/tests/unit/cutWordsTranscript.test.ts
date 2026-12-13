// Cut by Words' transcript as it renders: a two-hour talk draws no more
// words than a short one, only those in view; struck words stay there to
// read; it is a grid VoiceOver can move through; and what shows before the
// words are read (Hear the Words, the hearing with Cancel, the core's
// refusal in its own words) is drawn in the theme's colours and usable by
// keyboard.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  noEdits,
  strikeWords,
  fixWord,
} from 'offlane-core/shared/media/wordEdits';
import type { TimedWord } from 'offlane-core/shared/text/words';
import { rowsInView, wrapRows } from '../../shared/cutWordsPage';
import {
  ROW_HEIGHT,
  Transcript,
  type TranscriptProps,
  WORD_GAP,
} from '../../tools/video/cut-by-words/Transcript';
import { WordsWaiting } from '../../renderer/cutWords/Waiting';
import { fitsNarrowest, keyboardReady, themeOnly } from './recipes/markup';

/** `count` words of a talk, each half a second with a tenth between. */
const talk = (count: number): TimedWord[] =>
  Array.from({ length: count }, (_, i) => ({
    text: ['so', 'the', 'recording', 'and', 'then'][i % 5],
    start: i * 0.6,
    end: i * 0.6 + 0.5,
  }));

/** The view the editor draws, 420 px tall, as the transcript is laid out
 *  at 600 px wide and scrolled to `top`. */
function draw(words: TimedWord[], top: number, more = {}): string {
  const widths = words.map((word) => word.text.length * 8 + 4);
  const starts = wrapRows(words, widths, 600, WORD_GAP);
  const props: TranscriptProps = {
    id: 'transcript',
    words,
    edits: noEdits(),
    starts,
    shown: rowsInView(top, 420, ROW_HEIGHT, starts.length),
    unspaced: false,
    choice: null,
    saying: null,
    found: [],
    current: null,
    locked: false,
    ...more,
  };
  return renderToStaticMarkup(createElement(Transcript, props));
}

const cells = (html: string) => html.match(/role="gridcell"/g)?.length ?? 0;
const rowsDrawn = (html: string) => html.match(/role="row"/g)?.length ?? 0;

describe('the transcript', () => {
  test('a two-hour talk draws only the words in view', () => {
    const short = draw(talk(2000), 0);
    const long = talk(20_000);
    const atStart = draw(long, 0);
    const inMiddle = draw(long, 28 * 1000);
    const atEnd = draw(long, 28 * 1e6);
    // 15 rows in view, and a few either side.
    for (const html of [atStart, inMiddle, atEnd]) {
      assert.ok(rowsDrawn(html) <= 15 + 2 * 6 + 1, `${rowsDrawn(html)} rows`);
      assert.ok(cells(html) < 400, `${cells(html)} words drawn`);
    }
    assert.equal(cells(atStart), cells(short));
    assert.ok(cells(inMiddle) > 0 && rowsDrawn(atEnd) > 15);
    // The rows drawn are the ones scrolled to.
    assert.match(inMiddle, /aria-rowindex="1001"/);
    assert.doesNotMatch(inMiddle, /aria-rowindex="1"/);
    assert.match(atEnd, /recording|then|and|so|the/);
  });

  test('says how many rows there are for VoiceOver', () => {
    const html = draw(talk(20_000), 0);
    assert.match(html, /role="grid"/);
    assert.match(html, /aria-multiselectable="true"/);
    assert.match(html, /aria-label="Transcript"/);
    assert.match(html, /aria-rowcount="\d{3,}"/);
  });

  test('struck words stay to read, crossed through, and say so', () => {
    const words = talk(30);
    let edits = strikeWords(noEdits(), 30, 2, 3);
    edits = fixWord(edits, words, 5, 'Then');
    const html = draw(words, 0, {
      edits,
      choice: { anchor: 2, focus: 3 },
      saying: 7,
    });
    assert.match(html, /aria-label="recording, struck out"[^>]*>recording</);
    assert.match(html, /aria-label="and, struck out"[^>]*line-through/);
    assert.match(html, /aria-label="Then, put right"/);
    assert.match(
      html,
      /id="transcript-w2"[^>]*aria-selected="true"|aria-selected="true"[^>]*id="transcript-w2"/,
    );
    assert.match(html, /aria-activedescendant="transcript-w3"/);
    assert.match(html, /aria-current="time"/);
  });

  test('in the theme’s colours, usable by keyboard, at 940 px', () => {
    const html = draw(talk(500), 0, {
      edits: strikeWords(noEdits(), 500, 1, 4),
      found: [{ from: 6, to: 7 }],
      current: 0,
      saying: 9,
    });
    themeOnly(html);
    keyboardReady(html);
    fitsNarrowest(html);
    assert.match(html, /tabindex="0"/);
  });
});

describe('before the words are read', () => {
  const draw = (loaded: Parameters<typeof WordsWaiting>[0]['loaded']) =>
    renderToStaticMarkup(
      createElement(WordsWaiting, {
        loaded,
        now: 65_000,
        onHear: () => {},
        onCancel: () => {},
        onTryAgain: () => {},
      }),
    );

  test('none kept: Hear the Words, and nothing heard until it is pressed', () => {
    const html = draw({ kind: 'none' });
    assert.match(html, />Hear the Words</);
    assert.doesNotMatch(html, /Hearing/);
  });

  test('hearing: how long it has taken, progress and Cancel', () => {
    const html = draw({ kind: 'hearing', since: 0, ticket: 't' });
    assert.match(html, /Hearing the words… 1:05/);
    assert.match(html, /<progress[^>]*aria-label="Hearing the words"/);
    assert.match(html, />Cancel</);
    assert.match(html, /motion-reduce:animate-none/);
  });

  test('every refusal of the core’s is shown in its own words', () => {
    for (const said of [
      'FFmpeg isn’t installed yet.',
      'No speech engine is ready to hear it yet.',
      'No words could be heard in this file.',
      'That file is no longer available.',
    ]) {
      const html = draw({ kind: 'failed', message: said, heard: true });
      assert.ok(html.includes(said), said);
      assert.match(html, /role="alert"/);
      assert.match(html, />Try Again</);
    }
  });

  test('each in the theme’s colours, usable by keyboard', () => {
    for (const loaded of [
      { kind: 'reading' },
      { kind: 'none' },
      { kind: 'hearing', since: 0, ticket: 't' },
      { kind: 'failed', message: 'No', heard: false },
    ] as const) {
      const html = draw(loaded);
      themeOnly(html);
      keyboardReady(html);
    }
  });
});
