// SPDX-License-Identifier: GPL-3.0-or-later
// Search Recordings in the app: what the page may ask of main and what is
// refused before the core is asked, which recording left out is the one
// on the Recordings page, the words, and the moment a passage found opens
// at, checked on its way from the core and taken once by the page.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pageRequestOf } from '../../main/appOpen';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { registerRecordingSearchIpc } from '../../main/recordingSearch';
import {
  playFromSoon,
  takePlayFrom,
  waitsFor,
} from '../../renderer/recordings/moments';
import {
  leaveOutParam,
  leftOutIdFor,
  momentOf,
  momentPath,
  putBackParam,
  RECORDING_SEARCH_IPC,
  saidChangeParam,
  searchedWords,
} from '../../shared/recordingSearch';

const RECORDING = '0f8e7c2a-4b1d-4e5f-9a6b-1c2d3e4f5a6b';
const JOB = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const LEFT_OUT = 'a'.repeat(64);

describe('what the page sends', () => {
  test('a change is one or both switches, and nothing else', () => {
    assert.deepEqual(saidChangeParam({ on: true }), { on: true });
    assert.deepEqual(saidChangeParam({ on: true, transcribe: false }), {
      on: true,
      transcribe: false,
    });
    for (const raw of [
      undefined,
      null,
      [],
      {},
      { on: 'yes' },
      { transcribe: 1 },
      { on: true, folder: '/tmp' },
    ]) {
      assert.throws(() => saidChangeParam(raw), /Invalid request/);
    }
  });

  test('a recording to leave out is named by its id alone', () => {
    assert.deepEqual(leaveOutParam(RECORDING), { recording: RECORDING });
    for (const raw of [undefined, '', 'a/b', `${RECORDING}x`, 7, {}]) {
      assert.throws(() => leaveOutParam(raw), /Invalid request/);
    }
  });

  test('one to put back is named by the id the list gave', () => {
    assert.deepEqual(putBackParam(LEFT_OUT), { id: LEFT_OUT });
    for (const raw of ['A'.repeat(64), 'a'.repeat(63), RECORDING, null]) {
      assert.throws(() => putBackParam(raw), /Invalid request/);
    }
  });
});

describe('the words', () => {
  const state = { on: true, transcribe: false, problem: null };

  test('how many are searched, and left out', () => {
    assert.equal(
      searchedWords({ ...state, recordings: 0, leftOut: 0 }),
      '0 recordings are searched.',
    );
    assert.equal(
      searchedWords({ ...state, recordings: 1, leftOut: 0 }),
      '1 recording is searched.',
    );
    assert.equal(
      searchedWords({ ...state, recordings: 12, leftOut: 1 }),
      '12 recordings are searched, and 1 is left out.',
    );
    assert.equal(
      searchedWords({ ...state, recordings: 3, leftOut: 2 }),
      '3 recordings are searched, and 2 are left out.',
    );
  });
});

describe('a recording left out, on the Recordings page', () => {
  const listed = [
    { id: 'a'.repeat(64), title: 'Standup', source: 'library' as const },
    { id: 'b'.repeat(64), title: 'Talk', source: 'history' as const },
    { id: 'c'.repeat(64), title: 'Twice', source: 'library' as const },
    { id: 'd'.repeat(64), title: 'Twice', source: 'library' as const },
  ];

  test('is found by its title as the core keeps it', () => {
    assert.equal(leftOutIdFor(listed, 'Standup'), 'a'.repeat(64));
    assert.equal(leftOutIdFor(listed, '  Standup\n'), 'a'.repeat(64));
  });

  test('a transcript’s, an unknown one, or two of one title, aren’t', () => {
    assert.equal(leftOutIdFor(listed, 'Talk'), null);
    assert.equal(leftOutIdFor(listed, 'Other'), null);
    assert.equal(leftOutIdFor(listed, 'Twice'), null);
    assert.equal(leftOutIdFor([], 'Standup'), null);
  });
});

describe('the moment a passage opens at', () => {
  test('a recording’s or a run’s, with its time', () => {
    assert.deepEqual(momentOf({ recording: RECORDING, at: 12.5 }), {
      recording: RECORDING,
      at: 12.5,
    });
    assert.deepEqual(momentOf({ job: JOB, at: 0 }), { job: JOB, at: 0 });
    assert.equal(momentPath({ recording: RECORDING, at: 1 }), '/recordings');
    assert.equal(momentPath({ job: JOB, at: 1 }), '/history');
  });

  test('anything else isn’t one', () => {
    for (const raw of [
      null,
      'x',
      { recording: RECORDING },
      { recording: RECORDING, at: -1 },
      { recording: RECORDING, at: Number.NaN },
      { recording: RECORDING, at: Number.POSITIVE_INFINITY },
      { recording: RECORDING, at: 1e8 },
      { recording: RECORDING, at: '3' },
      { recording: '/Users/sam/a.m4a', at: 3 },
      { job: 'x', at: 3 },
      { recording: RECORDING, job: JOB, at: 3 },
      { recording: RECORDING, at: 3, path: '/etc' },
    ]) {
      assert.equal(momentOf(raw), null, JSON.stringify(raw));
    }
  });

  test('the core’s request to open a page keeps it, checked', () => {
    assert.deepEqual(
      pageRequestOf({
        path: '/recordings',
        moment: { recording: RECORDING, at: 4 },
      }),
      { path: '/recordings', moment: { recording: RECORDING, at: 4 } },
    );
    // A request with a moment that isn't one is refused whole.
    assert.equal(
      pageRequestOf({ path: '/recordings', moment: { recording: 'x', at: 4 } }),
      null,
    );
  });

  test('the page takes it once, and only the latest', () => {
    playFromSoon({ recording: RECORDING, at: 7 });
    playFromSoon({ job: JOB, at: 9 });
    assert.equal(waitsFor({ recording: RECORDING }), false);
    assert.equal(takePlayFrom({ recording: RECORDING }), null);
    assert.equal(waitsFor({ job: JOB }), true);
    assert.equal(takePlayFrom({ job: JOB }), 9);
    assert.equal(takePlayFrom({ job: JOB }), null);
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  function wired() {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const registry = {
      has: (name: string) => name.startsWith('recordingSearch.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        return { result: {} };
      },
    };
    const deps = {
      ipcMain: {
        handle: (channel: string, fn: Listener) =>
          void handlers.set(channel, fn),
      } as never,
      registry: registry as never,
      appOrigin,
    };
    registerRecordingSearchIpc(ipcAdapter(deps));
    const invoke = (channel: string, url: string, ...args: unknown[]) =>
      handlers.get(channel)!(
        { senderFrame: { url }, sender: { id: 7 } },
        ...args,
      );
    const fromPage = (channel: string, ...args: unknown[]) =>
      invoke(channel, `${appOrigin}/recordings`, ...args);
    return { handlers, asked, invoke, fromPage };
  }

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(RECORDING_SEARCH_IPC).sort(),
    );
    for (const channel of Object.values(RECORDING_SEARCH_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(PAGE_CHANNELS[channel].method ?? '', /^recordingSearch\./);
    }
  });

  test('each request reaches its method with checked params', async () => {
    const { fromPage, asked } = wired();
    await fromPage(RECORDING_SEARCH_IPC.state);
    await fromPage(RECORDING_SEARCH_IPC.set, { on: true });
    await fromPage(RECORDING_SEARCH_IPC.leaveOut, RECORDING);
    await fromPage(RECORDING_SEARCH_IPC.leftOut);
    await fromPage(RECORDING_SEARCH_IPC.putBack, LEFT_OUT);
    assert.deepEqual(asked, [
      { method: 'recordingSearch.state', params: undefined },
      { method: 'recordingSearch.set', params: { on: true } },
      { method: 'recordingSearch.leaveOut', params: { recording: RECORDING } },
      { method: 'recordingSearch.leftOut', params: undefined },
      { method: 'recordingSearch.putBack', params: { id: LEFT_OUT } },
    ]);
  });

  test('what isn’t a request, or comes from another page, never reaches the core', async () => {
    const { fromPage, invoke, asked } = wired();
    await fromPage(RECORDING_SEARCH_IPC.set, { on: 'yes' });
    await fromPage(RECORDING_SEARCH_IPC.leaveOut, '../a');
    await fromPage(RECORDING_SEARCH_IPC.putBack, RECORDING);
    await invoke(
      RECORDING_SEARCH_IPC.set,
      'app://bundle/launcher_window/index.html',
      { on: true },
    );
    assert.deepEqual(asked, []);
  });
});
