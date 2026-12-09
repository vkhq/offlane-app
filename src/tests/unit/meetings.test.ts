// SPDX-License-Identifier: GPL-3.0-or-later
// Record Meeting's window: what it may ask of main, what it is told of the
// core's answers, where each stream's pieces go on the meeting's timeline,
// how the lines it shows follow what it is told, and the words. Then main's
// channels, driven with a fake core: a meeting ended and kept as its window
// goes, and a take that couldn't be kept held in main, never handed to the
// page.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { MeetingLine } from 'offlane-core/shared/meetings/api';
import { NO_MEETING } from 'offlane-core/shared/meetings/api';
import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS, PAGE_EVENTS } from '../../main/ipc/pages';
import { MEETING_RESCUE_TOOL, registerMeetingsIpc } from '../../main/meetings';
import {
  appendParams,
  beginParams,
  doneWords,
  elapsedWords,
  HeldPieces,
  isMeetingChoice,
  linePageOf,
  linesMissed,
  linesParams,
  linesUpTo,
  MAX_PIECE_BYTES,
  MEETING_CHOICES,
  MEETING_IPC,
  meetingDoneOf,
  meetingIdParams,
  meetingLineOf,
  meetingStateOf,
  monoOf,
  needsSystemSound,
  placePiece,
  shownParam,
  stateWords,
  withLine,
} from '../../shared/meetings';

const ID = '5f2c7a1e-0d3b-4c6a-9e8f-1a2b3c4d5e6f';

const line = (
  id: number,
  text: string,
  source: MeetingLine['source'] = 'microphone',
  start = id * 1000,
): MeetingLine => ({ id, source, start, end: start + 900, text });

const recordingState = {
  id: ID,
  recording: true,
  saving: false,
  started: 1_765_000_000_000,
  sources: ['microphone', 'system'],
  engine: 'Whisper Base',
  note: null,
  lines: 2,
  waiting: 0,
};

describe('what the window may ask', () => {
  test('a meeting starts at a rate the core records at, from each source once', () => {
    assert.deepEqual(beginParams(48_000, ['microphone', 'system']), {
      rate: 48_000,
      sources: ['microphone', 'system'],
    });
    assert.deepEqual(beginParams(16_000, ['system']), {
      rate: 16_000,
      sources: ['system'],
    });
    for (const [rate, sources] of [
      [8000, ['microphone']],
      [192_000, ['microphone']],
      [44_100.5, ['microphone']],
      ['48000', ['microphone']],
      [48_000, []],
      [48_000, ['microphone', 'microphone']],
      [48_000, ['camera']],
      [48_000, 'microphone'],
      [48_000, ['microphone', 'system', 'system']],
    ] as const) {
      assert.throws(() => beginParams(rate, sources), /Invalid request/);
    }
  });

  test('a piece is whole samples of one source, from a place in the meeting', () => {
    const data = new Int16Array([1, -2, 3]).buffer;
    const params = appendParams(ID, 'system', 4800, data);
    assert.equal(params.id, ID);
    assert.equal(params.source, 'system');
    assert.equal(params.at, 4800);
    assert.deepEqual([...params.data], [...new Uint8Array(data)]);
    // A view of a larger buffer is only what it views.
    const view = new Uint8Array([9, 9, 1, 2, 9]).subarray(2, 4);
    assert.deepEqual([...appendParams(ID, 'microphone', 0, view).data], [1, 2]);
    for (const args of <[unknown, unknown, unknown, unknown][]>[
      ['', 'system', 0, data],
      [ID, 'speaker', 0, data],
      [ID, 'system', -1, data],
      [ID, 'system', 1.5, data],
      [ID, 'system', Number.MAX_SAFE_INTEGER, data],
      [ID, 'system', 0, new Uint8Array(3)],
      [ID, 'system', 0, new Uint8Array(MAX_PIECE_BYTES + 2)],
      [ID, 'system', 0, 'AAAA'],
      [ID, 'system', 0, [1, 2]],
    ]) {
      assert.throws(() => appendParams(...args), /Invalid request/);
    }
  });

  test('ids, pages of lines, and what may be shown are checked', () => {
    assert.deepEqual(meetingIdParams(ID), { id: ID });
    assert.throws(() => meetingIdParams(7), /Invalid request/);
    assert.throws(() => meetingIdParams('x'.repeat(129)), /Invalid request/);
    assert.deepEqual(linesParams(12), { after: 12, limit: 200 });
    for (const bad of [-1, 1.5, '3', null]) {
      assert.throws(() => linesParams(bad), /Invalid request/);
    }
    assert.equal(shownParam('recording'), 'recording');
    assert.equal(shownParam('take'), 'take');
    assert.throws(() => shownParam('/etc/passwd'), /Invalid request/);
  });
});

describe('what the window is told', () => {
  test('the state, as the core said it, or no meeting when damaged', () => {
    assert.deepEqual(meetingStateOf(recordingState), recordingState);
    assert.deepEqual(meetingStateOf(NO_MEETING), NO_MEETING);
    for (const bad of [null, 7, [], { id: 7 }, { id: '' }]) {
      assert.deepEqual(meetingStateOf(bad), NO_MEETING);
    }
    // Sources the core doesn't record from are left out.
    assert.deepEqual(
      meetingStateOf({ ...recordingState, sources: ['camera', 'system'] })
        .sources,
      ['system'],
    );
    assert.equal(meetingStateOf({ ...recordingState, lines: -1 }).lines, 0);
  });

  test('a line is a line, or nothing', () => {
    assert.deepEqual(meetingLineOf(line(1, 'Morning.')), line(1, 'Morning.'));
    for (const bad of [
      null,
      { ...line(1, 'a'), id: 0 },
      { ...line(1, 'a'), source: 'camera' },
      { ...line(1, 'a'), end: 10, start: 20 },
      { ...line(1, 'a'), text: 7 },
    ]) {
      assert.equal(meetingLineOf(bad), null);
    }
  });

  test('a page of lines always moves on, and ends when it says so', () => {
    assert.deepEqual(
      linePageOf({
        lines: [line(1, 'a'), { bad: true }, line(2, 'b')],
        next: 2,
      }),
      { lines: [line(1, 'a'), line(2, 'b')], next: 2 },
    );
    // A next that would read the same lines again is taken as the end.
    assert.deepEqual(linePageOf({ lines: [line(5, 'a')], next: 3 }), {
      lines: [line(5, 'a')],
      next: null,
    });
    assert.deepEqual(linePageOf({ lines: [], next: 9 }), {
      lines: [],
      next: null,
    });
    assert.deepEqual(linePageOf('nonsense'), { lines: [], next: null });
  });

  test('a kept meeting is told by its title; a take is held back from the page', () => {
    const take = {
      kind: 'saved-file',
      token: 'tok-1',
      name: 'Meeting.wav',
      size: 10,
      type: 'audio/wav',
    };
    const kept = meetingDoneOf({
      recording: {
        id: 'r1',
        title: 'Meeting 2026-12-09 at 10.15.32',
        modified: 1,
        size: 2,
        duration: 3,
      },
      take: null,
      transcriptKept: true,
      transcript: null,
      problem: null,
    });
    assert.deepEqual(kept, {
      done: {
        recording: { id: 'r1', title: 'Meeting 2026-12-09 at 10.15.32' },
        take: false,
        transcriptKept: true,
        problem: null,
      },
      take: null,
    });
    const unkept = meetingDoneOf({
      recording: null,
      take,
      transcriptKept: false,
      transcript: null,
      problem: 'The recording couldn’t be made.',
    });
    assert.deepEqual(unkept.done, {
      recording: null,
      take: true,
      transcriptKept: false,
      problem: 'The recording couldn’t be made.',
    });
    assert.deepEqual(unkept.take, take);
    assert.doesNotMatch(JSON.stringify(unkept.done), /tok-1|Meeting\.wav/);
    assert.equal(
      meetingDoneOf(null).done.problem,
      'The meeting couldn’t be kept.',
    );
  });
});

describe('where each piece goes', () => {
  test('both streams stamped at one moment land at the same place', () => {
    const origin = 12.25;
    const rate = 48_000;
    // The Mac's sound arrives first, the microphone after, both of the
    // graph's moment 14.25: two seconds into the meeting.
    const system = placePiece(14.25, origin, rate, 4096);
    const microphone = placePiece(14.25, origin, rate, 4096);
    assert.deepEqual(system, { at: 96_000, skip: 0 });
    assert.deepEqual(microphone, system);
    // The next buffer follows on exactly.
    assert.deepEqual(placePiece(14.25 + 4096 / rate, origin, rate, 4096), {
      at: 96_000 + 4096,
      skip: 0,
    });
  });

  test('what came before the meeting began is passed over', () => {
    assert.deepEqual(placePiece(9.99, 10, 16_000, 4096), { at: 0, skip: 160 });
    assert.equal(placePiece(9, 10, 16_000, 4096), null);
    assert.equal(placePiece(Number.NaN, 10, 16_000, 4096), null);
  });

  test('held pieces go as one run while they follow on, and apart where not', () => {
    const held = new HeldPieces();
    held.push(0, new Int16Array([1, 2]));
    held.push(2, new Int16Array([3]));
    held.push(10, new Int16Array([4, 5]));
    held.push(12, new Int16Array(0));
    assert.equal(held.length, 5);
    const runs = held.take();
    assert.deepEqual(
      runs.map(({ at, samples }) => [at, [...samples]]),
      [
        [0, [1, 2, 3]],
        [10, [4, 5]],
      ],
    );
    assert.equal(held.length, 0);
    assert.deepEqual(held.take(), []);
  });

  test('a stereo piece is heard as one voice', () => {
    const left = Float32Array.from([1, 0.5, 0]);
    const right = Float32Array.from([0, 0.5, -1]);
    assert.deepEqual([...monoOf([left, right])], [0.5, 0.5, -0.5]);
    assert.equal(monoOf([left]), left);
  });

  test('what may be recorded, and which choices need the Mac’s sound', () => {
    assert.deepEqual(MEETING_CHOICES.both.sources, ['microphone', 'system']);
    assert.ok(needsSystemSound('both'));
    assert.ok(needsSystemSound('system'));
    assert.ok(!needsSystemSound('microphone'));
    assert.ok(isMeetingChoice('microphone'));
    assert.ok(!isMeetingChoice('toString'));
  });
});

describe('the lines shown', () => {
  test('a new line goes in by its number, a grown one takes its place', () => {
    let lines: MeetingLine[] = [];
    lines = withLine(lines, line(2, 'Hello'));
    lines = withLine(lines, line(1, 'Hi'));
    lines = withLine(lines, line(3, 'Morning'));
    lines = withLine(lines, { ...line(2, 'Hello there'), end: 4000 });
    assert.deepEqual(
      lines.map(({ id, text }) => [id, text]),
      [
        [1, 'Hi'],
        [2, 'Hello there'],
        [3, 'Morning'],
      ],
    );
  });

  test('missed lines are read again from the last held with none missing', () => {
    const held = [line(1, 'a'), line(2, 'b'), line(4, 'd')];
    assert.equal(linesUpTo(held), 2);
    assert.ok(linesMissed(held, 4));
    assert.ok(linesMissed([line(1, 'a')], 3));
    assert.ok(!linesMissed([line(1, 'a'), line(2, 'b')], 2));
    assert.ok(!linesMissed([], 0));
  });
});

describe('the words', () => {
  test('the clock', () => {
    assert.equal(elapsedWords(0), '0:00');
    assert.equal(elapsedWords(65_400), '1:05');
    assert.equal(elapsedWords(3_723_000), '1:02:03');
    assert.equal(elapsedWords(-5), '0:00');
  });

  test('how the meeting stands, and what it became', () => {
    assert.equal(
      stateWords(meetingStateOf(recordingState)),
      'Recording. Transcript by Whisper Base.',
    );
    assert.equal(
      stateWords({ ...meetingStateOf(recordingState), engine: null }),
      'Recording.',
    );
    assert.equal(
      stateWords({
        ...meetingStateOf(recordingState),
        recording: false,
        saving: true,
        waiting: 2,
      }),
      'Writing down the last words…',
    );
    assert.equal(
      doneWords({
        recording: { id: 'r', title: 'Stand-Up' },
        take: false,
        transcriptKept: true,
        problem: null,
      }),
      'Saved “Stand-Up” in Recordings, with its transcript beside it.',
    );
    assert.equal(
      doneWords({
        recording: null,
        take: true,
        transcriptKept: false,
        problem: 'The disk is full.',
      }),
      'The disk is full.',
    );
  });
});

describe('main’s channels', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  /** A page as Electron gives one, whose going can be told. */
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

  function wired(finished: unknown = { recording: null, take: null }) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown; owner: unknown }[] = [];
    const shown: OpenRequest[] = [];
    const letGo: number[] = [];
    const answers: Record<string, unknown> = {
      'meetings.state': recordingState,
      'meetings.begin': recordingState,
      'meetings.finish': finished,
      'meetings.lines': { lines: [line(1, 'a')], next: null },
    };
    const registry = {
      has: (name: string) => name.startsWith('meetings.'),
      call: async (
        method: string,
        ctx: { owner: unknown },
        params: unknown,
      ) => {
        asked.push({ method, params, owner: ctx.owner });
        return { result: answers[method] ?? null };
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
    const meetings = registerMeetingsIpc({
      ...deps,
      ipcHandle: ipcAdapter(deps),
      open: () => {},
      show: async (request) => void shown.push(request),
      letGo: (page) => letGo.push(page),
      log: () => {},
    });
    const page = fakePage(7);
    const invoke = (channel: string, url: string, ...args: unknown[]) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn({ senderFrame: { url }, sender: page }, ...args);
    };
    const fromPage = (channel: string, ...args: unknown[]) =>
      invoke(channel, `${appOrigin}/meeting`, ...args);
    return { handlers, asked, shown, letGo, meetings, page, invoke, fromPage };
  }

  /** Lets what was started, and not awaited, finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  test('each channel the window sends has a handler, and is the main page’s', () => {
    const { handlers } = wired();
    const sent = Object.values(MEETING_IPC).filter(
      (channel) => !Object.hasOwn(PAGE_EVENTS, channel),
    );
    assert.deepEqual([...handlers.keys()].sort(), sent.sort());
    for (const channel of sent) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(PAGE_CHANNELS[channel].method ?? 'meetings.', /^meetings\./);
    }
    assert.equal(PAGE_EVENTS[MEETING_IPC.changed], 'main');
    assert.equal(PAGE_EVENTS[MEETING_IPC.line], 'main');
  });

  test('a page from elsewhere is refused, and the core never asked', async () => {
    const { handlers, invoke, asked } = wired();
    for (const channel of handlers.keys()) {
      assert.deepEqual(
        await invoke(channel, 'https://example.com/meeting', ID),
        { ok: false, error: { message: 'Forbidden' } },
        channel,
      );
    }
    assert.deepEqual(asked, []);
  });

  test('what the window sends is checked before the core is asked', async () => {
    const { fromPage, asked } = wired();
    const refused = [
      await fromPage(MEETING_IPC.begin, 8000, ['microphone']),
      await fromPage(MEETING_IPC.append, ID, 'system', 0, 'AAAA'),
      await fromPage(MEETING_IPC.lines, -1),
      await fromPage(MEETING_IPC.finish, 7),
      await fromPage(MEETING_IPC.discard, null),
      await fromPage(MEETING_IPC.show, 'somewhere'),
    ];
    for (const answer of refused) {
      assert.equal((answer as { ok: boolean }).ok, false);
    }
    assert.deepEqual(asked, []);
  });

  test('a piece reaches the core as bytes, from where the window placed it', async () => {
    const { fromPage, asked } = wired();
    const data = new Int16Array([5, 6]).buffer;
    assert.deepEqual(
      await fromPage(MEETING_IPC.append, ID, 'microphone', 960, data),
      { ok: true, value: null },
    );
    assert.equal(asked[0].method, 'meetings.append');
    const params = asked[0].params as { at: number; data: Uint8Array };
    assert.equal(params.at, 960);
    assert.deepEqual([...params.data], [...new Uint8Array(data)]);
  });

  test('a window that goes while recording ends its meeting, kept, then lets go', async () => {
    const { fromPage, asked, letGo, meetings, page } = wired();
    const started = (await fromPage(MEETING_IPC.begin, 48_000, [
      'microphone',
      'system',
    ])) as { ok: boolean; value: { id: string } };
    assert.equal(started.value.id, ID);
    assert.equal(meetings.recording(7), ID);
    page.go();
    await settle();
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['meetings.begin', 'meetings.finish'],
    );
    assert.deepEqual(asked[1].params, { id: ID });
    // As the page that recorded it, so the core lets it end it.
    assert.equal(asked[1].owner, asked[0].owner);
    assert.deepEqual(letGo, [7]);
    assert.equal(meetings.recording(7), null);
  });

  test('a window that loads afresh ends its meeting too; one stopped isn’t ended again', async () => {
    const { fromPage, asked, page } = wired();
    await fromPage(MEETING_IPC.begin, 48_000, ['microphone']);
    page.navigate();
    await settle();
    await fromPage(MEETING_IPC.begin, 48_000, ['microphone']);
    await fromPage(MEETING_IPC.finish, ID);
    page.go();
    await settle();
    assert.deepEqual(
      asked.map(({ method }) => method),
      [
        'meetings.begin',
        'meetings.finish',
        'meetings.begin',
        'meetings.finish',
      ],
    );
  });

  test('a recording kept is shown in Recordings', async () => {
    const { fromPage, shown } = wired({
      recording: {
        id: 'r1',
        title: 'Meeting',
        modified: 1,
        size: 1,
        duration: 1,
      },
      take: null,
      transcriptKept: true,
      transcript: null,
      problem: null,
    });
    // Nothing has been kept yet: nothing to show.
    assert.equal(
      ((await fromPage(MEETING_IPC.show, 'recording')) as { ok: boolean }).ok,
      false,
    );
    await fromPage(MEETING_IPC.begin, 48_000, ['microphone']);
    await fromPage(MEETING_IPC.finish, ID);
    assert.deepEqual(await fromPage(MEETING_IPC.show, 'recording'), {
      ok: true,
      value: undefined,
    });
    // There was no take to open.
    assert.equal(
      ((await fromPage(MEETING_IPC.show, 'take')) as { ok: boolean }).ok,
      false,
    );
    assert.deepEqual(shown, [{ path: '/recordings' }]);
  });

  test('a take that couldn’t be kept is opened from main, never named by the page', async () => {
    const take = {
      kind: 'saved-file',
      token: 'tok-9',
      name: 'Meeting.wav',
      size: 4,
      type: 'audio/wav',
    };
    const { fromPage, shown } = wired({
      recording: null,
      take,
      transcriptKept: false,
      transcript: null,
      problem: 'The recording couldn’t be made.',
    });
    await fromPage(MEETING_IPC.begin, 48_000, ['microphone']);
    const done = await fromPage(MEETING_IPC.finish, ID);
    assert.doesNotMatch(JSON.stringify(done), /tok-9/);
    await fromPage(MEETING_IPC.show, 'take', { token: 'forged' });
    assert.deepEqual(shown, [
      { path: `/${MEETING_RESCUE_TOOL}`, items: [take] },
    ]);
  });

  test('a meeting thrown away isn’t ended as its window goes', async () => {
    const { fromPage, asked, page } = wired();
    await fromPage(MEETING_IPC.begin, 48_000, ['system']);
    await fromPage(MEETING_IPC.discard, ID);
    page.go();
    await settle();
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['meetings.begin', 'meetings.discard'],
    );
  });

  test('the state and lines are checked before the window is told them', async () => {
    const { fromPage } = wired();
    assert.deepEqual(await fromPage(MEETING_IPC.state), {
      ok: true,
      value: recordingState,
    });
    assert.deepEqual(await fromPage(MEETING_IPC.lines, 0), {
      ok: true,
      value: { lines: [line(1, 'a')], next: null },
    });
  });
});
