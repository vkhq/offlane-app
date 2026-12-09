// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Background: what the core says, as the page is told it, and
// the page's Stop (Quit Offlane) and Restart, refused where they can't be
// done.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  askCore,
  type BackgroundCore,
  backgroundStatus,
  flagOf,
  NO_BACKGROUND,
  registerBackgroundIpc,
  type StartAtLogin,
} from '../../main/background';
import {
  BACKGROUND_IPC,
  backgroundAnswerOf,
  backgroundViewOf,
  byName,
  installLines,
  memoryWords,
} from '../../shared/background';
import {
  appsLine,
  downloadsLine,
  jobsLine,
  sinceWords,
  stoppedJobWords,
} from '../../renderer/settings/background/words';

const status = {
  version: '1.4.1',
  since: 1_700_000_000_000,
  pid: 4242,
  memory: 250 * 1024 * 1024,
  jobs: [
    { principal: { kind: 'app' }, count: 2 },
    { principal: { kind: 'grant', grant: 'grt_1', name: 'Claude' }, count: 1 },
  ],
  downloads: 1,
  connections: [
    { principal: { kind: 'app' }, count: 3 },
    { principal: { kind: 'grant', grant: 'grt_1', name: 'Claude' }, count: 1 },
  ],
  launcher: {
    clipboardHistory: 'on',
    timers: 0,
    lines: ['Clipboard history: on'],
  },
  startedAtLogin: false,
  appOpenFailed: false,
};

/** Start at Login as macOS would keep it, noting what it was asked. */
function fakeLogin(start: 'on' | 'off' | null = 'off') {
  const state = { now: start, set: [] as boolean[], opened: 0 };
  const login: StartAtLogin = {
    now: () => state.now,
    set: (on) => {
      if (state.now === null) throw new Error('Only the installed app');
      state.set.push(on);
      state.now = on ? 'on' : 'off';
    },
    openSettings: async () => void (state.opened += 1),
  };
  return { state, login };
}

/** A core that answers from a table, noting what it was asked. */
function fakeCore(answers: Record<string, unknown>) {
  const asked: { method: string; params: unknown }[] = [];
  const core: BackgroundCore = {
    call: async (method, params) => {
      asked.push({ method, params });
      if (!Object.hasOwn(answers, method)) throw new Error('No method');
      return answers[method];
    },
    installs: () => ['Media Toolkit: 40%'],
  };
  return { core, asked };
}

describe('what Settings › Background shows', () => {
  test('the core’s status, as words and numbers, never its process id', () => {
    const view = backgroundViewOf(status, ['Media Toolkit: 40%']);
    assert.deepEqual(view, {
      where: 'own',
      version: '1.4.1',
      since: 1_700_000_000_000,
      memory: 250 * 1024 * 1024,
      jobs: [
        { by: 'You', count: 2 },
        { by: 'Claude', count: 1 },
      ],
      downloads: 1,
      installs: ['Media Toolkit: 40%'],
      apps: [{ by: 'Claude', count: 1 }],
      doing: ['Clipboard history: on'],
      startedAtLogin: false,
      appOpenFailed: false,
    });
    assert.equal(JSON.stringify(view).includes('4242'), false);
  });

  test('a damaged status shows less, never more', () => {
    assert.deepEqual(backgroundViewOf(null, []), { where: 'away' });
    const view = backgroundViewOf(
      {
        version: 7,
        memory: -1,
        jobs: [{ principal: { kind: 'root' }, count: 9 }, 'x', null],
        connections: 'many',
        launcher: { lines: [1, 'Clipboard history: on'] },
        startedAtLogin: 'yes',
      },
      [],
    );
    assert.ok(view.where === 'own');
    assert.equal(view.version, '');
    assert.equal(view.memory, 0);
    assert.deepEqual(view.jobs, []);
    assert.deepEqual(view.apps, []);
    assert.deepEqual(view.doing, ['Clipboard history: on']);
    assert.equal(view.startedAtLogin, false);
  });

  test('who started something, as the person reads it', () => {
    assert.equal(byName({ kind: 'app' }), 'You');
    assert.equal(byName({ kind: 'launcher' }), 'You');
    assert.equal(byName({ kind: 'grant', name: 'Cursor' }), 'Cursor');
    assert.equal(byName({ kind: 'grant', name: '' }), 'An AI app');
    assert.equal(byName({ kind: 'grant', name: 'x'.repeat(500) })?.length, 200);
    assert.equal(byName({ kind: 'other' }), null);
    assert.equal(byName('app'), null);
  });

  test('Stop’s and Restart’s answers', () => {
    assert.deepEqual(backgroundAnswerOf({ stopping: true }), { done: true });
    assert.deepEqual(
      backgroundAnswerOf({
        stopping: false,
        message: '2 jobs will be stopped.',
        jobs: [
          {
            id: 'a',
            tool: 'compress-video',
            input: 'talk.mov',
            by: { kind: 'app' },
          },
          'x',
        ],
      }),
      {
        done: false,
        message: '2 jobs will be stopped.',
        jobs: [{ tool: 'compress-video', input: 'talk.mov', by: 'You' }],
      },
    );
  });

  test('toolkit and engine downloads under way', () => {
    assert.deepEqual(
      installLines(
        [
          {
            name: 'Media',
            install: { state: 'downloading', received: 40, total: 100 },
          },
          { name: 'PDF', install: { state: 'verifying' } },
          { name: 'OCR', install: { state: 'idle' } },
          { name: 'AI', install: { state: 'error', message: 'No' } },
        ],
        {
          'whisper-small': { state: 'downloading', received: 1, total: 4 },
          nothing: { state: 'checking' },
          'whisper/fr': { state: 'error', message: 'No' },
        },
      ),
      ['Media Toolkit: 40%', 'PDF Toolkit: checking', 'Whisper Small: 25%'],
    );
  });

  test('its words', () => {
    assert.equal(memoryWords(250 * 1024 * 1024), '250 MB');
    assert.equal(memoryWords(1.25 * 1024 * 1024 * 1024), '1.3 GB');
    assert.equal(jobsLine([]), 'None');
    assert.equal(
      jobsLine([
        { by: 'You', count: 2 },
        { by: 'Claude', count: 1 },
      ]),
      '3 jobs: 2 by you, 1 by Claude',
    );
    assert.equal(appsLine([]), 'None');
    assert.equal(
      appsLine([
        { by: 'Claude', count: 1 },
        { by: 'Cursor', count: 2 },
        { by: 'Zed', count: 1 },
      ]),
      'Claude, Cursor and Zed',
    );
    assert.equal(downloadsLine(0), 'None');
    assert.equal(downloadsLine(1), '1 download');
    assert.equal(downloadsLine(3), '3 downloads');
    const now = new Date(2026, 11, 4, 15, 0).getTime();
    assert.match(
      sinceWords(new Date(2026, 11, 4, 10, 42).getTime(), now),
      /^Since 10:42/,
    );
    assert.match(
      sinceWords(new Date(2026, 11, 3, 18, 5).getTime(), now),
      /^Since yesterday, /,
    );
    assert.equal(
      stoppedJobWords(
        { tool: 'compress-video', input: 'talk.mov', by: 'Claude' },
        () => 'Compress Video',
      ),
      'Compress Video: talk.mov, by Claude',
    );
    assert.equal(
      stoppedJobWords(
        { tool: 'x', input: 'a.mov', by: 'You' },
        () => undefined,
      ),
      'A tool: a.mov',
    );
  });
});

describe('Settings › Background’s requests', () => {
  test('with the core in this process there is nothing to stop', async () => {
    assert.deepEqual(await backgroundStatus(null), { where: 'in-app' });
    await assert.rejects(askCore(null, 'core.restart', true), {
      message: NO_BACKGROUND,
    });
  });

  test('a core that can’t be asked shows as away', async () => {
    const { core } = fakeCore({});
    assert.deepEqual(await backgroundStatus(core), { where: 'away' });
  });

  test('Restart asks the core, forcing only when told exactly so', async () => {
    const { core, asked } = fakeCore({
      'core.status': status,
      'core.restart': {
        stopping: false,
        message: '1 job will be stopped.',
        jobs: [],
      },
    });
    assert.equal((await backgroundStatus(core)).where, 'own');
    assert.equal((await askCore(core, 'core.restart', false)).done, false);
    assert.deepEqual(asked.slice(1), [
      { method: 'core.restart', params: { force: false } },
    ]);
    assert.equal(flagOf(true), true);
    assert.equal(flagOf(false), false);
    for (const bad of ['true', 1, null, undefined, {}]) {
      assert.throws(() => flagOf(bad), /Invalid request/);
    }
  });

  test('only the main window’s page is answered, and Stop is Quit Offlane', async () => {
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => unknown
    >();
    const { core, asked } = fakeCore({
      'core.status': status,
      'core.restart': { stopping: true },
    });
    let quits = 0;
    // The person's answer to the quit question: Cancel, then Quit.
    const answers = [false, true];
    registerBackgroundIpc({
      ipcMain: {
        handle: (
          channel: string,
          fn: (event: unknown, ...args: unknown[]) => unknown,
        ) => void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      core: () => core,
      quit: async () => {
        quits += 1;
        return answers.shift() ?? true;
      },
      login: fakeLogin().login,
    });
    const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
    const main = from('app://bundle/main_window/');
    const elsewhere = from('https://example.com/');
    const stop = handlers.get(BACKGROUND_IPC.stop)!;
    assert.deepEqual(await stop(elsewhere), {
      ok: false,
      error: { message: 'Forbidden' },
    });
    assert.equal(quits, 0);
    // Stop runs Quit Offlane, which asks and acts itself: the page is told
    // only whether Offlane is going.
    assert.deepEqual(await stop(main), { ok: true, value: false });
    assert.deepEqual(await stop(main), { ok: true, value: true });
    assert.equal(quits, 2);
    assert.equal(asked.length, 0);
    const restart = handlers.get(BACKGROUND_IPC.restart)!;
    // A force that isn't a boolean is refused before the core is asked.
    const bad = (await restart(main, 'yes')) as { ok: boolean };
    assert.equal(bad.ok, false);
    assert.equal(asked.length, 0);
    assert.deepEqual(await restart(main, true), {
      ok: true,
      value: { done: true },
    });
    assert.equal(quits, 2);
  });

  test('with the core in this process, Stop is refused and nothing quits', async () => {
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => unknown
    >();
    let quits = 0;
    registerBackgroundIpc({
      ipcMain: {
        handle: (
          channel: string,
          fn: (event: unknown, ...args: unknown[]) => unknown,
        ) => void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      core: () => null,
      quit: async () => {
        quits += 1;
        return true;
      },
      login: fakeLogin().login,
    });
    const main = {
      senderFrame: { url: 'app://bundle/main_window/' },
      sender: { id: 1 },
    };
    const answer = (await handlers.get(BACKGROUND_IPC.stop)!(main)) as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(answer.ok, false);
    assert.equal(answer.error?.message, NO_BACKGROUND);
    assert.equal(quits, 0);
  });
});

describe('Start at Login in Settings › Background', () => {
  const setUp = (start: 'on' | 'off' | null = 'off') => {
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => unknown
    >();
    const { state, login } = fakeLogin(start);
    registerBackgroundIpc({
      ipcMain: {
        handle: (
          channel: string,
          fn: (event: unknown, ...args: unknown[]) => unknown,
        ) => void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      // Shown whichever way the core runs: here, in the app's process.
      core: () => null,
      quit: async () => false,
      login,
    });
    const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
    return {
      state,
      main: from('app://bundle/main_window/'),
      elsewhere: from('https://example.com/'),
      get: handlers.get(BACKGROUND_IPC.startAtLogin)!,
      set: handlers.get(BACKGROUND_IPC.setStartAtLogin)!,
      open: handlers.get(BACKGROUND_IPC.openLoginItems)!,
    };
  };

  test('turned on and off, answering how it then stands', async () => {
    const { state, main, get, set } = setUp();
    assert.deepEqual(await get(main), { ok: true, value: 'off' });
    assert.deepEqual(await set(main, true), { ok: true, value: 'on' });
    assert.deepEqual(await set(main, false), { ok: true, value: 'off' });
    assert.deepEqual(state.set, [true, false]);
  });

  test('only a boolean from the main window’s page changes it', async () => {
    const { state, main, elsewhere, set, open } = setUp();
    assert.deepEqual(await set(elsewhere, true), {
      ok: false,
      error: { message: 'Forbidden' },
    });
    assert.deepEqual(await open(elsewhere), {
      ok: false,
      error: { message: 'Forbidden' },
    });
    for (const bad of ['true', 1, null, undefined, {}]) {
      assert.equal(((await set(main, bad)) as { ok: boolean }).ok, false);
    }
    assert.deepEqual(state.set, []);
    assert.equal(state.opened, 0);
  });

  test('in development it shows, but can’t be turned on', async () => {
    const { state, main, get, set } = setUp(null);
    assert.deepEqual(await get(main), { ok: true, value: null });
    const refused = (await set(main, true)) as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(refused.ok, false);
    assert.match(refused.error?.message ?? '', /installed app/);
    assert.deepEqual(state.set, []);
  });

  test('Login Items is opened when asked', async () => {
    const { state, main, open } = setUp();
    assert.deepEqual(await open(main), { ok: true, value: undefined });
    assert.equal(state.opened, 1);
  });
});
