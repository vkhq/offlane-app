// Cut Silences' page: where playing skips to, the joins the playhead goes
// to, which answer of the core's is kept as the options change, the words
// it shows, and when cutting "um" and "uh" waits for Whisper.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { EngineOffer } from 'offlane-core/shared/engines';
import {
  FILLERS_NEED_WHISPER,
  removesWords,
} from 'offlane-core/shared/media/silences';
import type { PausesView } from '../../shared/silences';
import {
  ASK_AFTER,
  cutAt,
  fillersHeldBy,
  LatestAsk,
  nearbyJoin,
  pauseValues,
  previewWords,
  problemWords,
  SKIP_AHEAD,
  skipFrom,
  type Timers,
} from '../../shared/silencesPage';

const cuts = [
  { start: 0, end: 1.5 },
  { start: 4, end: 6 },
  { start: 9, end: 10 },
];

describe('playing skips what would be cut', () => {
  test('a moment in a cut goes on from its end', () => {
    assert.equal(skipFrom(cuts, 4.5, 20), 6);
    assert.equal(skipFrom(cuts, 0, 20), 1.5);
  });

  test('a moment just before a cut skips it already', () => {
    assert.equal(skipFrom(cuts, 4 - SKIP_AHEAD / 2, 20), 6);
    assert.equal(skipFrom(cuts, 4 - SKIP_AHEAD * 2, 20), null);
  });

  test('a moment between cuts, or at a cut’s end, plays on', () => {
    assert.equal(skipFrom(cuts, 2, 20), null);
    assert.equal(skipFrom(cuts, 6, 20), null);
    assert.equal(skipFrom(cuts, 15, 20), null);
    assert.equal(skipFrom([], 3, 20), null);
  });

  test('a cut that runs to the end stops playing', () => {
    assert.equal(skipFrom(cuts, 9.5, 10), 'end');
  });

  test('finds the cut among many', () => {
    const many = Array.from({ length: 2000 }, (_, index) => ({
      start: index * 3 + 1,
      end: index * 3 + 2,
    }));
    assert.deepEqual(cutAt(many, 1501.5), { start: 1501, end: 1502 });
    assert.equal(cutAt(many, 1502.5), null);
  });
});

describe('the playhead goes to the joins', () => {
  test('to a moment before the next and the previous cut', () => {
    assert.equal(nearbyJoin(cuts, 2, 1), 3);
    assert.equal(nearbyJoin(cuts, 3, 1), 8);
    assert.equal(nearbyJoin(cuts, 8, -1), 3);
    assert.equal(nearbyJoin(cuts, 3, -1), 0);
  });

  test('none past the last or before the first', () => {
    assert.equal(nearbyJoin(cuts, 8, 1), null);
    assert.equal(nearbyJoin(cuts, 0, -1), null);
    assert.equal(nearbyJoin([], 5, 1), null);
  });
});

describe('the options the core is asked with', () => {
  test('numbers, and NaN for one that isn’t, which the core keeps in range', () => {
    assert.deepEqual(pauseValues({ shortest: 0.5, leave: '0.25' }), {
      shortest: 0.5,
      leave: 0.25,
    });
    const { shortest } = pauseValues({ shortest: 'x', leave: 0 });
    assert.ok(Number.isNaN(shortest));
  });
});

/** A clock that runs only when told. */
function fakeClock() {
  let now = 0;
  let next = 0;
  const waiting = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    set: (run, ms) => {
      const id = ++next;
      waiting.set(id, { at: now + ms, run });
      return id;
    },
    clear: (timer) => {
      waiting.delete(timer as number);
    },
  };
  const pass = (ms: number) => {
    now += ms;
    for (const [id, timer] of waiting) {
      if (timer.at <= now) {
        waiting.delete(id);
        timer.run();
      }
    }
  };
  return { timers, pass, waiting: () => waiting.size };
}

/** An ask whose answers are given by the test, in any order. */
function asks() {
  const made: Array<{
    question: number;
    resolve: (answer: string) => void;
    reject: (error: Error) => void;
  }> = [];
  const ask = (question: number) =>
    new Promise<string>((resolve, reject) =>
      made.push({ question, resolve, reject }),
    );
  return { made, ask };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('the core is asked again once the options rest', () => {
  test('a file is asked about at once', () => {
    const clock = fakeClock();
    const { made, ask } = asks();
    const latest = new LatestAsk({
      ask,
      answer: () => {},
      fail: () => {},
      timers: clock.timers,
    });
    latest.want(1, true);
    assert.deepEqual(
      made.map(({ question }) => question),
      [1],
    );
  });

  test('changes asked while the options move are asked once, for the last', () => {
    const clock = fakeClock();
    const { made, ask } = asks();
    const latest = new LatestAsk({
      ask,
      answer: () => {},
      fail: () => {},
      timers: clock.timers,
    });
    latest.want(1);
    clock.pass(ASK_AFTER - 1);
    latest.want(2);
    clock.pass(ASK_AFTER - 1);
    latest.want(3);
    assert.equal(made.length, 0);
    clock.pass(ASK_AFTER);
    assert.deepEqual(
      made.map(({ question }) => question),
      [3],
    );
  });

  test('an older answer never replaces a newer one', async () => {
    const clock = fakeClock();
    const { made, ask } = asks();
    const answers: string[] = [];
    const latest = new LatestAsk({
      ask,
      answer: (answer) => answers.push(answer),
      fail: () => {},
      timers: clock.timers,
    });
    latest.want(1, true);
    latest.want(2, true);
    // The newer comes back first, then the older.
    made[1].resolve('two');
    await settle();
    made[0].resolve('one');
    await settle();
    assert.deepEqual(answers, ['two']);
  });

  test('an answer that comes while a newer ask waits for the options to rest is dropped', async () => {
    const clock = fakeClock();
    const { made, ask } = asks();
    const answers: string[] = [];
    const latest = new LatestAsk({
      ask,
      answer: (answer) => answers.push(answer),
      fail: () => {},
      timers: clock.timers,
    });
    latest.want(1, true);
    latest.want(2);
    made[0].resolve('one');
    await settle();
    assert.deepEqual(answers, []);
    clock.pass(ASK_AFTER);
    made[1].resolve('two');
    await settle();
    assert.deepEqual(answers, ['two']);
  });

  test('only the latest failure is said, and an older one is dropped', async () => {
    const clock = fakeClock();
    const { made, ask } = asks();
    const failures: unknown[] = [];
    const answers: string[] = [];
    const latest = new LatestAsk({
      ask,
      answer: (answer) => answers.push(answer),
      fail: (error) => failures.push(error),
      timers: clock.timers,
    });
    latest.want(1, true);
    latest.want(2, true);
    made[0].reject(new Error('old'));
    await settle();
    assert.deepEqual(failures, []);
    made[1].reject(new Error('new'));
    await settle();
    assert.equal((failures[0] as Error).message, 'new');
    assert.deepEqual(answers, []);
  });

  test('an ask that throws at once is said as a failure', () => {
    const failures: unknown[] = [];
    const latest = new LatestAsk<number, string>({
      ask: () => {
        throw new Error('gone');
      },
      answer: () => {},
      fail: (error) => failures.push(error),
    });
    latest.want(1, true);
    assert.equal((failures[0] as Error).message, 'gone');
  });

  test('once stopped, nothing waits, is asked or is handed on', async () => {
    const clock = fakeClock();
    const { made, ask } = asks();
    const answers: string[] = [];
    const latest = new LatestAsk({
      ask,
      answer: (answer) => answers.push(answer),
      fail: () => {},
      timers: clock.timers,
    });
    latest.want(1, true);
    latest.want(2);
    latest.stop();
    assert.equal(clock.waiting(), 0);
    clock.pass(ASK_AFTER);
    made[0].resolve('one');
    await settle();
    latest.want(3, true);
    assert.equal(made.length, 1);
    assert.deepEqual(answers, []);
  });
});

/** An answer of the core's, with what a test sets. */
const viewOf = (given: Partial<PausesView>): PausesView => ({
  length: 120,
  cuts: [],
  limited: false,
  pauses: 0,
  removed: 0,
  removes: removesWords(given.removed ?? 0),
  noQuiet: false,
  ...given,
});

describe('the words the page shows', () => {
  test('how much would go, in the core’s words, and nothing more', () => {
    const words = previewWords(viewOf({ pauses: 12, removed: 102 }));
    assert.equal(words.removes, 'Removes 1 min 42 s');
    assert.equal(words.note, '');
  });

  test('nothing to cut says why', () => {
    const words = previewWords(viewOf({ removed: 0 }));
    assert.equal(words.removes, 'Removes nothing');
    assert.equal(
      words.note,
      'No pauses long enough were found, so nothing was cut.',
    );
  });

  test('music, or constant noise, says no pauses could be told apart', () => {
    const words = previewWords(viewOf({ noQuiet: true }));
    assert.equal(words.removes, 'Removes nothing');
    assert.equal(
      words.note,
      'No pauses could be told from the sound, so none were cut.',
    );
  });

  test('more pauses than are cut says only the longest are', () => {
    const words = previewWords(
      viewOf({ pauses: 2000, removed: 900, limited: true }),
    );
    assert.equal(words.note, 'Only the 2,000 longest pauses were cut.');
  });

  test('a problem is said in the core’s words, or plainly', () => {
    assert.equal(
      problemWords(new Error('This file has no sound.')),
      'This file has no sound.',
    );
    assert.equal(problemWords('x'), 'The pauses couldn’t be found.');
  });
});

/** A speech engine as main offers it. */
const offer = (id: string, ready: boolean): EngineOffer =>
  ({
    id,
    area: 'speech',
    name: id,
    ready,
    reason: ready
      ? null
      : { code: 'model-not-ready', words: 'Not here', action: null },
  }) as unknown as EngineOffer;

describe('cutting “um” and “uh” waits for Whisper', () => {
  test('not asked for, nothing holds it back', () => {
    assert.equal(fillersHeldBy(false, [offer('macos-speech', true)]), null);
  });

  test('while the engines aren’t known, nothing is said yet', () => {
    assert.equal(fillersHeldBy(true, null), null);
  });

  test('with a Whisper downloaded, it can run', () => {
    assert.equal(
      fillersHeldBy(true, [
        offer('macos-speech', true),
        offer('whisper-small', true),
      ]),
      null,
    );
  });

  test('with none, the core’s words and the Whisper it would use first', () => {
    const held = fillersHeldBy(true, [
      offer('macos-speech', true),
      offer('whisper-small', false),
      offer('whisper-large-v3-turbo', false),
    ]);
    assert.equal(held?.reason.words, FILLERS_NEED_WHISPER);
    assert.equal(held?.reason.action, 'download-language');
    assert.equal(held?.download?.id, 'whisper-large-v3-turbo');
    // The offer as main gave it, not ready.
    assert.equal(held?.download?.ready, false);
  });

  test('macOS’s engine alone never does, and with no Whisper offered it says where to get one', () => {
    const held = fillersHeldBy(true, [offer('macos-speech', true)]);
    assert.equal(held?.reason.words, FILLERS_NEED_WHISPER);
    assert.equal(held?.download, null);
  });
});
