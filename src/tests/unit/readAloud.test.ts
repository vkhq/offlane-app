// Read Aloud as the app draws it: what the menu bar takes of the core's
// line, the words read from a run's text result, and main's message that
// has a result read, refused for any page but the main window's.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { MAX_READ_CHARS } from 'offlane-core/shared/launcher/readAloud';
import { registerReadAloud } from '../../main/readAloudIpc';
import {
  canReadFaster,
  canReadSlower,
  FIRST_PART,
  READ_ALOUD_IPC,
  readingLineOf,
  wordsToRead,
} from '../../shared/launcher/reading';

const LINE = { title: 'The report is in', paused: false, speed: 1 };

describe('the line the menu bar draws while something is read', () => {
  test('is taken as the core says it, with its speed written here', () => {
    assert.deepEqual(readingLineOf({ ...LINE, speedText: 'whatever' }), {
      ...LINE,
      speedText: '1×',
    });
    assert.deepEqual(readingLineOf({ ...LINE, paused: true, speed: 1.75 }), {
      ...LINE,
      paused: true,
      speed: 1.75,
      speedText: '1.75×',
    });
  });

  test('a long title is cut', () => {
    const line = readingLineOf({ ...LINE, title: 'word '.repeat(100) });
    assert.equal(line?.title.length, 200);
  });

  test('anything else is left out', () => {
    for (const raw of [
      null,
      'reading',
      [LINE],
      { ...LINE, title: 3 },
      { ...LINE, paused: 'no' },
      { ...LINE, speed: '1' },
      { ...LINE, speed: Number.NaN },
      { ...LINE, speed: 0.1 },
      { ...LINE, speed: 40 },
    ]) {
      assert.equal(readingLineOf(raw), null, JSON.stringify(raw));
    }
  });

  test('faster and slower, up to either end', () => {
    const at = (speed: number) => readingLineOf({ ...LINE, speed })!;
    assert.equal(canReadFaster(at(1)), true);
    assert.equal(canReadSlower(at(1)), true);
    assert.equal(canReadFaster(at(2)), false);
    assert.equal(canReadSlower(at(0.75)), false);
  });
});

const SRT = `1
00:00:01,000 --> 00:00:02,500
Hello there.

2
00:00:03,000 --> 00:00:04,000
How are you?
`;

describe('the words read from a text result', () => {
  test('plain text as it is', () => {
    assert.deepEqual(wordsToRead({ kind: 'plain', text: 'Hello there.' }), {
      text: 'Hello there.',
      cut: false,
    });
  });

  test('a transcript without its times', () => {
    const { text, cut } = wordsToRead({ kind: 'srt', text: SRT });
    assert.equal(cut, false);
    assert.ok(text.includes('Hello there.') && text.includes('How are you?'));
    assert.ok(!text.includes('-->') && !text.includes('00:00'));
  });

  test('no more than is read at once, cut at a word', () => {
    const { text, cut } = wordsToRead({
      kind: 'plain',
      text: 'many words '.repeat(MAX_READ_CHARS / 5),
    });
    assert.equal(cut, true);
    assert.ok(text.length <= MAX_READ_CHARS);
    assert.ok(text.endsWith('words') || text.endsWith('many'));
  });
});

/** Main's message, with a fake core: what it answers for each method, and
 *  each call made. */
function handler(
  answers: Record<string, (params: Record<string, unknown>) => unknown>,
  mainPage: number | null = 7,
) {
  const calls: [string, unknown][] = [];
  let read:
    | ((page: { id: number }, id: unknown, index: unknown) => unknown)
    | undefined;
  registerReadAloud(
    (channel, fn) => {
      assert.equal(channel, READ_ALOUD_IPC.result);
      read = fn;
    },
    {
      mainPage: () => mainPage,
      call: async (_page, method, params) => {
        calls.push([method, params]);
        const answer = answers[method];
        if (!answer) throw new Error(`Not offered: ${method}`);
        return answer(params as Record<string, unknown>);
      },
    },
  );
  return {
    calls,
    read: async (page: number, id: unknown, index: unknown = 0) =>
      read!({ id: page }, id, index),
  };
}

describe('reading a run’s text result aloud', () => {
  test('main reads the text, and the core reads its words aloud', async () => {
    const { calls, read } = handler({
      'jobs.outputText': () => ({ kind: 'srt', text: SRT }),
      'launcher.readAloud': () => ({ note: null }),
    });
    assert.deepEqual(await read(7, 'job-1', 0), { note: null });
    assert.deepEqual(calls[0], ['jobs.outputText', { id: 'job-1', index: 0 }]);
    assert.equal(calls[1][0], 'launcher.readAloud');
    const { text } = calls[1][1] as { text: string };
    assert.ok(text.includes('Hello there.') && !text.includes('-->'));
  });

  test('a long text is cut here, and the person told', async () => {
    const { calls, read } = handler({
      'jobs.outputText': () => ({
        kind: 'plain',
        text: 'word '.repeat(MAX_READ_CHARS),
      }),
      'launcher.readAloud': () => ({ note: null }),
    });
    assert.deepEqual(await read(7, 'job-1'), { note: FIRST_PART });
    const { text } = calls[1][1] as { text: string };
    // The core refuses more than it reads at once.
    assert.ok(text.length <= MAX_READ_CHARS);
  });

  test('the core’s own note is passed on', async () => {
    const { read } = handler({
      'jobs.outputText': () => ({ kind: 'plain', text: 'Hi' }),
      'launcher.readAloud': () => ({ note: 'Reading in Hindi' }),
    });
    assert.deepEqual(await read(7, 'job-1'), { note: 'Reading in Hindi' });
  });

  test('another page, or none, is refused before anything is read', async () => {
    const answers = {
      'jobs.outputText': () => ({ kind: 'plain', text: 'Hi' }),
      'launcher.readAloud': () => ({ note: null }),
    };
    const other = handler(answers);
    await assert.rejects(other.read(8, 'job-1'), /Forbidden/);
    assert.deepEqual(other.calls, []);
    const none = handler(answers, null);
    await assert.rejects(none.read(7, 'job-1'), /Forbidden/);
    assert.deepEqual(none.calls, []);
  });

  test('a result the core won’t give is not read', async () => {
    const refused = handler({
      'jobs.outputText': () => {
        throw new Error('That result is no longer there.');
      },
      'launcher.readAloud': () => ({ note: null }),
    });
    await assert.rejects(refused.read(7, 'job-1'), /no longer there/);
    assert.deepEqual(
      refused.calls.map(([method]) => method),
      ['jobs.outputText'],
    );
    const odd = handler({
      'jobs.outputText': () => ({ text: 42 }),
      'launcher.readAloud': () => ({ note: null }),
    });
    await assert.rejects(odd.read(7, 'job-1'), /no longer there/);
    assert.deepEqual(
      odd.calls.map(([method]) => method),
      ['jobs.outputText'],
    );
  });

  test('no voice for its language: the core’s reason is the answer', async () => {
    const { read } = handler({
      'jobs.outputText': () => ({ kind: 'plain', text: 'नमस्ते दुनिया' }),
      'launcher.readAloud': () => {
        throw new Error('There’s no Hindi voice on this Mac.');
      },
    });
    await assert.rejects(read(7, 'job-1'), /no Hindi voice/);
  });
});
