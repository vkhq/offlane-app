// SPDX-License-Identifier: GPL-3.0-or-later
// Make Notes, as the app draws it: what the page may ask, what it is told
// of the core's answers, and the words. Then main's channels, driven with
// a fake core: notes being made stop on Cancel and as their page goes, Pad
// opens only a page the core made, a moment plays only in the Recordings
// page, and every refusal comes back in the core's own words.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import {
  MODEL_NOTE,
  NOTES_WORDS,
  RECORDING_REMINDER,
} from 'offlane-core/shared/meetings/notes';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { registerMeetingNotesIpc } from '../../main/meetingNotes';
import {
  addedOf,
  addedWords,
  engineWords,
  MEETING_NOTES_IPC,
  meetingNotesOf,
  makingShare,
  makingWords,
  notesParam,
  notesStateOf,
  onParam,
  padPageOf,
  playParams,
  recordingParam,
  remindedOf,
  remindedWords,
  reminderOf,
  remindParams,
} from '../../shared/meetingNotes';

const RECORDING = '0123abcd-0123-4abc-8def-0123456789ab';
const NOTES_ID = 'a'.repeat(32);
const PAD_PAGE = 'b'.repeat(32);

const point = (id: number, kind: string, text: string, at: number) => ({
  id,
  kind,
  text,
  at,
  lines: [id],
});

const madeNotes = (): Record<string, unknown> => ({
  id: NOTES_ID,
  recording: RECORDING,
  title: 'Weekly',
  made: 1_765_000_000_000,
  engine: 'macOS',
  summary: [point(1, 'summary', 'The launch moves to May.', 12)],
  decisions: [point(2, 'decision', 'Sam owns the launch.', 40)],
  actions: [point(3, 'action', 'Sam sends the draft by Friday.', 75)],
  note: MODEL_NOTE,
  markdown: '# Notes: Weekly\n',
});

describe('what the page may ask', () => {
  test('the switch is a boolean, nothing else', () => {
    assert.deepEqual(onParam(true), { on: true });
    assert.deepEqual(onParam(false), { on: false });
    for (const bad of ['true', 1, null, undefined, {}]) {
      assert.throws(() => onParam(bad), /Invalid request/);
    }
  });

  test('a recording is named by its id alone', () => {
    assert.deepEqual(recordingParam(RECORDING), { recording: RECORDING });
    for (const bad of [
      '/Users/someone/Recordings/a.m4a',
      '../a',
      RECORDING.slice(1),
      `${RECORDING}0`,
      42,
      null,
    ]) {
      assert.throws(() => recordingParam(bad), /Invalid request/);
    }
  });

  test('notes and a point are named by the core’s numbers, in range', () => {
    assert.deepEqual(notesParam(NOTES_ID), { notes: NOTES_ID });
    assert.throws(() => notesParam('A'.repeat(32)), /Invalid request/);
    assert.throws(() => notesParam('a'.repeat(33)), /Invalid request/);
    assert.deepEqual(remindParams(NOTES_ID, 3), { notes: NOTES_ID, point: 3 });
    for (const bad of [0, -1, 1.5, 1001, Number.NaN, '3', null]) {
      assert.throws(() => remindParams(NOTES_ID, bad), /Invalid request/);
    }
    assert.throws(() => remindParams('x', 3), /Invalid request/);
  });

  test('a moment is a recording and a time from its start', () => {
    assert.deepEqual(playParams(RECORDING, 12.5), {
      recording: RECORDING,
      at: 12.5,
    });
    for (const at of [-1, Number.POSITIVE_INFINITY, Number.NaN, 1e8, '12']) {
      assert.throws(() => playParams(RECORDING, at), /Invalid request/);
    }
    assert.throws(() => playParams('nope', 1), /Invalid request/);
  });
});

describe('what the page is told', () => {
  test('notes in the shape asked are kept as they are', () => {
    const notes = meetingNotesOf(madeNotes());
    assert.ok(notes);
    assert.equal(notes.summary[0].text, 'The launch moves to May.');
    assert.equal(notes.decisions[0].at, 40);
    assert.equal(notes.actions[0].id, 3);
    assert.equal(notes.note, MODEL_NOTE);
  });

  test('answers that aren’t notes are refused', () => {
    assert.equal(meetingNotesOf(null), null);
    assert.equal(meetingNotesOf([]), null);
    assert.equal(meetingNotesOf({ ...madeNotes(), id: '../x' }), null);
    assert.equal(meetingNotesOf({ ...madeNotes(), recording: 'x' }), null);
    assert.equal(meetingNotesOf({ ...madeNotes(), note: 5 }), null);
    assert.equal(meetingNotesOf({ ...madeNotes(), actions: 'x' }), null);
    assert.equal(meetingNotesOf({ ...madeNotes(), made: 'today' }), null);
  });

  test('a point of the wrong kind or shape is left out', () => {
    const notes = meetingNotesOf({
      ...madeNotes(),
      decisions: [
        point(2, 'action', 'Listed under the wrong heading.', 1),
        point(4, 'decision', '', 1),
        point(5, 'decision', 'x'.repeat(401), 1),
        point(6, 'decision', 'Said before it began.', -3),
        { ...point(7, 'decision', 'No number.', 1), id: 'seven' },
        point(8, 'decision', 'Kept.', 3),
      ],
    });
    assert.deepEqual(
      notes?.decisions.map((one) => one.id),
      [8],
    );
  });

  test('no more points of a kind than the core keeps', () => {
    const many = Array.from({ length: 30 }, (_, n) =>
      point(n + 1, 'summary', `Point ${n + 1}.`, n),
    );
    assert.equal(
      meetingNotesOf({ ...madeNotes(), summary: many })?.summary.length,
      6,
    );
  });

  test('the state reads as off, with no engine, when it isn’t one', () => {
    assert.deepEqual(notesStateOf(null), {
      on: false,
      engine: null,
      problem: null,
      making: null,
    });
    assert.deepEqual(
      notesStateOf({
        on: true,
        engine: 'macOS',
        problem: null,
        making: { recording: RECORDING, done: 2, total: 5 },
      }).making,
      { recording: RECORDING, done: 2, total: 5 },
    );
  });

  test('the reminder before the first recording is the core’s', () => {
    assert.deepEqual(reminderOf({ show: true, ...RECORDING_REMINDER }), {
      show: true,
      ...RECORDING_REMINDER,
    });
    assert.equal(reminderOf({ show: 'yes' }).show, false);
  });

  test('Pad opens only a page id the core gave', () => {
    assert.equal(padPageOf({ page: PAD_PAGE }), PAD_PAGE);
    assert.equal(padPageOf({ page: '../../x' }), null);
    assert.equal(padPageOf({}), null);
    assert.equal(padPageOf(null), null);
  });

  test('a reminder and a note added say where they went', () => {
    const reminded = remindedOf({
      added: { token: 't', kind: 'reminder', title: 'Send it', where: 'Work' },
    });
    assert.deepEqual(reminded, { title: 'Send it', where: 'Work' });
    assert.equal(remindedWords(reminded), 'Added to Work.');
    assert.equal(remindedWords(remindedOf(null)), 'Reminder added.');
    assert.equal(
      addedWords(addedOf({ added: { name: '2026-12-13.md', at: 3 } })),
      'Added to 2026-12-13.md.',
    );
    assert.equal(addedWords(addedOf({})), 'Added to today’s note.');
  });
});

describe('the words', () => {
  const state = {
    on: false,
    engine: null,
    problem: NOTES_WORDS.off,
    making: null,
  };

  test('Settings names the engine that would write the notes', () => {
    assert.equal(
      engineWords({ ...state, engine: 'Qwen3.5 4B' }),
      'Notes would be written by Qwen3.5 4B, on this Mac.',
    );
  });

  test('off with no engine, Settings says what is missing, not that it is off', () => {
    assert.equal(engineWords(state), NOTES_WORDS.noEngine);
  });

  test('on with no engine, Settings says why in the core’s words', () => {
    const why = 'Apple Intelligence is still downloading.';
    assert.equal(engineWords({ ...state, on: true, problem: why }), why);
  });

  test('how far notes being made have got', () => {
    assert.equal(makingWords(null), 'Making notes…');
    assert.equal(
      makingWords({ recording: RECORDING, done: 0, total: 1 }),
      'Making notes…',
    );
    assert.equal(
      makingWords({ recording: RECORDING, done: 1, total: 4 }),
      'Making notes… part 2 of 4',
    );
    assert.equal(
      makingWords({ recording: RECORDING, done: 4, total: 4 }),
      'Making notes… part 4 of 4',
    );
    assert.equal(
      makingShare({ recording: RECORDING, done: 1, total: 4 }),
      0.25,
    );
    assert.equal(makingShare(null), 0);
  });
});

describe('main’s channels', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  function fakePage(id: number) {
    const gone: (() => void)[] = [];
    const navigated: (() => void)[] = [];
    return {
      id,
      once: (_event: 'destroyed', listener: () => void) => gone.push(listener),
      on: (_event: 'did-navigate', listener: () => void) =>
        navigated.push(listener),
      go: () => gone.splice(0).forEach((listener) => listener()),
      navigate: () => navigated.forEach((listener) => listener()),
    };
  }

  type Answer =
    | { result: unknown }
    | { error: { code: number; message: string } };

  function wired(answers: Record<string, Answer> = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const shown: OpenRequest[] = [];
    const opened: string[] = [];
    /** The signal of the notes being made, and their end. */
    let making: { signal: AbortSignal; end: (answer: Answer) => void } | null =
      null;
    const registry = {
      has: (name: string) =>
        name.startsWith('meetingNotes.') || name.startsWith('meetings.'),
      call: (method: string, ctx: { signal: AbortSignal }, params: unknown) => {
        asked.push({ method, params });
        if (method === 'meetingNotes.make' && !answers[method]) {
          return new Promise<Answer>((resolve) => {
            making = { signal: ctx.signal, end: resolve };
            ctx.signal.addEventListener('abort', () =>
              resolve({
                error: { code: -32000, message: NOTES_WORDS.cancelled },
              }),
            );
          });
        }
        return Promise.resolve(answers[method] ?? { result: null });
      },
    };
    const ipcMain = {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    };
    const deps = {
      ipcMain: ipcMain as never,
      registry: registry as never,
      appOrigin,
    };
    const notes = registerMeetingNotesIpc({
      ...deps,
      ipcHandle: ipcAdapter(deps),
      openPad: (page) => void opened.push(page),
      show: async (request) => void shown.push(request),
    });
    const page = fakePage(7);
    const invoke = (channel: string, url: string, ...args: unknown[]) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn({ senderFrame: { url }, sender: page }, ...args);
    };
    const fromPage = (channel: string, ...args: unknown[]) =>
      invoke(channel, `${appOrigin}/recordings`, ...args);
    return {
      handlers,
      asked,
      shown,
      opened,
      notes,
      page,
      invoke,
      fromPage,
      making: () => making,
    };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  test('every channel has a handler, and is the main page’s', () => {
    const { handlers } = wired();
    const sent = Object.values(MEETING_NOTES_IPC);
    assert.deepEqual([...handlers.keys()].sort(), [...sent].sort());
    for (const channel of sent) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
    }
  });

  test('a page from elsewhere is refused before the core is asked', async () => {
    const { invoke, asked } = wired();
    for (const channel of Object.values(MEETING_NOTES_IPC)) {
      const answer = (await invoke(
        channel,
        'https://example.com/',
        RECORDING,
      )) as { ok: boolean };
      assert.equal(answer.ok, false, channel);
    }
    assert.deepEqual(asked, []);
  });

  test('notes made are checked, then handed to the page', async () => {
    const { fromPage } = wired({
      'meetingNotes.make': { result: madeNotes() },
    });
    const answer = (await fromPage(MEETING_NOTES_IPC.make, RECORDING)) as {
      ok: true;
      value: { id: string };
    };
    assert.equal(answer.ok, true);
    assert.equal(answer.value.id, NOTES_ID);
  });

  test('an answer that isn’t notes is a failure, not notes', async () => {
    const { fromPage } = wired({
      'meetingNotes.make': { result: { id: 'x' } },
    });
    const answer = (await fromPage(MEETING_NOTES_IPC.make, RECORDING)) as {
      ok: boolean;
      error: { message: string };
    };
    assert.equal(answer.ok, false);
    assert.equal(answer.error.message, 'Notes couldn’t be made. Try again.');
  });

  test('a path for a recording is refused, and the core never asked', async () => {
    const { fromPage, asked } = wired();
    const answer = (await fromPage(
      MEETING_NOTES_IPC.make,
      '/Users/someone/a.m4a',
    )) as { ok: boolean };
    assert.equal(answer.ok, false);
    assert.deepEqual(asked, []);
  });

  test('each refusal comes back in the core’s own words', async () => {
    for (const reason of [
      'off',
      'busy',
      'noTranscript',
      'nothingSaid',
      'tooLong',
      'noEngine',
      'declined',
      'unreadable',
      'nothingFound',
      'failed',
    ] as const) {
      const { fromPage } = wired({
        'meetingNotes.make': {
          error: { code: -32000, message: NOTES_WORDS[reason] },
        },
      });
      const answer = (await fromPage(MEETING_NOTES_IPC.make, RECORDING)) as {
        ok: boolean;
        error: { message: string };
      };
      assert.equal(answer.ok, false, reason);
      assert.equal(answer.error.message, NOTES_WORDS[reason], reason);
    }
    for (const [channel, method, reason, args] of [
      [MEETING_NOTES_IPC.remind, 'meetingNotes.remind', 'gone', [NOTES_ID, 1]],
      [
        MEETING_NOTES_IPC.remind,
        'meetingNotes.remind',
        'noPoint',
        [NOTES_ID, 9],
      ],
      [
        MEETING_NOTES_IPC.addToFolder,
        'meetingNotes.addToFolder',
        'gone',
        [NOTES_ID],
      ],
      [
        MEETING_NOTES_IPC.openInPad,
        'meetingNotes.openInPad',
        'noPad',
        [NOTES_ID],
      ],
    ] as const) {
      const { fromPage, opened } = wired({
        [method]: { error: { code: -32000, message: NOTES_WORDS[reason] } },
      });
      const answer = (await fromPage(channel, ...args)) as {
        ok: boolean;
        error: { message: string };
      };
      assert.equal(answer.ok, false, `${channel} ${reason}`);
      assert.equal(answer.error.message, NOTES_WORDS[reason]);
      assert.deepEqual(opened, []);
    }
  });

  test('Cancel stops the notes this page is making', async () => {
    const { fromPage, making, notes, page } = wired();
    const made = fromPage(MEETING_NOTES_IPC.make, RECORDING);
    await settle();
    assert.equal(notes.making(page.id), true);
    assert.equal(making()?.signal.aborted, false);
    await fromPage(MEETING_NOTES_IPC.cancel);
    assert.equal(making()?.signal.aborted, true);
    const answer = (await made) as { ok: boolean; error: { message: string } };
    assert.equal(answer.ok, false);
    assert.equal(answer.error.message, NOTES_WORDS.cancelled);
    assert.equal(notes.making(page.id), false);
  });

  test('Cancel with nothing being made does nothing', async () => {
    const { fromPage, asked } = wired();
    const answer = (await fromPage(MEETING_NOTES_IPC.cancel)) as {
      ok: boolean;
    };
    assert.equal(answer.ok, true);
    assert.deepEqual(asked, []);
  });

  test('notes being made stop as their page goes, or loads afresh', async () => {
    for (const end of ['go', 'navigate'] as const) {
      const { fromPage, making, notes, page } = wired();
      const made = fromPage(MEETING_NOTES_IPC.make, RECORDING);
      await settle();
      page[end]();
      assert.equal(making()?.signal.aborted, true, end);
      await made;
      assert.equal(notes.making(page.id), false, end);
    }
  });

  test('Open in Pad shows the page the core made, and only one', async () => {
    const good = wired({
      'meetingNotes.openInPad': { result: { page: PAD_PAGE } },
    });
    const answer = (await good.fromPage(
      MEETING_NOTES_IPC.openInPad,
      NOTES_ID,
    )) as { ok: boolean };
    assert.equal(answer.ok, true);
    assert.deepEqual(good.opened, [PAD_PAGE]);

    const bad = wired({
      'meetingNotes.openInPad': { result: { page: '/etc/passwd' } },
    });
    const refused = (await bad.fromPage(
      MEETING_NOTES_IPC.openInPad,
      NOTES_ID,
    )) as { ok: boolean };
    assert.equal(refused.ok, false);
    assert.deepEqual(bad.opened, []);
  });

  test('a moment plays in the Recordings page, and nothing else opens', async () => {
    const { fromPage, shown, asked } = wired();
    await fromPage(MEETING_NOTES_IPC.play, RECORDING, 75);
    assert.deepEqual(shown, [
      { path: '/recordings', moment: { recording: RECORDING, at: 75 } },
    ]);
    const refused = (await fromPage(
      MEETING_NOTES_IPC.play,
      '/history',
      75,
    )) as { ok: boolean };
    assert.equal(refused.ok, false);
    assert.equal(shown.length, 1);
    assert.deepEqual(asked, []);
  });

  test('the switch and Remind Me reach the core checked', async () => {
    const { fromPage, asked } = wired({
      'meetingNotes.set': {
        result: { on: true, engine: 'macOS', problem: null, making: null },
      },
      'meetingNotes.remind': {
        result: {
          added: { token: 't', kind: 'reminder', title: 'Send', where: 'Work' },
        },
      },
    });
    const set = (await fromPage(MEETING_NOTES_IPC.set, true)) as {
      ok: true;
      value: { on: boolean; engine: string };
    };
    assert.deepEqual(set.value, {
      on: true,
      engine: 'macOS',
      problem: null,
      making: null,
    });
    const reminded = (await fromPage(
      MEETING_NOTES_IPC.remind,
      NOTES_ID,
      3,
    )) as {
      ok: true;
      value: unknown;
    };
    assert.deepEqual(reminded.value, { title: 'Send', where: 'Work' });
    const refused = (await fromPage(MEETING_NOTES_IPC.set, 'on')) as {
      ok: boolean;
    };
    assert.equal(refused.ok, false);
    assert.deepEqual(
      asked.map(({ method, params }) => [method, params]),
      [
        ['meetingNotes.set', { on: true }],
        ['meetingNotes.remind', { notes: NOTES_ID, point: 3 }],
      ],
    );
  });

  test('the reminder before the first recording, and marking it seen', async () => {
    const { fromPage, asked } = wired({
      'meetings.recordingReminder': {
        result: { show: true, ...RECORDING_REMINDER },
      },
      'meetings.recordingReminderSeen': {
        result: { show: false, ...RECORDING_REMINDER },
      },
    });
    const shown = (await fromPage(MEETING_NOTES_IPC.reminder)) as {
      value: { show: boolean };
    };
    assert.equal(shown.value.show, true);
    const seen = (await fromPage(MEETING_NOTES_IPC.reminderSeen)) as {
      value: { show: boolean };
    };
    assert.equal(seen.value.show, false);
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['meetings.recordingReminder', 'meetings.recordingReminderSeen'],
    );
  });
});
