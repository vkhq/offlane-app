// SPDX-License-Identifier: GPL-3.0-or-later
// Choosing the Offlane folder, as main does it for the window: what the
// page is told (words, never where a folder is), that only the folder main
// showed the page can be used, and the refusals: another page, a dialog
// closed, nothing shown yet, a folder that isn't an Offlane folder, the
// core's own refusals, and a password that isn't one.
//
// The folder suggested is always a temporary one: the tests give it, as
// main has no default.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { FOLDER_REFUSALS } from 'offlane-core/shared/folder/api';
import { PICK_NOTES } from 'offlane-core/shared/folder/pick';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import {
  type FolderDialog,
  registerOfflaneFolderIpc,
  suggestedFolder,
} from '../../main/offlaneFolder';
import {
  folderPageView,
  MAX_FOLDER_PASSWORD,
  NOT_AN_OFFLANE_FOLDER,
  NOTHING_TO_USE,
  noteWords,
  OFFLANE_FOLDER_IPC,
  passwordParam,
  pickOf,
} from '../../shared/offlaneFolder';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-folder-')));
after(() => rmSync(root, { recursive: true, force: true }));

/** A home folder of its own, in the temporary folder. */
const HOME = path.join(root, 'home');
const SUGGESTED = path.join(HOME, 'Offlane');

/** How the core answers `folder.state` with no folder. */
const NO_FOLDER = {
  path: null,
  state: 'none',
  words: 'No Offlane folder yet.',
  private: 'no-password',
  privateWords: 'Snippets … until you set a password.',
  savedAt: null,
  waiting: 0,
  newer: 0,
  damaged: 0,
  newerIn: [],
  damagedIn: [],
  missingIn: [],
  notes: [],
  moving: null,
};

/** The core's view of a folder in use at `folder`. */
const inUse = (folder: string, over: Record<string, unknown> = {}) => ({
  ...NO_FOLDER,
  path: folder,
  state: 'ready',
  words: 'Saved to your Offlane folder.',
  ...over,
});

describe('what the page is told', () => {
  test('the folder as words from the home folder, never where it is', () => {
    const view = folderPageView(
      inUse(SUGGESTED, { notes: ['cloud', 'asks', 'cloud', 'later'] }),
      HOME,
    );
    assert.deepEqual(view, {
      state: 'ready',
      words: 'Saved to your Offlane folder.',
      private: 'no-password',
      privateWords: 'Snippets … until you set a password.',
      where: '~/Offlane',
      notes: [PICK_NOTES.cloud, PICK_NOTES.asks],
    });
  });

  test('no folder, or an answer that isn’t one, reads as none', () => {
    for (const answer of [null, 7, [], {}, NO_FOLDER, { path: 'Offlane' }]) {
      const view = folderPageView(answer, HOME);
      assert.equal(view.state, 'none');
      assert.equal(view.where, null);
    }
  });

  test('a state this app doesn’t know is never taken for none', () => {
    const view = folderPageView(inUse(SUGGESTED, { state: 'later' }), HOME);
    assert.notEqual(view.state, 'none');
    assert.equal(view.where, '~/Offlane');
  });

  test('a note this app doesn’t know is left out', () => {
    assert.deepEqual(noteWords(['other-disk', 'synced', 3]), [
      PICK_NOTES['other-disk'],
    ]);
    assert.deepEqual(noteWords('cloud'), []);
  });

  test('a pick is only one the core could have made', () => {
    const pick = { use: 'make', path: SUGGESTED, notes: ['cloud'] };
    assert.deepEqual(pickOf({ done: false, pick }), pick);
    for (const answer of [
      null,
      { done: true, pick },
      { done: false, pick: { ...pick, use: 'refused' } },
      { done: false, pick: { ...pick, path: 'Offlane' } },
      { done: false, pick: { ...pick, path: `${HOME}/../x` } },
    ]) {
      assert.equal(pickOf(answer), null);
    }
  });

  test('a password from the page is text the core takes', () => {
    assert.equal(passwordParam('long enough'), 'long enough');
    for (const raw of [
      undefined,
      null,
      7,
      {},
      '',
      'x'.repeat(MAX_FOLDER_PASSWORD + 1),
    ]) {
      assert.throws(() => passwordParam(raw), /Invalid request/);
    }
  });

  test('the folder suggested is beside the home folder’s own', () => {
    assert.equal(suggestedFolder(HOME, false), path.join(HOME, 'Offlane'));
    // A development run keeps a folder of its own.
    assert.equal(suggestedFolder(HOME, true), path.join(HOME, 'Offlane Dev'));
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  type Answer =
    | { result: unknown }
    | { error: { code: number; message: string } };

  /**
   * Main's handlers over a fake core. `judged` says what the core makes of
   * each folder, by path; one not listed is refused. `dialog` is what the
   * dialog gives, in turn.
   */
  function wired({
    judged = {
      [SUGGESTED]: { use: 'make', path: SUGGESTED, notes: [] },
    } as Record<string, Record<string, unknown> | string>,
    dialog = [] as (string | null)[],
    onboarded = false,
    state = NO_FOLDER as Record<string, unknown>,
    using = null as Answer | null,
    saveFolder = null as Answer | null,
  } = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const dialogs: FolderDialog[] = [];
    const logged: string[] = [];
    const call = async (method: string, params: unknown): Promise<Answer> => {
      asked.push({ method, params });
      const given = (params ?? {}) as Record<string, unknown>;
      switch (method) {
        case 'folder.state':
          return { result: state };
        case 'settings.get':
          return { result: { toolkitsOnboarded: onboarded } };
        case 'settings.update':
          return saveFolder ?? { result: {} };
        case 'folder.choose': {
          const judgement = judged[given.path as string];
          if (typeof judgement === 'string' || judgement === undefined) {
            return {
              error: { code: -32000, message: judgement ?? 'Refused.' },
            };
          }
          if (given.use === undefined) {
            return { result: { done: false, pick: judgement } };
          }
          if (using) return using;
          if (given.use !== judgement.use) {
            return {
              error: { code: -32000, message: FOLDER_REFUSALS.changed },
            };
          }
          return {
            result: { done: true, view: inUse(judgement.path as string) },
          };
        }
        case 'folder.setPassword':
          return {
            result: {
              view: inUse(SUGGESTED, { private: 'saved' }),
              note: 'If you forget it…',
            },
          };
        case 'folder.unlock':
          return { result: inUse(SUGGESTED, { private: 'saved' }) };
        default:
          return { error: { code: -32601, message: 'No such method' } };
      }
    };
    const registry = {
      has: (name: string) => name.startsWith('folder.'),
      call: (method: string, _ctx: unknown, params: unknown) =>
        call(method, params),
    };
    const ipcMain = {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    };
    const deps = {
      ipcMain: ipcMain as never,
      registry: registry as never,
      appOrigin,
    };
    registerOfflaneFolderIpc({
      ...deps,
      ipcHandle: ipcAdapter(deps),
      home: HOME,
      suggested: SUGGESTED,
      chooseFolder: async (_page, kind) => {
        dialogs.push(kind);
        return dialog.shift() ?? null;
      },
      log: (line) => logged.push(line),
    });
    const invoke = (
      channel: string,
      url: string,
      page: number,
      ...args: unknown[]
    ) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn({ senderFrame: { url }, sender: { id: page } }, ...args);
    };
    /** Sends from the main window's page, window 7 unless said. */
    const fromPage = (channel: string, ...args: unknown[]) =>
      invoke(channel, `${appOrigin}/`, 7, ...args) as Promise<{
        ok: boolean;
        value?: unknown;
        error?: { message: string };
      }>;
    const methods = () => asked.map(({ method }) => method);
    return { handlers, asked, dialogs, logged, invoke, fromPage, methods };
  }

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(OFFLANE_FOLDER_IPC).sort(),
    );
    for (const channel of Object.values(OFFLANE_FOLDER_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(PAGE_CHANNELS[channel].method ?? '', /^folder\./);
    }
  });

  test('the launcher’s page reaches no folder method, so it never waits on one', () => {
    for (const [channel, { page, method }] of Object.entries(PAGE_CHANNELS)) {
      if (page !== 'main') {
        assert.doesNotMatch(method ?? '', /^folder\./, channel);
      }
    }
  });

  test('another page, or one gone elsewhere, is refused', async () => {
    const { invoke, asked, dialogs } = wired({ dialog: [SUGGESTED] });
    for (const channel of Object.values(OFFLANE_FOLDER_IPC)) {
      const answer = (await invoke(
        channel,
        'app://bundle/launcher_window/index.html',
        7,
        'long enough',
      )) as { ok: boolean };
      assert.equal(answer.ok, false, channel);
    }
    assert.deepEqual(asked, []);
    assert.deepEqual(dialogs, []);
  });

  test('the folder suggested is judged, and told as words', async () => {
    const { fromPage, asked } = wired({
      judged: {
        [SUGGESTED]: { use: 'make', path: SUGGESTED, notes: ['asks'] },
      },
    });
    // What a page sends with it is never looked at.
    const answer = await fromPage(OFFLANE_FOLDER_IPC.suggest, '/etc');
    assert.deepEqual(asked, [
      { method: 'folder.choose', params: { path: SUGGESTED } },
    ]);
    assert.deepEqual(answer, {
      ok: true,
      value: {
        use: 'make',
        where: '~/Offlane',
        found: null,
        notes: [PICK_NOTES.asks],
      },
    });
  });

  test('Use This Folder uses the one shown, as it was judged', async () => {
    const { fromPage, asked } = wired();
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.use, '/etc');
    assert.equal(answer.ok, true);
    assert.deepEqual(
      asked.find(
        ({ method, params }) =>
          method === 'folder.choose' &&
          (params as { use?: string }).use !== undefined,
      ),
      { method: 'folder.choose', params: { path: SUGGESTED, use: 'make' } },
    );
    assert.equal(
      (answer.value as { where: string; state: string }).where,
      '~/Offlane',
    );
  });

  test('Use This Folder with nothing shown is refused before the core', async () => {
    const { fromPage, methods } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.equal(answer.ok, false);
    assert.equal(answer.error?.message, NOTHING_TO_USE);
    assert.deepEqual(methods(), []);
  });

  test('a folder shown to one page can’t be used by another', async () => {
    const { fromPage, invoke } = wired();
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    const other = (await invoke(
      OFFLANE_FOLDER_IPC.use,
      `${appOrigin}/`,
      8,
    )) as { ok: boolean };
    assert.equal(other.ok, false);
  });

  test('a folder is used once: Use again has nothing to use', async () => {
    const { fromPage } = wired();
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
    const again = await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.equal(again.error?.message, NOTHING_TO_USE);
  });

  test('a new install’s results go to the folder’s data', async () => {
    const { fromPage, asked } = wired({ onboarded: false });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.deepEqual(asked.at(-1), {
      method: 'settings.update',
      params: { downloadDir: path.join(SUGGESTED, 'data') },
    });
  });

  test('an install set up before keeps its save folder', async () => {
    const { fromPage, methods } = wired({ onboarded: true });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
    assert.ok(!methods().includes('settings.update'));
  });

  test('a save folder that can’t change leaves the folder in use', async () => {
    const { fromPage, logged } = wired({
      saveFolder: { error: { code: -32000, message: 'Not a folder.' } },
    });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
    assert.equal(logged.length, 1);
    assert.doesNotMatch(logged[0], new RegExp(root));
  });

  test('the core’s refusal is said in its words, and the folder kept to try again', async () => {
    const { fromPage, methods } = wired({
      using: { error: { code: -32000, message: FOLDER_REFUSALS.busy } },
    });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    const first = await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.equal(first.error?.message, FOLDER_REFUSALS.busy);
    const second = await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.equal(second.error?.message, FOLDER_REFUSALS.busy);
    // Asked of the core both times, never refused here for want of one.
    assert.equal(methods().filter((one) => one === 'folder.choose').length, 3);
    assert.ok(!methods().includes('settings.update'));
  });

  test('a folder the core refuses is said in its words, and the one shown kept', async () => {
    const refused = path.join(root, 'system');
    const { fromPage, asked } = wired({
      judged: {
        [SUGGESTED]: { use: 'make', path: SUGGESTED, notes: [] },
        [refused]: 'That folder belongs to macOS. Choose one of your own.',
      },
      dialog: [refused],
    });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.change);
    assert.equal(
      answer.error?.message,
      'That folder belongs to macOS. Choose one of your own.',
    );
    // The page still shows the folder suggested, and that is what is used.
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
    assert.ok(
      asked.some(
        ({ params }) =>
          JSON.stringify(params) ===
          JSON.stringify({ path: SUGGESTED, use: 'make' }),
      ),
    );
    assert.ok(
      !asked.some(
        ({ params }) =>
          (params as { path?: string })?.path === refused &&
          (params as { use?: string }).use !== undefined,
      ),
    );
  });

  test('nothing is used before a folder is shown, even after a refusal', async () => {
    const refused = path.join(root, 'system');
    const { fromPage } = wired({
      judged: { [refused]: 'Refused.' },
      dialog: [refused],
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.change)).ok, false);
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.use)).error?.message,
      NOTHING_TO_USE,
    );
  });

  test('Change… judges the folder chosen in the dialog, and shows it', async () => {
    const picked = path.join(HOME, 'Documents');
    const inside = path.join(picked, 'Offlane');
    const { fromPage, dialogs, asked } = wired({
      judged: {
        [picked]: { use: 'inside', path: inside, notes: ['asks'] },
      },
      dialog: [picked],
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.change);
    assert.deepEqual(dialogs, ['new']);
    assert.deepEqual(answer.value, {
      use: 'inside',
      where: '~/Documents/Offlane',
      found: null,
      notes: [PICK_NOTES.asks],
    });
    await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.ok(
      asked.some(
        ({ params }) =>
          JSON.stringify(params) ===
          JSON.stringify({ path: inside, use: 'inside' }),
      ),
    );
  });

  test('a dialog closed without a choice keeps the folder shown', async () => {
    const { fromPage, asked } = wired({ dialog: [null] });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    assert.deepEqual(await fromPage(OFFLANE_FOLDER_IPC.change), {
      ok: true,
      value: null,
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
    assert.ok(
      asked.some(
        ({ params }) =>
          JSON.stringify(params) ===
          JSON.stringify({ path: SUGGESTED, use: 'make' }),
      ),
    );
  });

  test('I Already Have one takes only an Offlane folder', async () => {
    const empty = path.join(HOME, 'Empty');
    const { fromPage, dialogs } = wired({
      judged: { [empty]: { use: 'make', path: empty, notes: [] } },
      dialog: [empty],
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.deepEqual(dialogs, ['existing']);
    assert.equal(answer.error?.message, NOT_AN_OFFLANE_FOLDER);
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.use)).error?.message,
      NOTHING_TO_USE,
    );
  });

  test('a folder that holds an Offlane folder stands for it', async () => {
    const disk = path.join(HOME, 'Copied');
    const found = path.join(disk, 'Offlane');
    const { fromPage, asked } = wired({
      judged: {
        [disk]: { use: 'inside', path: `${found} 2`, found, notes: [] },
        [found]: { use: 'open', path: found, notes: ['cloud'] },
      },
      dialog: [disk],
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.deepEqual(answer.value, {
      use: 'open',
      where: '~/Copied/Offlane',
      found: null,
      notes: [PICK_NOTES.cloud],
    });
    await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.ok(
      asked.some(
        ({ params }) =>
          JSON.stringify(params) ===
          JSON.stringify({ path: found, use: 'open' }),
      ),
    );
  });

  test('a password is sent only when it is text the core takes', async () => {
    const { fromPage, asked } = wired();
    for (const raw of [undefined, 7, { password: 'long enough' }, '']) {
      for (const channel of [
        OFFLANE_FOLDER_IPC.setPassword,
        OFFLANE_FOLDER_IPC.unlock,
      ]) {
        assert.equal((await fromPage(channel, raw)).ok, false, channel);
      }
    }
    assert.deepEqual(asked, []);
    const set = await fromPage(OFFLANE_FOLDER_IPC.setPassword, 'long enough');
    assert.deepEqual(asked.at(-1), {
      method: 'folder.setPassword',
      params: { password: 'long enough' },
    });
    assert.equal(
      (set.value as { note: string; view: { private: string } }).view.private,
      'saved',
    );
    const unlocked = await fromPage(OFFLANE_FOLDER_IPC.unlock, 'long enough');
    assert.equal((unlocked.value as { private: string }).private, 'saved');
  });

  test('no answer to the page holds where a folder is', async () => {
    const found = path.join(HOME, 'Copied', 'Offlane');
    const { fromPage } = wired({
      judged: {
        [SUGGESTED]: { use: 'make', path: SUGGESTED, notes: ['other-disk'] },
        [found]: { use: 'open', path: found, notes: [] },
      },
      dialog: [found],
      state: inUse(SUGGESTED),
    });
    const answers = [
      await fromPage(OFFLANE_FOLDER_IPC.state),
      await fromPage(OFFLANE_FOLDER_IPC.suggest),
      await fromPage(OFFLANE_FOLDER_IPC.open),
      await fromPage(OFFLANE_FOLDER_IPC.use),
      await fromPage(OFFLANE_FOLDER_IPC.setPassword, 'long enough'),
      await fromPage(OFFLANE_FOLDER_IPC.unlock, 'long enough'),
    ];
    for (const answer of answers) {
      assert.equal(answer.ok, true);
      assert.ok(!JSON.stringify(answer).includes(root), JSON.stringify(answer));
    }
  });
});
