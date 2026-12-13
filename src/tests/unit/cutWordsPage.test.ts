// Cut by Words' page: reading the words a page at a time, laying them out
// in rows and drawing only those in view, choosing words and what Delete
// does to them, the word being said, Find's next and previous, and what
// the tool is given, held back in the core's own words.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MAX_SPANS,
  NOTHING_KEPT,
  NOTHING_STRUCK,
  readCutPlan,
  TOO_MANY_CUTS,
} from 'offlane-core/shared/media/cutWords';
import {
  canUndo,
  findWords,
  isStruck,
  noEdits,
  restoreAll,
  spansToKeep,
  strikeWords,
  undoEdit,
  fixWord,
} from 'offlane-core/shared/media/wordEdits';
import type { TimedWord } from 'offlane-core/shared/text/words';
import type { WordsPage } from '../../shared/cutWords';
import { startOverWords } from '../../renderer/components/tabWork';
import {
  allStruck,
  cutsProblem,
  cutsValue,
  editsFromCuts,
  foundAt,
  foundWords,
  hearingWords,
  moveChoice,
  nextFound,
  OVERSCAN,
  PARAGRAPH_PAUSE,
  readAllWords,
  removesOf,
  rowOf,
  rowsInView,
  rowWords,
  scrollToRow,
  toggleStruck,
  wordAt,
  wordLabel,
  WORDS_MOVED,
  wrapRows,
} from '../../shared/cutWordsPage';

/** `count` words, each half a second with a tenth between. */
const talk = (count: number, text = (i: number) => `word${i}`) =>
  Array.from(
    { length: count },
    (_, i): TimedWord => ({
      text: text(i),
      start: i * 0.6,
      end: i * 0.6 + 0.5,
    }),
  );

/** The pages the core would answer for `words`, `size` words a page. */
function pagesOf(words: TimedWord[], size: number, print = 'abcd1234') {
  return (from: number): WordsPage => {
    const next = from + size < words.length ? from + size : null;
    return {
      language: 'en',
      engine: 'macos',
      source: 'kept',
      print,
      total: words.length,
      from,
      words: words.slice(from, from + size),
      next,
    };
  };
}

describe('reading the words in', () => {
  test('joins every page, in order, from the first', async () => {
    const words = talk(25);
    const asked: number[] = [];
    const page = pagesOf(words, 10);
    const read = await readAllWords(async (from) => {
      asked.push(from);
      return page(from);
    });
    assert.deepEqual(asked, [0, 10, 20]);
    assert.deepEqual(read?.words, words);
    assert.equal(read?.print, 'abcd1234');
    assert.equal(read?.language, 'en');
  });

  test('none at hand is none, and asks no more', async () => {
    let asks = 0;
    const read = await readAllWords(async () => {
      asks += 1;
      return null;
    });
    assert.equal(read, null);
    assert.equal(asks, 1);
  });

  test('pages from other words, or out of place, are refused', async () => {
    const words = talk(20);
    const page = pagesOf(words, 10);
    const other = pagesOf(words, 10, 'ffff0000');
    await assert.rejects(
      readAllWords(async (from) => (from === 0 ? page(0) : other(from))),
      { message: WORDS_MOVED },
    );
    await assert.rejects(
      readAllWords(async (from) =>
        from === 0 ? page(0) : { ...page(from), from: 11 },
      ),
      { message: WORDS_MOVED },
    );
    // Gone between the pages, or a page with nothing in it.
    await assert.rejects(
      readAllWords(async (from) => (from === 0 ? page(0) : null)),
      { message: WORDS_MOVED },
    );
    await assert.rejects(
      readAllWords(async (from) =>
        from === 0 ? page(0) : { ...page(from), words: [] },
      ),
      { message: WORDS_MOVED },
    );
  });

  test('a page that never ends is stopped', async () => {
    const words = talk(10);
    const page = pagesOf(words, 5);
    await assert.rejects(
      readAllWords(async (from) => ({ ...page(from), next: from + 5 })),
      { message: WORDS_MOVED },
    );
  });

  test('the core’s refusal is passed on in its own words', async () => {
    await assert.rejects(
      readAllWords(async () => {
        throw new Error('No speech engine is ready to hear it yet.');
      }),
      { message: 'No speech engine is ready to hear it yet.' },
    );
  });

  test('says how long hearing has taken', () => {
    assert.equal(hearingWords(65.7), 'Hearing the words… 1:05');
    assert.equal(hearingWords(-3), 'Hearing the words… 0:00');
  });
});

describe('the rows', () => {
  test('fill the width, and a long pause starts a row', () => {
    const words = talk(6);
    words[4] = { text: 'later', start: 20, end: 20.5 };
    words[5] = { text: 'on', start: 20.6, end: 21 };
    // Three words of 30 fit in 100 with 5 between.
    const starts = wrapRows(words, Array(6).fill(30), 100, 5);
    assert.deepEqual(starts, [0, 3, 4]);
    assert.ok(words[4].start - words[3].end >= PARAGRAPH_PAUSE);
    assert.deepEqual(rowWords(starts, 0, 6), { from: 0, to: 2 });
    assert.deepEqual(rowWords(starts, 2, 6), { from: 4, to: 5 });
  });

  test('a word wider than a row has a row of its own', () => {
    const starts = wrapRows(talk(3), [30, 500, 30], 100, 5);
    assert.deepEqual(starts, [0, 1, 2]);
  });

  test('no room between words where the language has none', () => {
    assert.deepEqual(wrapRows(talk(4), Array(4).fill(25), 100, 0), [0]);
    assert.deepEqual(wrapRows(talk(4), Array(4).fill(25), 100, 5), [0, 3]);
  });

  test('none for no words', () => {
    assert.deepEqual(wrapRows([], [], 100, 5), []);
    assert.deepEqual(rowsInView(0, 400, 28, 0), { from: 0, to: -1 });
  });

  test('a word is found in its row', () => {
    const starts = [0, 4, 9, 15];
    assert.equal(rowOf(starts, 0), 0);
    assert.equal(rowOf(starts, 8), 1);
    assert.equal(rowOf(starts, 9), 2);
    assert.equal(rowOf(starts, 400), 3);
  });

  test('only the rows in view are drawn, with a few either side', () => {
    // 20,000 rows of 28 px, 420 px tall: 15 in view.
    assert.deepEqual(rowsInView(0, 420, 28, 20_000), {
      from: 0,
      to: 15 + OVERSCAN,
    });
    const middle = rowsInView(28 * 10_000, 420, 28, 20_000);
    assert.equal(middle.from, 10_000 - OVERSCAN);
    assert.equal(middle.to, 10_015 + OVERSCAN);
    assert.ok(middle.to - middle.from + 1 <= 15 + 2 * OVERSCAN + 1);
    assert.deepEqual(rowsInView(28 * 30_000, 420, 28, 20_000), {
      from: 20_000 - 15 - OVERSCAN,
      to: 19_999,
    });
  });

  test('scrolls a row into view only when it is out of it', () => {
    assert.equal(scrollToRow(0, 280, 28, 3), 0);
    assert.equal(scrollToRow(0, 280, 28, 20), 28 * 22 - 280);
    assert.equal(scrollToRow(28 * 50, 280, 28, 10), 28 * 9);
  });
});

describe('choosing words', () => {
  const starts = [0, 4, 8];
  test('the arrows move it, and with Shift it grows', () => {
    let choice = moveChoice(null, 'right', false, starts, 10);
    assert.deepEqual(choice, { anchor: 0, focus: 0 });
    choice = moveChoice(choice, 'right', true, starts, 10);
    choice = moveChoice(choice, 'right', true, starts, 10);
    assert.deepEqual(choice, { anchor: 0, focus: 2 });
    choice = moveChoice(choice, 'down', true, starts, 10);
    assert.deepEqual(choice, { anchor: 0, focus: 6 });
    choice = moveChoice(choice, 'left', false, starts, 10);
    assert.deepEqual(choice, { anchor: 5, focus: 5 });
  });

  test('up and down keep to the rows, and the ends stop it', () => {
    const at = (focus: number) => ({ anchor: focus, focus });
    assert.deepEqual(moveChoice(at(9), 'down', false, starts, 10), at(9));
    assert.deepEqual(moveChoice(at(7), 'down', false, starts, 10), at(9));
    assert.deepEqual(moveChoice(at(1), 'up', false, starts, 10), at(1));
    assert.deepEqual(moveChoice(at(0), 'left', false, starts, 10), at(0));
    assert.deepEqual(moveChoice(at(5), 'rowEnd', false, starts, 10), at(7));
    assert.deepEqual(moveChoice(at(5), 'rowStart', false, starts, 10), at(4));
    assert.deepEqual(moveChoice(at(5), 'last', true, starts, 10), {
      anchor: 5,
      focus: 9,
    });
    assert.equal(moveChoice(null, 'left', false, [], 0), null);
  });

  test('Delete strikes out, and again puts back, one step each', () => {
    let edits = toggleStruck(noEdits(), 10, { anchor: 5, focus: 2 });
    assert.deepEqual(edits.struck, [{ from: 2, to: 5 }]);
    assert.ok(allStruck(edits, 2, 5));
    // Part struck: all of it is struck.
    edits = toggleStruck(edits, 10, { anchor: 4, focus: 7 });
    assert.deepEqual(edits.struck, [{ from: 2, to: 7 }]);
    edits = toggleStruck(edits, 10, { anchor: 3, focus: 4 });
    assert.deepEqual(edits.struck, [
      { from: 2, to: 2 },
      { from: 5, to: 7 },
    ]);
    assert.equal(edits.undo.length, 3);
    edits = undoEdit(edits);
    assert.deepEqual(edits.struck, [{ from: 2, to: 7 }]);
    edits = restoreAll(edits);
    assert.deepEqual(edits.struck, []);
    assert.ok(canUndo(edits));
  });

  test('VoiceOver hears what became of a word', () => {
    assert.equal(wordLabel('hello', false, false), 'hello');
    assert.equal(wordLabel('hello', true, false), 'hello, struck out');
    assert.equal(
      wordLabel('Hallo', true, true),
      'Hallo, put right, struck out',
    );
  });
});

describe('playing', () => {
  const words = talk(5);
  test('marks the word being said, and none between words', () => {
    assert.equal(wordAt(words, 0), 0);
    assert.equal(wordAt(words, 0.45), 0);
    assert.equal(wordAt(words, 0.55), null);
    assert.equal(wordAt(words, 1.3), 2);
    assert.equal(wordAt(words, -1), null);
    assert.equal(wordAt(words, 100), null);
    assert.equal(wordAt([], 1), null);
  });
});

describe('Find', () => {
  const found = [
    { from: 2, to: 3 },
    { from: 10, to: 10 },
    { from: 20, to: 21 },
  ];
  test('goes on from where it is, and round', () => {
    assert.equal(nextFound(found, -1, 1), 0);
    assert.equal(nextFound(found, 2, 1), 1);
    assert.equal(nextFound(found, 20, 1), 0);
    assert.equal(nextFound(found, 10, -1), 0);
    assert.equal(nextFound(found, 2, -1), 2);
    assert.equal(nextFound([], 0, 1), null);
  });

  test('knows which found run a word is in', () => {
    assert.equal(foundAt(found, 3), 0);
    assert.equal(foundAt(found, 10), 1);
    assert.equal(foundAt(found, 11), -1);
    assert.equal(foundAt([], 0), -1);
  });

  test('says how it went', () => {
    assert.equal(foundWords('', found, null), '');
    assert.equal(foundWords('so', [], null), 'Not found');
    assert.equal(foundWords('so', found, null), '3 found');
    assert.equal(foundWords('so', found, 1), '2 of 3');
  });
});

describe('what the tool is given', () => {
  const words = talk(10);
  const length = 6;

  test('nothing while nothing is struck out', () => {
    assert.equal(cutsValue(words, noEdits(), length, 'abcd1234'), '');
    assert.equal(cutsProblem(''), NOTHING_STRUCK);
  });

  test('a plan the tool reads back as it was made', () => {
    let edits = strikeWords(noEdits(), 10, 3, 4);
    edits = fixWord(edits, words, 6, 'Sixth');
    const cuts = cutsValue(words, edits, length, 'abcd1234');
    assert.equal(cutsProblem(cuts), null);
    const read = readCutPlan(cuts, length);
    assert.ok('plan' in read);
    assert.deepEqual(
      read.plan.spans,
      spansToKeep(words, edits, length).map(({ start, end }) => ({
        start: Math.round(start * 1000) / 1000,
        end: Math.round(end * 1000) / 1000,
      })),
    );
    assert.equal(read.plan.fixes.get(6), 'Sixth');
  });

  test('held in the core’s own words when it can’t be cut', () => {
    const all = strikeWords(noEdits(), 10, 0, 9);
    assert.equal(
      cutsProblem(cutsValue(words, all, 5.5, 'abcd1234')),
      NOTHING_KEPT,
    );
    const many = JSON.stringify({
      v: 1,
      spans: Array.from({ length: MAX_SPANS + 1 }, (_, i) => [i, i + 0.5]),
      fixes: [],
      print: 'abcd1234',
    });
    assert.equal(cutsProblem(many), TOO_MANY_CUTS);
    assert.equal(cutsProblem(undefined), NOTHING_STRUCK);
  });

  test('says how much goes', () => {
    const edits = strikeWords(noEdits(), 10, 0, 9);
    assert.equal(removesOf([], 102), 'Removes 1 min 42 s');
    assert.equal(
      removesOf(spansToKeep(words, noEdits(), length), length),
      'Removes nothing',
    );
    assert.equal(removesOf(spansToKeep(words, edits, 60), 60), 'Removes 1 min');
  });

  test('a page opened again shows what its plan cut', () => {
    let edits = strikeWords(noEdits(), 10, 3, 4);
    edits = strikeWords(edits, 10, 9, 9);
    edits = fixWord(edits, words, 6, 'Sixth');
    const cuts = cutsValue(words, edits, length, 'abcd1234');
    const back = editsFromCuts(words, cuts, 'abcd1234');
    assert.deepEqual(back?.struck, edits.struck);
    assert.equal(back?.fixes.get(6), 'Sixth');
    assert.ok(back && isStruck(back, 9) && !isStruck(back, 8));
    // Made on other words, or not one at all.
    assert.equal(editsFromCuts(words, cuts, 'ffff0000'), null);
    assert.equal(editsFromCuts(words, '{', 'abcd1234'), null);
    assert.equal(editsFromCuts(words, '', 'abcd1234'), null);
  });
});

describe('a two-hour talk', () => {
  // 20,000 words, as two hours of speech has.
  const words = talk(20_000, (i) => ['so', 'the', 'recording', 'and'][i % 4]);
  const widths = words.map((word) => word.text.length * 8 + 4);
  /** The fastest of several tries, in ms: the suite runs all at once. */
  const fastest = (work: () => void, tries = 5) => {
    let best = Infinity;
    for (let at = 0; at < tries; at++) {
      const began = performance.now();
      work();
      best = Math.min(best, performance.now() - began);
    }
    return best;
  };

  test('choosing and striking out stay quick', () => {
    const starts = wrapRows(words, widths, 600, 4);
    let edits = noEdits();
    for (let at = 0; at < 200; at++) {
      edits = strikeWords(edits, words.length, at * 90, at * 90 + 3);
    }
    const choose = fastest(() => {
      let choice = moveChoice(null, 'first', false, starts, words.length);
      for (let at = 0; at < 1000; at++) {
        choice = moveChoice(choice, 'down', true, starts, words.length);
      }
    });
    const strike = fastest(() =>
      toggleStruck(edits, words.length, { anchor: 10_000, focus: 10_500 }),
    );
    assert.ok(choose < 50, `${choose} ms to move 1,000 rows`);
    assert.ok(strike < 20, `${strike} ms to strike out`);
  });

  test('laying out and finding stay quick', () => {
    const layout = fastest(() => wrapRows(words, widths, 600, 4));
    const find = fastest(() => findWords(words, noEdits(), 'the record', 'en'));
    assert.ok(layout < 50, `${layout} ms to lay out`);
    assert.ok(find < 200, `${find} ms to find`);
  });
});

describe('leaving with edits unsaved', () => {
  test('Start Over asks first, naming the file, with Keep Editing', () => {
    assert.deepEqual(startOverWords('Talk.mov'), {
      title: 'Start over?',
      body: 'Changes to “Talk.mov” haven’t been saved. Starting over will lose them.',
      confirm: 'Start Over',
      keep: 'Keep Editing',
    });
  });
});
