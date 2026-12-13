// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Notes Folder: what the page may ask of main, what
// it is told of the folder, the example of today's note as a pattern is
// typed, and the refusals: no folder, one that moved, a pattern that isn't
// one, and a dialog closed without a choice.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { registerNotesFolderIpc } from '../../main/notesFolder';
import {
  NOTES_FOLDER_IPC,
  notesFolderOf,
  notesView,
  patternExample,
  patternParam,
  patternRefused,
} from '../../shared/notesFolder';

const HOME = '/Users/sam';
const FOLDER = `${HOME}/Notes`;
const MOVED = 'The notes folder has moved. Choose it again.';
const OFF = { folder: null, pattern: 'YYYY-MM-DD', today: null, problem: null };

describe('what the page is told', () => {
  test('the folder as words from the home folder, never where it is', () => {
    assert.deepEqual(
      notesView(
        {
          folder: FOLDER,
          pattern: 'YYYY-MM-DD',
          today: '2026-12-13.md',
          problem: null,
        },
        HOME,
      ),
      {
        folder: '~/Notes',
        pattern: 'YYYY-MM-DD',
        today: '2026-12-13.md',
        problem: null,
      },
    );
  });

  test('the core’s own words when the folder has moved', () => {
    assert.equal(
      notesView(
        { folder: FOLDER, pattern: 'DD', today: '13.md', problem: MOVED },
        HOME,
      ).problem,
      MOVED,
    );
  });

  test('an answer that isn’t one reads as off', () => {
    for (const answer of [null, 7, [], {}, { folder: '' }, { folder: 3 }]) {
      assert.deepEqual(notesView(answer, HOME), OFF);
    }
  });
});

describe('the name of the day’s note', () => {
  const day = new Date(2026, 11, 3, 9, 30);

  test('today’s name, as the core makes it', () => {
    assert.deepEqual(patternExample('YYYY-MM-DD', day), {
      name: '2026-12-03.md',
      problem: null,
    });
    assert.deepEqual(patternExample('Journal DD.MM.YY', day), {
      name: 'Journal 03.12.26.md',
      problem: null,
    });
  });

  test('a pattern that can’t name a note says why', () => {
    assert.equal(patternExample('', day).name, null);
    assert.equal(patternExample('a/b', day).name, null);
    assert.equal(patternExample('.hidden', day).name, null);
    assert.equal(patternExample(' YYYY', day).name, null);
    assert.equal(patternExample('x'.repeat(65), day).name, null);
    assert.match(patternExample('a/b', day).problem ?? '', /letters, numbers/);
  });

  test('a pattern from the page is text no longer than the core takes', () => {
    assert.equal(patternParam('DD'), 'DD');
    for (const raw of [undefined, null, 4, {}, 'x'.repeat(65)]) {
      assert.throws(() => patternParam(raw), /Invalid request/);
    }
  });

  test('it can’t change while off, or while the folder has to be chosen again', () => {
    assert.equal(patternRefused(OFF), 'Choose a notes folder first.');
    assert.equal(
      patternRefused({ folder: FOLDER, pattern: 'DD', problem: MOVED }),
      MOVED,
    );
    assert.equal(
      patternRefused({ folder: FOLDER, pattern: 'DD', problem: null }),
      null,
    );
    assert.equal(notesFolderOf({ folder: FOLDER }), FOLDER);
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  /** Main's handlers over a core that answers `state` for notes.state,
   *  noting what it was asked; and the dialog, which gives `picked`. */
  function wired(
    state: Record<string, unknown> = {
      folder: FOLDER,
      pattern: 'DD',
      today: '13.md',
      problem: null,
    },
    picked: string | null = null,
  ) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const dialogs: (string | null)[] = [];
    const registry = {
      has: (name: string) => name.startsWith('notes.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        if (method === 'notes.state') return { result: state };
        const { folder, pattern } = params as {
          folder: string | null;
          pattern?: string;
        };
        if (folder === null) return { result: OFF };
        return {
          result: { folder, pattern: pattern ?? 'YYYY-MM-DD', today: 'x.md' },
        };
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
    registerNotesFolderIpc({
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
      invoke(channel, `${appOrigin}/settings`, ...args);
    return { handlers, asked, dialogs, invoke, fromPage };
  }

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(NOTES_FOLDER_IPC).sort(),
    );
    for (const channel of Object.values(NOTES_FOLDER_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(PAGE_CHANNELS[channel].method ?? '', /^notes\./);
    }
  });

  test('another page, or one gone elsewhere, is refused', async () => {
    const { invoke, asked } = wired();
    const answer = await invoke(
      NOTES_FOLDER_IPC.turnOff,
      'app://bundle/launcher_window/index.html',
    );
    assert.equal((answer as { ok: boolean }).ok, false);
    assert.deepEqual(asked, []);
  });

  test('a folder comes from the dialog alone, opened at the one in use', async () => {
    const { fromPage, asked, dialogs } = wired(undefined, `${HOME}/Journal`);
    // What a page sends with it is never looked at.
    const answer = await fromPage(NOTES_FOLDER_IPC.choose, '/etc');
    assert.deepEqual(dialogs, [FOLDER]);
    assert.deepEqual(asked.at(-1), {
      method: 'notes.choose',
      params: { folder: `${HOME}/Journal`, pattern: 'DD' },
    });
    assert.deepEqual(answer, {
      ok: true,
      value: {
        folder: '~/Journal',
        pattern: 'DD',
        today: 'x.md',
        problem: null,
      },
    });
  });

  test('a dialog closed without a choice changes nothing', async () => {
    const { fromPage, asked } = wired(undefined, null);
    assert.deepEqual(await fromPage(NOTES_FOLDER_IPC.choose), {
      ok: true,
      value: null,
    });
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['notes.state'],
    );
  });

  test('a new pattern is kept with the folder the core has', async () => {
    const { fromPage, asked } = wired();
    await fromPage(NOTES_FOLDER_IPC.setPattern, 'YYYY MM DD');
    assert.deepEqual(asked.at(-1), {
      method: 'notes.choose',
      params: { folder: FOLDER, pattern: 'YYYY MM DD' },
    });
  });

  test('a pattern isn’t kept while off, or once the folder has moved', async () => {
    for (const state of [OFF, { ...OFF, folder: FOLDER, problem: MOVED }]) {
      const { fromPage, asked } = wired(state);
      const answer = (await fromPage(NOTES_FOLDER_IPC.setPattern, 'DD')) as {
        ok: boolean;
        error?: { message: string };
      };
      assert.equal(answer.ok, false);
      assert.deepEqual(
        asked.map(({ method }) => method),
        ['notes.state'],
      );
    }
  });

  test('a pattern that isn’t text is refused before the core is asked', async () => {
    const { fromPage, asked } = wired();
    for (const raw of [undefined, 7, { pattern: 'DD' }, 'x'.repeat(65)]) {
      const answer = (await fromPage(NOTES_FOLDER_IPC.setPattern, raw)) as {
        ok: boolean;
      };
      assert.equal(answer.ok, false);
    }
    assert.deepEqual(asked, []);
  });

  test('Turn Off forgets the folder, whatever the page sends', async () => {
    const { fromPage, asked } = wired();
    assert.deepEqual(await fromPage(NOTES_FOLDER_IPC.turnOff, '/etc'), {
      ok: true,
      value: OFF,
    });
    assert.deepEqual(asked, [
      { method: 'notes.choose', params: { folder: null } },
    ]);
  });
});
