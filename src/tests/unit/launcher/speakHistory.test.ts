import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DAY, type Day } from 'offlane-core/shared/launcher/clock';
import {
  SPOKEN_QUERY_MAX,
  type SpeakStats,
  type SpokenEntry,
} from 'offlane-core/shared/launcher/speakHistory';
import {
  BARS_HEIGHT,
  BARS_WIDTH,
  dayBars,
  entryNote,
  historyRequest,
  nextBefore,
  removeRequest,
  spokenFor,
  statsNote,
  totalText,
  wordsText,
} from '../../../shared/launcher/speakHistory';

const entry = (over: Partial<SpokenEntry> = {}): SpokenEntry => ({
  id: 7,
  text: 'Send the invoice on Friday',
  app: { bundleId: 'com.apple.mail', name: 'Mail' },
  at: 0,
  ms: 2_400,
  words: 5,
  engine: 'macOS',
  ...over,
});

describe('what the page asks of the history', () => {
  test('nothing asks for the newest page', () => {
    assert.deepEqual(historyRequest(undefined, undefined), {});
    assert.deepEqual(historyRequest(null, null), {});
  });

  test('a start and a search are kept, the search trimmed', () => {
    assert.deepEqual(historyRequest(12, '  invoice  '), {
      before: 12,
      query: 'invoice',
    });
  });

  test('a search of only spaces is left out', () => {
    assert.deepEqual(historyRequest(undefined, '   '), {});
  });

  test('the longest search is allowed, and one longer refused', () => {
    const longest = 'a'.repeat(SPOKEN_QUERY_MAX);
    assert.deepEqual(historyRequest(undefined, longest), { query: longest });
    assert.throws(() => historyRequest(undefined, `${longest}a`));
  });

  test('a start that isn’t an entry’s id is refused', () => {
    for (const before of [0, -1, 1.5, Number.NaN, Infinity, '3', {}, [3]]) {
      assert.throws(() => historyRequest(before, undefined), String(before));
    }
  });

  test('a search that isn’t text is refused', () => {
    for (const query of [3, true, {}, ['a']]) {
      assert.throws(() => historyRequest(undefined, query), String(query));
    }
  });
});

describe('what the page asks to delete', () => {
  test('an entry’s id is kept', () => {
    assert.deepEqual(removeRequest(3), { id: 3 });
  });

  test('anything else is refused', () => {
    for (const id of [undefined, null, 0, -2, 2.5, '3', { id: 3 }]) {
      assert.throws(() => removeRequest(id), String(id));
    }
  });
});

describe('the next page', () => {
  test('starts before the oldest shown', () => {
    assert.equal(nextBefore([entry({ id: 9 }), entry({ id: 4 })]), 4);
  });

  test('has nowhere to start while none is shown', () => {
    assert.equal(nextBefore([]), undefined);
  });
});

describe('the words drawn', () => {
  test('words are counted as one or many, with thousands marked', () => {
    assert.equal(wordsText(1), '1 word');
    assert.equal(wordsText(0), '0 words');
    assert.equal(wordsText(1204), '1,204 words');
  });

  test('how long someone spoke', () => {
    assert.equal(spokenFor(0), '0 s');
    assert.equal(spokenFor(8_200), '8 s');
    assert.equal(spokenFor(4 * 60_000), '4 min');
    assert.equal(spokenFor(60 * 60_000), '1 h');
    assert.equal(spokenFor(125 * 60_000), '2 h 5 min');
    // A clock put back says nothing was spoken, never less.
    assert.equal(spokenFor(-5_000), '0 s');
  });

  test('a total says nothing yet until something was said', () => {
    assert.equal(totalText({ words: 0, goes: 0, ms: 0 }), 'Nothing yet');
    assert.equal(
      totalText({ words: 5, goes: 1, ms: 2_000 }),
      '5 words, once, 2 s',
    );
    assert.equal(
      totalText({ words: 120, goes: 6, ms: 120_000 }),
      '120 words, 6 times, 2 min',
    );
  });

  test('the statistics name the pace only once there is one', () => {
    const none = { words: 0, goes: 0, ms: 0 };
    const some = { words: 300, goes: 3, ms: 120_000 };
    const stats: SpeakStats = {
      today: some,
      week: some,
      all: some,
      days: [],
      perMinute: 150,
    };
    assert.equal(
      statsNote(stats),
      'Today: 300 words, 3 times, 2 min. Last 7 days: 300 words, 3 times, 2 min. In all: 300 words, 3 times, 2 min. 150 words a minute.',
    );
    assert.equal(
      statsNote({
        today: none,
        week: none,
        all: none,
        days: [],
        perMinute: null,
      }),
      'Today: Nothing yet. Last 7 days: Nothing yet. In all: Nothing yet.',
    );
  });

  test('an entry names its app only where it is known', () => {
    assert.equal(entryNote(entry()), 'in Mail, 5 words, 2 s, macOS');
    assert.equal(
      entryNote(entry({ app: null, words: 1, engine: 'Whisper Base' })),
      '1 word, 2 s, Whisper Base',
    );
  });
});

describe('the bars of words spoken each day', () => {
  const days = (words: number[]): { day: Day; words: number }[] =>
    words.map((count, at) => ({ day: at * DAY, words: count }));

  test('the most spoken day fills the height, and the rest in proportion', () => {
    const bars = dayBars(days([0, 50, 100]));
    assert.deepEqual(
      bars.map(({ height }) => height),
      [0, BARS_HEIGHT / 2, BARS_HEIGHT],
    );
    // Each stands on the bottom.
    for (const bar of bars) assert.equal(bar.y + bar.height, BARS_HEIGHT);
  });

  test('a day with a few words is still seen beside a busy one', () => {
    const [few] = dayBars(days([1, 100_000]));
    assert.ok(few.height >= 2);
  });

  test('they fill the width, the oldest on the left, with room between', () => {
    const bars = dayBars(days(Array.from({ length: 30 }, () => 1)));
    assert.equal(bars.length, 30);
    assert.equal(bars[0].x, 0);
    const last = bars[29];
    assert.ok(last.x + last.width <= BARS_WIDTH);
    assert.ok(last.x + last.width > BARS_WIDTH - 3);
    assert.ok(bars[1].x > bars[0].x + bars[0].width);
  });

  test('nothing spoken leaves them all flat, and no days no bars', () => {
    assert.ok(dayBars(days([0, 0, 0])).every(({ height }) => height === 0));
    assert.deepEqual(dayBars([]), []);
  });

  test('each keeps its day and words, for its label', () => {
    const [bar] = dayBars([{ day: 5 * DAY, words: 12 }]);
    assert.equal(bar.day, 5 * DAY);
    assert.equal(bar.words, 12);
  });
});
