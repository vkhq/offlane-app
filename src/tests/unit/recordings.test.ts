// SPDX-License-Identifier: GPL-3.0-or-later
// The Recordings Library's page: what it may ask of main, what it is told
// of the folder, how its list follows the core's answers, where the marks
// of a selection go, and the words.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { LibraryRecording } from 'offlane-core/shared/recordings/library';

import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { registerRecordingsIpc } from '../../main/recordings';
import {
  countWords,
  editOffers,
  fewerPeaks,
  folderOf,
  folderWords,
  idParams,
  lengthWords,
  libraryView,
  type Listed,
  listParams,
  markEnd,
  marksWords,
  markStart,
  microphoneParams,
  microphonesOf,
  momentWords,
  NO_MARKS,
  NO_SELECTION,
  NOTHING_LISTED,
  rangeParams,
  RECORDINGS_IPC,
  renameParams,
  selectionOf,
  shareOf,
  splitParams,
  stepped,
  titleProblem,
  WAVE_PEAKS,
  waveformParams,
  whenWords,
  withMade,
  withPage,
  withRenamed,
} from '../../shared/recordings';

const HOME = '/Users/someone';
const FOLDER = `${HOME}/Music/Recordings`;

const recording = (
  id: string,
  modified: number,
  title = `Recording ${id}`,
): LibraryRecording => ({ id, title, modified, size: 1000, duration: 10 });

const ids = (listed: Listed) => listed.recordings.map(({ id }) => id);

describe('what the page may ask', () => {
  test('a recording is named by a short id, and nothing else', () => {
    assert.deepEqual(idParams('abc'), { id: 'abc' });
    for (const bad of [undefined, null, 7, '', {}, ['a'], 'x'.repeat(129)]) {
      assert.throws(() => idParams(bad), /Invalid request/);
    }
  });

  test('a page of the list is the core’s size, whatever the page asks', () => {
    assert.deepEqual(listParams(null), { cursor: null, limit: 50 });
    assert.deepEqual(listParams('c1'), { cursor: 'c1', limit: 50 });
    for (const bad of [undefined, 7, '', {}, 'x'.repeat(1025)]) {
      assert.throws(() => listParams(bad), /Invalid request/);
    }
  });

  test('times are seconds within a recording', () => {
    assert.deepEqual(rangeParams('a', 1.5, 4), { id: 'a', start: 1.5, end: 4 });
    assert.deepEqual(splitParams('a', 3), { id: 'a', at: 3 });
    for (const bad of [-1, Number.NaN, Infinity, '3', null, 8 * 24 * 3600]) {
      assert.throws(() => rangeParams('a', bad, 4), /Invalid request/);
      assert.throws(() => rangeParams('a', 0, bad), /Invalid request/);
      assert.throws(() => splitParams('a', bad), /Invalid request/);
    }
    assert.throws(() => splitParams('', 3), /Invalid request/);
  });

  test('a name is text of a sane length; the core says what is wrong with it', () => {
    assert.deepEqual(renameParams('a', ' Talk '), { id: 'a', title: ' Talk ' });
    assert.throws(() => renameParams('a', 7), /Invalid request/);
    assert.throws(() => renameParams('a', 'x'.repeat(1001)), /Invalid/);
    assert.equal(titleProblem('Talk'), null);
    assert.match(titleProblem('  ') ?? '', /name/);
    assert.match(titleProblem('a/b') ?? '', /slash/);
    assert.match(titleProblem('.hidden') ?? '', /full stop/);
  });

  test('a waveform is always asked for in the page’s own count', () => {
    assert.deepEqual(waveformParams('a'), { id: 'a', count: WAVE_PEAKS });
  });

  test('a microphone is an id and a name, or none', () => {
    assert.deepEqual(microphoneParams(null), { microphone: null });
    assert.deepEqual(
      microphoneParams({ id: 'm1', label: 'Desk Mic', path: '/dev/x' }),
      { microphone: { id: 'm1', label: 'Desk Mic' } },
    );
    for (const bad of [
      undefined,
      'm1',
      [],
      {},
      { id: '', label: 'x' },
      { id: 'm1' },
      { id: 'm1', label: 7 },
      { id: 'x'.repeat(513), label: 'x' },
      { id: 'm1', label: 'x'.repeat(513) },
    ]) {
      assert.throws(() => microphoneParams(bad), /Invalid request/);
    }
  });
});

describe('what the page is told of the folder', () => {
  test('a folder under home is shown from ~', () => {
    assert.equal(folderWords(FOLDER, HOME), '~/Music/Recordings');
    assert.equal(folderWords(HOME, HOME), '~');
    assert.equal(folderWords(FOLDER, `${HOME}/`), '~/Music/Recordings');
    // Another person's folder only starts with the same letters.
    assert.equal(folderWords('/Users/someone2/a', HOME), '/Users/someone2/a');
    assert.equal(
      folderWords('/Volumes/Disk/Takes', HOME),
      '/Volumes/Disk/Takes',
    );
    assert.equal(folderWords(FOLDER, ''), FOLDER);
  });

  test('the view has the folder’s words and the microphone, and no more', () => {
    assert.deepEqual(
      libraryView(
        { folder: FOLDER, microphone: { id: 'm1', label: 'Desk Mic' } },
        HOME,
      ),
      {
        folder: '~/Music/Recordings',
        microphone: { id: 'm1', label: 'Desk Mic' },
      },
    );
    assert.deepEqual(libraryView({ folder: null, microphone: null }, HOME), {
      folder: null,
      microphone: null,
    });
  });

  test('a damaged answer gives no folder and no microphone', () => {
    const none = { folder: null, microphone: null };
    for (const bad of [null, undefined, 'x', [], {}, { folder: 7 }]) {
      assert.deepEqual(libraryView(bad, HOME), none);
    }
    assert.deepEqual(
      libraryView({ folder: '', microphone: { id: 7 } }, HOME),
      none,
    );
    assert.equal(folderOf({ folder: FOLDER }), FOLDER);
    assert.equal(folderOf({ folder: '' }), null);
    assert.equal(folderOf(null), null);
  });
});

describe('the list on the page', () => {
  const first = {
    recordings: [recording('c', 300), recording('b', 200)],
    total: 4,
    next: 'after-b',
  };

  test('the first page starts the list; a later one goes after it', () => {
    const one = withPage(NOTHING_LISTED, first, true);
    assert.deepEqual(ids(one), ['c', 'b']);
    assert.equal(one.next, 'after-b');
    const two = withPage(
      one,
      { recordings: [recording('a', 100)], total: 4, next: null },
      false,
    );
    assert.deepEqual(ids(two), ['c', 'b', 'a']);
    assert.equal(two.next, null);
    assert.equal(two.total, 4);
    // Read again from the start, what was held goes.
    assert.deepEqual(ids(withPage(two, first, true)), ['c', 'b']);
  });

  test('a recording a later page repeats is listed once', () => {
    const one = withPage(NOTHING_LISTED, first, true);
    const two = withPage(
      one,
      {
        recordings: [recording('b', 200), recording('a', 100)],
        total: 4,
        next: null,
      },
      false,
    );
    assert.deepEqual(ids(two), ['c', 'b', 'a']);
  });

  test('a take kept goes to the top, and is counted', () => {
    const held = withPage(NOTHING_LISTED, first, true);
    const kept = withMade(held, [recording('d', 400)]);
    assert.deepEqual(ids(kept), ['d', 'c', 'b']);
    assert.equal(kept.total, 5);
    assert.equal(kept.next, 'after-b');
  });

  test('an edit’s recordings go where the order puts them', () => {
    const held = withPage(NOTHING_LISTED, first, true);
    const made = withMade(held, [
      recording('p2', 250, 'Talk (Part 2)'),
      recording('p1', 250, 'Talk (Part 1)'),
    ]);
    // Made in the same millisecond, they go by name.
    assert.deepEqual(ids(made), ['c', 'p1', 'p2', 'b']);
    assert.equal(made.total, 6);
  });

  test('one older than all that is held waits for its own page', () => {
    const held = withPage(NOTHING_LISTED, first, true);
    const made = withMade(held, [recording('old', 50)]);
    assert.deepEqual(ids(made), ['c', 'b']);
    assert.equal(made.total, 5);
    // With every page read, there is no page to bring it: it is shown.
    const whole = withMade({ ...held, next: null }, [recording('old', 50)]);
    assert.deepEqual(ids(whole), ['c', 'b', 'old']);
  });

  test('one made twice is neither listed nor counted twice', () => {
    const held = withPage(NOTHING_LISTED, first, true);
    const again = withMade(held, [recording('c', 300, 'Renamed')]);
    assert.deepEqual(ids(again), ['c', 'b']);
    assert.equal(again.total, 4);
    assert.equal(again.recordings[0].title, 'Renamed');
  });

  test('a renamed recording keeps its id and its place', () => {
    const held = withPage(NOTHING_LISTED, first, true);
    const renamed = withRenamed(held, recording('b', 200, 'Interview'));
    assert.deepEqual(ids(renamed), ['c', 'b']);
    assert.equal(renamed.recordings[1].title, 'Interview');
    // One not held changes nothing.
    assert.deepEqual(
      withRenamed(held, recording('z', 1)).recordings,
      held.recordings,
    );
  });

  test('the count says how many of how many', () => {
    assert.equal(countWords(0, 0), '0 Recordings');
    assert.equal(countWords(1, 1), '1 Recording');
    assert.equal(countWords(12, 12), '12 Recordings');
    assert.equal(countWords(50, 312), '50 of 312 Recordings');
  });
});

describe('the marks of a selection', () => {
  test('a start and an end after it make a selection', () => {
    const marks = markEnd(markStart(NO_MARKS, 2), 5);
    assert.deepEqual(selectionOf(marks), { from: 2, to: 5 });
    assert.equal(selectionOf(markStart(NO_MARKS, 2)), null);
    assert.equal(selectionOf(markEnd(NO_MARKS, 5)), null);
  });

  test('a mark that would cross the other replaces it', () => {
    const marks = markEnd(markStart(NO_MARKS, 2), 5);
    assert.deepEqual(markStart(marks, 6), { start: 6, end: null });
    assert.deepEqual(markStart(marks, 5), { start: 5, end: null });
    assert.deepEqual(markEnd(marks, 1), { start: null, end: 1 });
    assert.deepEqual(markStart(marks, 3), { start: 3, end: 5 });
    assert.deepEqual(markEnd(marks, 4), { start: 2, end: 4 });
  });

  test('the marks are said in words', () => {
    assert.equal(marksWords(NO_MARKS), 'No selection');
    assert.match(
      marksWords(markStart(NO_MARKS, 2)),
      /^Start marked at 0:02\.0/,
    );
    assert.match(
      marksWords(markEnd(NO_MARKS, 65.25)),
      /^End marked at 1:05\.3/,
    );
    assert.equal(
      marksWords({ start: 5, end: 12.5 }),
      'Selection: 0:05.0 to 0:12.5',
    );
  });
});

describe('which edits can be made', () => {
  test('with a selection inside the recording, all three', () => {
    assert.deepEqual(editOffers(10, 5, { start: 2, end: 6 }), {
      trim: null,
      cutOut: null,
      split: null,
    });
  });

  test('Trim and Cut Out wait for both marks', () => {
    const offers = editOffers(10, 5, { start: 2, end: null });
    assert.equal(offers.trim, NO_SELECTION);
    assert.equal(offers.cutOut, NO_SELECTION);
    assert.equal(offers.split, null);
  });

  test('the whole recording can be neither trimmed to nor cut out', () => {
    const offers = editOffers(10, 5, { start: 0, end: 10 });
    assert.match(offers.trim ?? '', /whole recording/);
    assert.match(offers.cutOut ?? '', /whole recording/);
  });

  test('a selection too short to hear isn’t kept', () => {
    assert.match(
      editOffers(10, 5, { start: 2, end: 2.05 }).trim ?? '',
      /short/,
    );
  });

  test('the playhead at either end splits nothing', () => {
    assert.match(editOffers(10, 0, NO_MARKS).split ?? '', /playhead/);
    assert.match(editOffers(10, 10, NO_MARKS).split ?? '', /playhead/);
    assert.match(editOffers(10, 9.95, NO_MARKS).split ?? '', /playhead/);
  });

  test('a recording whose length isn’t known can’t be edited', () => {
    const offers = editOffers(null, 5, { start: 2, end: 6 });
    assert.equal(typeof offers.trim, 'string');
    assert.equal(typeof offers.cutOut, 'string');
    assert.equal(typeof offers.split, 'string');
  });
});

describe('the playhead and the waveform', () => {
  test('the playhead stays within the recording', () => {
    assert.equal(stepped(5, 1, 10), 6);
    assert.equal(stepped(9.5, 5, 10), 10);
    assert.equal(stepped(0.5, -1, 10), 0);
    assert.equal(stepped(3, 1, 0), 0);
  });

  test('how far through is a share, and 0 for no length', () => {
    assert.equal(shareOf(5, 10), 0.5);
    assert.equal(shareOf(12, 10), 1);
    assert.equal(shareOf(-1, 10), 0);
    assert.equal(shareOf(5, null), 0);
    assert.equal(shareOf(5, 0), 0);
  });

  test('fewer bars keep the loudest of what is under each', () => {
    assert.deepEqual(fewerPeaks([0.1, 0.9, 0.2, 0.3], 2), [0.9, 0.3]);
    assert.deepEqual(fewerPeaks([0, 0, 0, 0, 1, 0], 3), [0, 0, 1]);
    assert.deepEqual(fewerPeaks([0.5, 0.25], 4), [0.5, 0.25]);
    assert.deepEqual(fewerPeaks([0.5], 0), []);
    assert.equal(
      fewerPeaks(
        Array.from({ length: 240 }, () => 0.5),
        48,
      ).length,
      48,
    );
  });
});

describe('the words', () => {
  test('a length is a clock', () => {
    assert.equal(lengthWords(7.4), '0:07');
    assert.equal(lengthWords(760), '12:40');
    assert.equal(lengthWords(3725), '1:02:05');
    assert.equal(lengthWords(null), '–:––');
    assert.equal(lengthWords(Number.NaN), '–:––');
  });

  test('a moment is said to a tenth of a second', () => {
    assert.equal(momentWords(0), '0:00.0');
    assert.equal(momentWords(7.34), '0:07.3');
    assert.equal(momentWords(59.96), '1:00.0');
    assert.equal(momentWords(-1), '0:00.0');
  });

  test('when it was made: today, yesterday, or the date', () => {
    const now = new Date(2026, 10, 20, 15, 0).getTime();
    const at = (...when: [number, number, number, number, number]) =>
      whenWords(new Date(...when).getTime(), now, 'en-GB');
    assert.equal(at(2026, 10, 20, 10, 42), 'Today at 10:42');
    assert.equal(at(2026, 10, 19, 18, 5), 'Yesterday at 18:05');
    assert.equal(at(2026, 10, 3, 11, 0), '3 Nov at 11:00');
    assert.equal(at(2025, 11, 31, 23, 59), '31 Dec 2025 at 23:59');
  });
});

describe('the microphones offered', () => {
  test('real, named microphones, each once', () => {
    assert.deepEqual(
      microphonesOf([
        {
          kind: 'audioinput',
          deviceId: 'default',
          label: 'Default - Desk Mic',
        },
        { kind: 'audioinput', deviceId: 'communications', label: 'Desk Mic' },
        { kind: 'audioinput', deviceId: 'm1', label: ' Desk Mic ' },
        { kind: 'audioinput', deviceId: 'm1', label: 'Desk Mic' },
        { kind: 'audioinput', deviceId: 'm2', label: 'Built-in Microphone' },
        { kind: 'audiooutput', deviceId: 's1', label: 'Speakers' },
        { kind: 'videoinput', deviceId: 'c1', label: 'Camera' },
      ]),
      [
        { id: 'm1', label: 'Desk Mic' },
        { id: 'm2', label: 'Built-in Microphone' },
      ],
    );
  });

  test('none is offered until the microphone is allowed and they have names', () => {
    assert.deepEqual(
      microphonesOf([
        { kind: 'audioinput', deviceId: '', label: '' },
        { kind: 'audioinput', deviceId: 'm1', label: '' },
        { kind: 'audioinput', deviceId: 'x'.repeat(513), label: 'Long' },
      ]),
      [],
    );
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  /** Main's handlers for the library over a core that answers from a
   *  table, noting what it was asked; and the dialog, which gives `picked`. */
  function wired(picked: string | null = null) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const dialogs: (string | null)[] = [];
    const state = {
      folder: FOLDER,
      microphone: { id: 'm1', label: 'Desk Mic' },
    };
    const answers: Record<string, unknown> = {
      'recordingsLibrary.state': state,
      'recordingsLibrary.setFolder': { ...state, folder: `${HOME}/Takes` },
      'recordingsLibrary.setMicrophone': { ...state, microphone: null },
      'recordingsLibrary.list': {
        ready: true,
        problem: null,
        recordings: [recording('a', 1)],
        total: 1,
        next: null,
      },
      'recordingsLibrary.trim': [recording('t', 2)],
      'recordingsLibrary.keep': { kept: true, recording: recording('k', 3) },
    };
    const registry = {
      has: (name: string) => name.startsWith('recordingsLibrary.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        return Object.hasOwn(answers, method)
          ? { result: answers[method] }
          : { result: null };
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
    // The adapter itself, as the app makes it, so the table of channels
    // and the page's origin are checked as they are in the app.
    registerRecordingsIpc({
      ...deps,
      ipcHandle: ipcAdapter(deps),
      home: HOME,
      chooseFolder: async (_page, from) => {
        dialogs.push(from);
        return picked;
      },
    });
    const invoke = (channel: string, url: string, ...args: unknown[]) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn({ senderFrame: { url }, sender: { id: 7 } }, ...args);
    };
    const fromPage = (channel: string, ...args: unknown[]) =>
      invoke(channel, `${appOrigin}/recordings`, ...args);
    return { handlers, asked, dialogs, invoke, fromPage };
  }

  const forbidden = { ok: false, error: { message: 'Forbidden' } };

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(RECORDINGS_IPC).sort(),
    );
    for (const channel of Object.values(RECORDINGS_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(PAGE_CHANNELS[channel].method ?? '', /^recordingsLibrary\./);
    }
  });

  test('the page is told the folder as words, never where it is', async () => {
    const { fromPage } = wired();
    assert.deepEqual(await fromPage(RECORDINGS_IPC.state), {
      ok: true,
      value: {
        folder: '~/Music/Recordings',
        microphone: { id: 'm1', label: 'Desk Mic' },
      },
    });
  });

  test('a folder is chosen in the dialog, opened at the one in use', async () => {
    const { fromPage, asked, dialogs } = wired(`${HOME}/Takes`);
    // What a page sends with it is never looked at.
    const answer = await fromPage(RECORDINGS_IPC.chooseFolder, '/etc');
    assert.deepEqual(dialogs, [FOLDER]);
    assert.deepEqual(asked.at(-1), {
      method: 'recordingsLibrary.setFolder',
      params: { folder: `${HOME}/Takes` },
    });
    assert.deepEqual(answer, {
      ok: true,
      value: { folder: '~/Takes', microphone: { id: 'm1', label: 'Desk Mic' } },
    });
  });

  test('a dialog closed without a choice changes nothing', async () => {
    const { fromPage, asked } = wired(null);
    assert.deepEqual(await fromPage(RECORDINGS_IPC.chooseFolder), {
      ok: true,
      value: null,
    });
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['recordingsLibrary.state'],
    );
  });

  test('each request reaches its method with checked params', async () => {
    const { fromPage, asked } = wired();
    await fromPage(RECORDINGS_IPC.list, null, 5000);
    await fromPage(RECORDINGS_IPC.trim, 'a', 1, 4);
    await fromPage(RECORDINGS_IPC.cutOut, 'a', 1, 4);
    await fromPage(RECORDINGS_IPC.split, 'a', 2);
    await fromPage(RECORDINGS_IPC.rename, 'a', 'Talk');
    await fromPage(RECORDINGS_IPC.keep, 'take-1');
    await fromPage(RECORDINGS_IPC.waveform, 'a', 99999);
    await fromPage(RECORDINGS_IPC.file, 'a');
    await fromPage(RECORDINGS_IPC.transcribe, 'a');
    await fromPage(RECORDINGS_IPC.setMicrophone, null);
    assert.deepEqual(asked, [
      { method: 'recordingsLibrary.list', params: { cursor: null, limit: 50 } },
      {
        method: 'recordingsLibrary.trim',
        params: { id: 'a', start: 1, end: 4 },
      },
      {
        method: 'recordingsLibrary.cutOut',
        params: { id: 'a', start: 1, end: 4 },
      },
      { method: 'recordingsLibrary.split', params: { id: 'a', at: 2 } },
      {
        method: 'recordingsLibrary.rename',
        params: { id: 'a', title: 'Talk' },
      },
      { method: 'recordingsLibrary.keep', params: { id: 'take-1' } },
      {
        method: 'recordingsLibrary.waveform',
        params: { id: 'a', count: WAVE_PEAKS },
      },
      { method: 'recordingsLibrary.file', params: { id: 'a' } },
      { method: 'recordingsLibrary.transcribe', params: { id: 'a' } },
      {
        method: 'recordingsLibrary.setMicrophone',
        params: { microphone: null },
      },
    ]);
  });

  test('a request that isn’t one is refused before the core is asked', async () => {
    const { fromPage, asked } = wired();
    for (const [channel, ...args] of [
      [RECORDINGS_IPC.list, 7],
      [RECORDINGS_IPC.trim, 'a', -1, 4],
      [RECORDINGS_IPC.cutOut, 'a', 1, Number.NaN],
      [RECORDINGS_IPC.split, { id: 'a' }, 2],
      [RECORDINGS_IPC.rename, 'a', { title: 'x' }],
      [RECORDINGS_IPC.keep, ''],
      [RECORDINGS_IPC.waveform, null],
      [RECORDINGS_IPC.file, 'x'.repeat(200)],
      [RECORDINGS_IPC.transcribe],
      [RECORDINGS_IPC.setMicrophone, { id: 'm1' }],
    ] as [string, ...unknown[]][]) {
      assert.deepEqual(await fromPage(channel, ...args), forbidden, channel);
    }
    assert.deepEqual(asked, []);
  });

  test('another page, or one that went elsewhere, gets nothing', async () => {
    const { invoke, asked, dialogs } = wired(`${HOME}/Takes`);
    for (const url of [
      'app://bundle/launcher_window/index.html',
      'https://example.com/',
      `${appOrigin}2/recordings`,
    ]) {
      for (const channel of Object.values(RECORDINGS_IPC)) {
        assert.deepEqual(await invoke(channel, url, 'a', 1, 2), forbidden);
      }
    }
    assert.deepEqual(asked, []);
    assert.deepEqual(dialogs, []);
  });
});
