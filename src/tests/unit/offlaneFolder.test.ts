// SPDX-License-Identifier: GPL-3.0-or-later
// The Offlane folder, as main does it for the window: what the page is told
// (words, never where a folder is), that only the folder main showed the
// page can be used, and the refusals: another page, a dialog closed,
// nothing shown yet, a folder that isn't an Offlane folder, the core's own
// refusals, and a password that isn't one. Then what Settings › Offlane
// Folder adds: how the folder stands in full, what is saved and who can
// read it, Move and the old copy it leaves, Check Folder, Stop Using, Show
// in Finder, a new password with the current one or without it, and saving
// results in the folder.
//
// The folder suggested is always a temporary one: the tests give it, as
// main has no default.
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { FOLDER_REFUSALS, OLD_NOTES } from 'offlane-core/shared/folder/api';
import { KINDS } from 'offlane-core/shared/folder/kinds';
import { FOLDER_LINES } from 'offlane-core/shared/folder/launcherCommands';
import { ONE_FILES } from 'offlane-core/shared/folder/oneFiles';
import { PICK_NOTES } from 'offlane-core/shared/folder/pick';
import * as register from 'offlane-core/shared/folder/register';
import {
  FOLDER_STATE_WORDS,
  FOLDER_STATES,
} from 'offlane-core/shared/folder/saving';
import {
  chooseDownloadDir,
  downloadDirDialogOptions,
  settingsForPage,
} from '../../main/downloadDir';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import {
  type FolderDialog,
  folderDialogOptions,
  type FolderDialogPlace,
  registerOfflaneFolderIpc,
  subfoldersOf,
  suggestedFolder,
} from '../../main/offlaneFolder';
import {
  checkedWords,
  damagedWords,
  folderDetailsView,
  FOLDER_OPENING_WORDS,
  folderPageView,
  LOCKED_PARTS,
  listWords,
  MAX_FOLDER_PASSWORD,
  movedWords,
  NEVER_SAVED,
  newerWords,
  notAnOfflaneFolder,
  NOT_SAVED_UNLESS_ON,
  NOTHING_TO_MOVE,
  NOTHING_TO_USE,
  noteWords,
  OFFLANE_FOLDER_IPC,
  OLD_COPY_WORDS,
  oldNote,
  PART_WORDS,
  passwordChangeParam,
  passwordParam,
  pickOf,
  READABLE_PARTS,
  RESULTS_REFUSALS,
  RESULTS_WHILE_MOVING,
  resultsBackWords,
  resultsHereRefusal,
  resultsNotBackWords,
  saveResultsOf,
  savedWords,
  severalOfflaneFolders,
  waitingWords,
  WHEN_TURNED_ON,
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

  test('a folder the core hasn’t read yet is in use, and being opened', () => {
    // As the core answers a folder it was only just given: its path, and
    // none, with words that say there is no folder.
    const view = folderPageView(
      inUse(SUGGESTED, { state: 'none', words: NO_FOLDER.words }),
      HOME,
    );
    assert.equal(view.state, 'migrating');
    assert.equal(view.words, FOLDER_OPENING_WORDS);
    assert.equal(view.where, '~/Offlane');
  });

  test('a folder whose password the core hasn’t checked yet is told so, with its words', () => {
    const words =
      'Offlane hasn’t checked yet whether your Offlane folder has a password.';
    const view = folderPageView(
      inUse(SUGGESTED, { private: 'unknown', privateWords: words }),
      HOME,
    );
    assert.equal(view.private, 'unknown');
    assert.equal(view.privateWords, words);
  });

  test('a password state this app doesn’t know is never taken for none set', () => {
    for (const raw of ['later', 7, null, undefined]) {
      const view = folderPageView(inUse(SUGGESTED, { private: raw }), HOME);
      assert.equal(view.private, 'unknown', String(raw));
    }
    // With no folder, there is nothing to check.
    assert.equal(
      folderPageView({ ...NO_FOLDER, private: 'later' }, HOME).private,
      'no-password',
    );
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

  test('a new password from the page is text the core takes, and nothing more', () => {
    assert.deepEqual(passwordChangeParam({ password: 'long enough' }), {
      password: 'long enough',
    });
    assert.deepEqual(
      passwordChangeParam({ password: 'long enough', current: 'old one' }),
      { password: 'long enough', current: 'old one' },
    );
    for (const raw of [
      undefined,
      null,
      'long enough',
      [],
      {},
      { current: 'old one' },
      { password: '' },
      { password: 'long enough', current: '' },
      { password: 'long enough', current: 7 },
      { password: 'long enough', current: null },
      { password: 'x'.repeat(MAX_FOLDER_PASSWORD + 1) },
      { password: 'long enough', current: 'x'.repeat(MAX_FOLDER_PASSWORD + 1) },
      // Nothing else rides along to the core.
      { password: 'long enough', path: '/etc' },
    ]) {
      assert.throws(() => passwordChangeParam(raw), /Invalid request/);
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
    subfolders = {} as Record<string, string[]>,
    scriptsFolder = undefined as string | null | undefined,
  } = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const dialogs: FolderDialog[] = [];
    const places: FolderDialogPlace[] = [];
    const logged: string[] = [];
    const call = async (method: string, params: unknown): Promise<Answer> => {
      asked.push({ method, params });
      const given = (params ?? {}) as Record<string, unknown>;
      switch (method) {
        case 'folder.state':
          return { result: state };
        case 'settings.get':
          return { result: { toolkitsOnboarded: onboarded } };
        case 'launcher.settings.get':
          // Where the launcher isn't there, as with none of its settings.
          return scriptsFolder === undefined
            ? { error: { code: -32601, message: 'No such method' } }
            : { result: { scriptsFolder } };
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
      has: (name: string) =>
        name.startsWith('folder.') || name === 'launcher.settings.get',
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
      chooseFolder: async (_page, kind, place) => {
        dialogs.push(kind);
        places.push(place);
        return dialog.shift() ?? null;
      },
      reveal: async () => '',
      subfolders: async (folder) => subfolders[folder] ?? [],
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
    return {
      handlers,
      asked,
      dialogs,
      places,
      logged,
      invoke,
      fromPage,
      methods,
    };
  }

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(OFFLANE_FOLDER_IPC).sort(),
    );
    for (const channel of Object.values(OFFLANE_FOLDER_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      // The folder's size is its line of Storage.
      assert.match(
        PAGE_CHANNELS[channel].method ?? '',
        /^(folder\.|storage\.report$)/,
        channel,
      );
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
    // A page can't name a folder to use: anything but a choice of how to
    // open one is refused.
    const named = await fromPage(OFFLANE_FOLDER_IPC.use, '/etc');
    assert.equal(named.ok, false);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.use);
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
    // Used as it was judged: the folder picked, which the core makes its
    // own folder inside.
    const used = await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.equal(used.ok, true);
    assert.ok(
      asked.some(
        ({ params }) =>
          JSON.stringify(params) ===
          JSON.stringify({ path: picked, use: 'inside' }),
      ),
    );
  });

  test('a folder with other things in it is used on the first press', async () => {
    // As the core judges: the folder picked holds other things, so its own
    // folder goes inside, where nothing is yet, which judged alone is a
    // folder to make. Asked to use either, it judges it again first.
    const picked = path.join(HOME, 'Projects');
    const inside = path.join(picked, 'Offlane');
    const { fromPage, asked } = wired({
      judged: {
        [picked]: { use: 'inside', path: inside, notes: [] },
        [inside]: { use: 'make', path: inside, notes: [] },
      },
      dialog: [picked],
    });
    await fromPage(OFFLANE_FOLDER_IPC.change);
    const used = await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.equal(used.error?.message, undefined);
    assert.equal(used.ok, true);
    assert.equal((used.value as { where: string }).where, '~/Projects/Offlane');
    // Once: nothing was refused as changed and asked again.
    const uses = asked.filter(
      ({ method, params }) =>
        method === 'folder.choose' &&
        (params as { use?: string }).use !== undefined,
    );
    assert.deepEqual(uses, [
      { method: 'folder.choose', params: { path: picked, use: 'inside' } },
    ]);
  });

  test('Change…’s dialog promises results to the folder only on a first start', async () => {
    const first = wired({ onboarded: false, dialog: [null] });
    await first.fromPage(OFFLANE_FOLDER_IPC.change);
    assert.deepEqual(first.places, [{ keepsResults: false }]);
    // An install set up before keeps its save folder, from Home or
    // Settings, so the dialog leaves results out.
    const before = wired({ onboarded: true, dialog: [null] });
    await before.fromPage(OFFLANE_FOLDER_IPC.change);
    assert.deepEqual(before.places, [{ keepsResults: true }]);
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
    // Named as the person knows it, so they can tell which they chose.
    assert.equal(answer.error?.message, notAnOfflaneFolder('~/Empty'));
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
      inside: null,
      chosen: '~/Copied',
    });
    // Opened as Keep Both where the page chose nothing, so nothing is lost.
    await fromPage(OFFLANE_FOLDER_IPC.use);
    assert.ok(
      asked.some(
        ({ params }) =>
          JSON.stringify(params) ===
          JSON.stringify({ path: found, use: 'open', clash: 'both' }),
      ),
    );
  });

  test('a folder that holds one Offlane folder by another name stands for it', async () => {
    // The person chose the folder they copied theirs into, and the copy
    // is no longer called Offlane, so the core finds nothing by its name.
    const disk = path.join(HOME, 'Copied');
    const copy = path.join(disk, 'Offlane from Studio');
    const { fromPage, asked } = wired({
      judged: {
        [disk]: { use: 'inside', path: path.join(disk, 'Offlane'), notes: [] },
        [path.join(disk, 'Photos')]: {
          use: 'inside',
          path: path.join(disk, 'Photos', 'Offlane'),
          notes: [],
        },
        [copy]: { use: 'open', path: copy, notes: [] },
        [path.join(disk, 'System Bits')]: 'That folder belongs to macOS.',
      },
      subfolders: { [disk]: ['Offlane from Studio', 'Photos', 'System Bits'] },
      dialog: [disk],
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.equal(answer.error?.message, undefined);
    assert.deepEqual(answer.value, {
      use: 'open',
      where: '~/Copied/Offlane from Studio',
      found: null,
      notes: [],
      inside: null,
      chosen: '~/Copied',
    });
    // The one found is the one used, never the folder chosen.
    await fromPage(OFFLANE_FOLDER_IPC.use);
    const used = asked.filter(
      ({ method, params }) =>
        method === 'folder.choose' &&
        (params as { use?: string }).use !== undefined,
    );
    assert.deepEqual(used, [
      {
        method: 'folder.choose',
        params: { path: copy, use: 'open', clash: 'both' },
      },
    ]);
  });

  test('a folder that holds several Offlane folders asks for the one to open', async () => {
    const disk = path.join(HOME, 'Copied');
    const one = path.join(disk, 'Studio');
    const two = path.join(disk, 'Laptop');
    const { fromPage } = wired({
      judged: {
        [disk]: { use: 'inside', path: path.join(disk, 'Offlane'), notes: [] },
        [one]: { use: 'open', path: one, notes: [] },
        [two]: { use: 'open', path: two, notes: [] },
      },
      subfolders: { [disk]: ['Laptop', 'Studio'] },
      dialog: [disk],
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.equal(answer.error?.message, severalOfflaneFolders('~/Copied'));
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.use)).error?.message,
      NOTHING_TO_USE,
    );
  });

  test('a folder with none inside it says so, by its name', async () => {
    const disk = path.join(HOME, 'Projects');
    const { fromPage } = wired({
      judged: {
        [disk]: { use: 'inside', path: path.join(disk, 'Offlane'), notes: [] },
        [path.join(disk, 'Site')]: {
          use: 'inside',
          path: path.join(disk, 'Site', 'Offlane'),
          notes: [],
        },
      },
      subfolders: { [disk]: ['Site'] },
      dialog: [disk],
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.equal(answer.error?.message, notAnOfflaneFolder('~/Projects'));
  });

  test('only the folders the Finder shows are looked in, links never', async () => {
    const disk = path.join(root, 'looked-in');
    mkdirSync(path.join(disk, 'Shown'), { recursive: true });
    mkdirSync(path.join(disk, '.Hidden'));
    writeFileSync(path.join(disk, 'a file'), '');
    symlinkSync(path.join(disk, 'Shown'), path.join(disk, 'Link'));
    assert.deepEqual(await subfoldersOf(disk), ['Shown']);
    await assert.rejects(subfoldersOf(path.join(disk, 'not there')));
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

  test('the folder’s state says whether the scripts folder is its own, compared whole', async () => {
    const own = path.join(SUGGESTED, 'support', 'scripts');
    const said = async (scriptsFolder: string | null | undefined) => {
      const { fromPage } = wired({ state: inUse(SUGGESTED), scriptsFolder });
      const answer = await fromPage(OFFLANE_FOLDER_IPC.state);
      assert.equal(answer.ok, true);
      return (answer.value as { scriptsInFolder?: unknown }).scriptsInFolder;
    };
    assert.equal(await said(own), true);
    // Another disk's folder of the same names is not it.
    assert.equal(await said(path.join('/Volumes/Work', own)), undefined);
    assert.equal(
      await said('/Volumes/Work/Offlane/support/scripts'),
      undefined,
    );
    assert.equal(await said(null), undefined);
    // Not knowing the launcher's settings is no.
    assert.equal(await said(undefined), undefined);
    // With no folder in use, there is nothing to compare.
    const { fromPage } = wired({ scriptsFolder: own });
    const none = await fromPage(OFFLANE_FOLDER_IPC.state);
    assert.equal(
      (none.value as { scriptsInFolder?: unknown }).scriptsInFolder,
      undefined,
    );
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

// ---- Settings › Offlane Folder

/** The folder in use in these tests: the one suggested, in the home
 *  folder of the tests' own. */
const FOLDER = SUGGESTED;

/** The states in which results may be saved in the folder. */
const RESULTS_STATES = ['ready', 'locked'];
/** Every other state the core has, each of which refuses it. */
const REFUSING_STATES = FOLDER_STATES.filter(
  (state) => !RESULTS_STATES.includes(state),
);

/** Every placement in the core's list of where everything belongs, found
 *  wherever it is nested. */
function placements(value: unknown, found: Record<string, unknown>[] = []) {
  if (Array.isArray(value)) {
    for (const item of value) placements(item, found);
  } else if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.belongs === 'string') found.push(record);
    for (const item of Object.values(record)) placements(item, found);
  }
  return found;
}

/** How the core answers `folder.state` for a folder in use. */
const coreView = (over: Record<string, unknown> = {}) => ({
  path: FOLDER,
  state: 'ready',
  words: FOLDER_STATE_WORDS.ready,
  private: 'saved',
  privateWords: 'What’s private is locked with your password.',
  savedAt: 1_700_000_000_000,
  waiting: 0,
  newer: 0,
  damaged: 0,
  newerIn: [],
  damagedIn: [],
  missingIn: [],
  notes: [],
  moving: null,
  ...over,
});

const NONE = coreView({ path: null, state: 'none', savedAt: null });

const options = (saveFolder: string | null = path.join(FOLDER, 'data')) => ({
  home: HOME,
  suggested: SUGGESTED,
  saveFolder,
});

describe('what Settings is told of the folder', () => {
  test('every path as words from the home folder', () => {
    const view = folderDetailsView(
      coreView({
        moving: { from: FOLDER, to: path.join(HOME, 'Work', 'Offlane') },
      }),
      options(),
    );
    assert.equal(view.where, '~/Offlane');
    assert.equal(view.suggested, '~/Offlane');
    assert.deepEqual(view.moving, {
      from: '~/Offlane',
      to: '~/Work/Offlane',
    });
    assert.deepEqual(view.results, { place: '~/Offlane/data', inFolder: true });
    assert.doesNotMatch(JSON.stringify(view), new RegExp(HOME));
  });

  test('is what the first start is told, and more', () => {
    const answer = coreView({ notes: ['cloud'] });
    const page = folderPageView(answer, HOME);
    const view = folderDetailsView(answer, options());
    for (const [key, value] of Object.entries(page)) {
      assert.deepEqual(view[key as keyof typeof view], value, key);
    }
  });

  test('the old copy of a moved folder as words, and never the folder in use', () => {
    const old = path.join(HOME, 'Old', 'Offlane');
    assert.equal(
      folderDetailsView(coreView({ old }), options()).old,
      '~/Old/Offlane',
    );
    for (const over of [
      {},
      { old: null },
      { old: 7 },
      { old: 'Offlane' },
      { old: `${HOME}/../Old` },
      // The folder in use, a folder inside it, or one it is inside is
      // never offered for the Trash.
      { old: FOLDER },
      { old: path.join(FOLDER, 'data') },
      { old: HOME },
      // With no folder in use there's no old copy to offer.
      { path: null, old },
    ]) {
      assert.equal(
        folderDetailsView(coreView(over), options()).old,
        null,
        JSON.stringify(over),
      );
    }
  });

  test('where results go once it stops, as words, only as the core gives it', () => {
    for (const kind of ['before', 'downloads']) {
      assert.equal(
        folderDetailsView(
          coreView({
            resultsGoBackTo: { path: path.join(HOME, 'Downloads'), kind },
          }),
          options(),
        ).resultsGoBackTo,
        '~/Downloads',
        kind,
      );
    }
    // Outside the home folder, the place is said whole.
    assert.equal(
      folderDetailsView(
        coreView({
          resultsGoBackTo: { path: '/Volumes/Work', kind: 'before' },
        }),
        options(),
      ).resultsGoBackTo,
      '/Volumes/Work',
    );
    for (const over of [
      // Results stay where they are, an older core, or nothing it can say.
      {},
      { resultsGoBackTo: null },
      { resultsGoBackTo: 'downloads' },
      { resultsGoBackTo: { path: path.join(HOME, 'Downloads') } },
      { resultsGoBackTo: { path: path.join(HOME, 'Downloads'), kind: 'x' } },
      { resultsGoBackTo: { path: 'Downloads', kind: 'downloads' } },
      { resultsGoBackTo: { path: 7, kind: 'downloads' } },
      { resultsGoBackTo: { path: `${HOME}/../x`, kind: 'before' } },
      // With no folder in use, there is nothing to stop.
      {
        path: null,
        resultsGoBackTo: { path: path.join(HOME, 'Downloads'), kind: 'before' },
      },
    ]) {
      assert.equal(
        folderDetailsView(coreView(over), options()).resultsGoBackTo,
        null,
        JSON.stringify(over),
      );
    }
  });

  test('Save Results is one of its two places, or not known', () => {
    assert.equal(saveResultsOf({ saveResults: 'folder' }), 'folder');
    assert.equal(saveResultsOf({ saveResults: 'beside' }), 'beside');
    for (const not of [null, undefined, 'beside', [], {}, { saveResults: 1 }]) {
      assert.equal(saveResultsOf(not), null);
    }
    assert.equal(saveResultsOf({ saveResults: 'elsewhere' }), null);
    // Told only where given; left out, it isn't known.
    const options = { home: HOME, suggested: SUGGESTED, saveFolder: null };
    assert.equal(folderDetailsView(null, options).saveResults, null);
    assert.equal(
      folderDetailsView(null, { ...options, saveResults: 'beside' })
        .saveResults,
      'beside',
    );
  });

  test('results outside the folder are said to be', () => {
    const view = folderDetailsView(
      coreView(),
      options(path.join(HOME, 'Downloads')),
    );
    assert.deepEqual(view.results, { place: '~/Downloads', inFolder: false });
    // A folder whose name only starts the same is outside it.
    assert.equal(
      folderDetailsView(coreView(), options(`${FOLDER} Old/data`)).results
        ?.inFolder,
      false,
    );
  });

  test('no folder, or an answer that isn’t one, reads as none, with the suggested one', () => {
    for (const answer of [
      NONE,
      coreView({ path: null }),
      null,
      7,
      'x',
      [],
      {},
      { path: 'Offlane' },
    ]) {
      const view = folderDetailsView(answer, options());
      assert.equal(view.where, null);
      assert.equal(view.state, 'none');
      assert.equal(view.results, null);
      assert.equal(view.moving, null);
      assert.equal(view.old, null);
      assert.equal(view.suggested, '~/Offlane');
    }
  });

  test('counts are counts, and only known states, parts and notes are kept', () => {
    const view = folderDetailsView(
      coreView({
        state: 'teleported',
        words: '',
        private: 'open',
        savedAt: -4,
        waiting: 2.5,
        newer: -1,
        damaged: '3',
        newerIn: ['snippet', 'snippet', 'hologram', 4],
        damagedIn: ['scripts'],
        missingIn: ['learnt', '__proto__'],
        notes: ['cloud', 'cloud', 'moon'],
        moving: { from: FOLDER, to: 'elsewhere' },
      }),
      options(),
    );
    // Still the folder in use, never taken for none.
    assert.equal(view.where, '~/Offlane');
    assert.notEqual(view.state, 'none');
    assert.doesNotMatch(view.words, /No Offlane folder/);
    // Not known, rather than taken for no password, which would ask for one.
    assert.equal(view.private, 'unknown');
    assert.equal(view.savedAt, null);
    assert.deepEqual([view.waiting, view.newer, view.damaged], [0, 0, 0]);
    assert.deepEqual(view.newerIn, ['snippets']);
    assert.deepEqual(view.damagedIn, ['scripts']);
    assert.deepEqual(view.missingIn, [PART_WORDS.learnt]);
    assert.deepEqual(view.notes, [PICK_NOTES.cloud]);
    assert.equal(view.moving, null);
  });

  test('the core’s own words are shown as it says them, or the state’s', () => {
    const away = folderDetailsView(
      coreView({ state: 'away', words: 'Your folder is away.' }),
      options(),
    );
    assert.equal(away.state, 'away');
    assert.equal(away.words, 'Your folder is away.');
    assert.equal(
      folderDetailsView(coreView({ state: 'away', words: 3 }), options()).words,
      FOLDER_STATE_WORDS.away,
    );
  });
});

describe('what is saved, and who can read it', () => {
  test('every part the core saves has words', () => {
    for (const part of [...Object.keys(KINDS), ...Object.keys(ONE_FILES)]) {
      assert.ok(Object.hasOwn(PART_WORDS, part), part);
    }
  });

  test('locked and readable are as the core saves them', () => {
    for (const [kind, { locked }] of Object.entries(KINDS)) {
      const list = locked ? LOCKED_PARTS : READABLE_PARTS;
      assert.ok((list as string[]).includes(kind), kind);
    }
    for (const [file, { locked }] of Object.entries(ONE_FILES)) {
      const list = locked ? LOCKED_PARTS : READABLE_PARTS;
      assert.ok((list as string[]).includes(file), file);
    }
    assert.ok(READABLE_PARTS.includes('scripts'));
    assert.equal(
      READABLE_PARTS.length + LOCKED_PARTS.length,
      Object.keys(PART_WORDS).length,
    );
  });

  test('what stays out until turned on is all the core keeps out so, and nothing else', () => {
    const chosen = placements(Object.values(register)).filter(
      (placement) => placement.onlyWhenChosen === true,
    );
    assert.ok(chosen.length > 0);
    for (const { what } of chosen) {
      assert.ok(Object.hasOwn(WHEN_TURNED_ON, what as string), String(what));
    }
    assert.deepEqual(NOT_SAVED_UNLESS_ON, [
      'clipboard history',
      'what Speak to Type typed',
      'pictures copied',
    ]);
  });

  test('none of it is said never to be saved', () => {
    for (const words of NOT_SAVED_UNLESS_ON) {
      assert.doesNotMatch(NEVER_SAVED.toLowerCase(), new RegExp(words));
    }
    assert.doesNotMatch(NEVER_SAVED, /clipboard|Speak to Type|copied/i);
  });

  test('a list reads as a sentence', () => {
    assert.equal(listWords([]), '');
    assert.equal(listWords(['snippets']), 'Snippets');
    assert.equal(listWords(['a', 'b', 'c']), 'A, b and c');
  });
});

describe('the words Settings shows', () => {
  test('when it was last saved', () => {
    const now = new Date(2026, 11, 16, 15, 0).getTime();
    assert.equal(savedWords(null, now), 'Nothing saved yet');
    assert.match(
      savedWords(new Date(2026, 11, 16, 9, 5).getTime(), now),
      /^Last saved today at /,
    );
    assert.match(
      savedWords(new Date(2026, 11, 1, 9, 5).getTime(), now),
      /^Last saved (?!today)/,
    );
  });

  test('what waits, what needs a newer Offlane, and what couldn’t be read', () => {
    assert.equal(waitingWords(0), '');
    assert.equal(waitingWords(1), '1 change waits to be saved.');
    assert.equal(newerWords(0, []), '');
    assert.equal(
      newerWords(12, ['snippets']),
      '12 things here need a newer version of Offlane (snippets). They’re safe, and will show once you update.',
    );
    assert.equal(damagedWords(0, []), '');
    assert.equal(
      damagedWords(1, []),
      '1 file couldn’t be read. It’s left as it is.',
    );
  });

  test('what Check Folder found', () => {
    assert.match(checkedWords({ takenIn: 0, listsPutRight: 0 }), /matched/);
    assert.equal(
      checkedWords({ takenIn: 2, listsPutRight: 1 }),
      '2 things this Mac lacked were taken back from the folder. 1 list was put right in the launcher.',
    );
    assert.match(checkedWords(null), /matched/);
  });

  test('what a move says of the old folder and of results, never more', () => {
    const said = movedWords({
      done: true,
      old: path.join(HOME, 'Old'),
      results: { path: '/x', moved: true, note: 'Results moved.' },
    });
    assert.match(said ?? '', /old copy stays where it was until you choose/);
    assert.match(said ?? '', /Results moved\.$/);
    // Where the old copy is, the row offering it says: it isn't said twice.
    assert.doesNotMatch(said ?? '', new RegExp(HOME));
    assert.doesNotMatch(said ?? '', /~\/Old/);
    assert.equal(movedWords({ done: true }), null);
  });

  test('what is said of the old copy is a known note, never a place', () => {
    assert.equal(
      oldNote({ note: OLD_NOTES.trashed }, OLD_NOTES.kept),
      OLD_NOTES.trashed,
    );
    for (const answer of [
      null,
      {},
      { note: 7 },
      { note: '' },
      { note: `Moved ${HOME}/Old to the Trash.` },
    ]) {
      assert.equal(oldNote(answer, OLD_NOTES.kept), OLD_NOTES.kept);
    }
    // The row it is asked under names the old copy's place already.
    assert.match(OLD_COPY_WORDS.ask, /^This old copy goes in the Trash\./);
  });
});

describe('saving results in the folder', () => {
  test('only while it is there and written to', () => {
    for (const state of RESULTS_STATES) {
      assert.equal(resultsHereRefusal(state, false), null, state);
    }
  });

  test('every other state says why not, plainly and without a path', () => {
    assert.ok(REFUSING_STATES.length > 0);
    for (const state of REFUSING_STATES) {
      const refusal = resultsHereRefusal(state, false);
      assert.equal(
        refusal,
        RESULTS_REFUSALS[state as keyof typeof RESULTS_REFUSALS],
        state,
      );
      assert.ok(refusal && refusal.length > 0, state);
      assert.doesNotMatch(refusal ?? '', /\//, state);
    }
  });

  test('not while it moves, nor in a state this app doesn’t know', () => {
    assert.equal(resultsHereRefusal('ready', true), RESULTS_WHILE_MOVING);
    assert.equal(
      resultsHereRefusal('teleported', false),
      FOLDER_REFUSALS.notNow,
    );
    assert.equal(resultsHereRefusal(undefined, false), FOLDER_REFUSALS.notNow);
  });
});

describe('Settings’ messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  type Answer = { ok: boolean; value?: unknown; error?: { message: string } };

  const insideAt = path.join(HOME, 'Documents', 'Offlane');

  /**
   * Main's handlers over a core that answers `view` for folder.state,
   * noting what it was asked; the dialog gives `picked`, or each of a list
   * in turn, and Finder notes
   * what it was asked to show. `judge` is what the core makes of a place
   * to move the folder to.
   */
  function wired({
    view = coreView() as Record<string, unknown>,
    picked = null as string | null | (string | null)[],
    judge = (params: { path: string }) => ({
      done: false,
      pick: { use: 'make', path: params.path, notes: [] },
    }),
    refuse = {} as Record<string, string>,
    saveDir = path.join(HOME, 'Downloads'),
    // Where the core puts results back as it lets the folder go, as
    // offlane-core does from 1.62.0; left where they were when not given.
    givenBack = undefined as string | undefined,
    // A folder the core can no longer judge, as it was moved or deleted.
    gone = null as string | null,
    // What Settings › Launcher › Save Results is set to; with none, there
    // is no launcher to say.
    saveResults = 'folder' as 'folder' | 'beside' | null,
  } = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const dialogs: { kind: FolderDialog; from?: string }[] = [];
    const shown: string[] = [];
    const answers: Record<string, (params: never) => unknown> = {
      'folder.state': () => view,
      'folder.choose': (params: { path: string; use?: string }) => {
        if (params.path === gone) throw new Error('That folder isn’t there.');
        return params.use
          ? { done: true, view: coreView({ path: params.path }) }
          : {
              done: false,
              pick: { use: 'make', path: params.path, notes: [] },
            };
      },
      // Asked to move, the core judges the place again, as it was judged
      // before, and refuses one that has changed.
      'folder.move': (params: { path: string; use?: string }) => {
        const judged = judge(params);
        if (!params.use) return judged;
        if (judged.pick.use !== params.use) {
          throw new Error(FOLDER_REFUSALS.changed);
        }
        return {
          done: true,
          view: coreView({ path: judged.pick.path }),
          old: FOLDER,
          results: { path: '/x', moved: true, note: 'Results moved.' },
        };
      },
      'folder.useHere': () => coreView(),
      'folder.setPassword': () => ({
        view: coreView({ private: 'saved' }),
        note: 'If you forget it…',
      }),
      'folder.unlock': () => coreView(),
      'folder.trashOld': () => ({ view: coreView(), note: OLD_NOTES.trashed }),
      'folder.keepOld': () => ({ view: coreView(), note: OLD_NOTES.kept }),
      'folder.check': () => ({
        view: coreView(),
        takenIn: 1,
        listsPutRight: 0,
      }),
      'folder.stop': () => {
        if (givenBack !== undefined) saveDir = givenBack;
        return NONE;
      },
      'settings.get': () => ({
        downloadDir: saveDir,
        toolkitsOnboarded: true,
      }),
      'settings.update': () => ({}),
      ...(saveResults !== null && {
        'launcher.settings.get': () => ({ saveResults }),
      }),
      'storage.report': () => ({
        dataFolder: '~/Library',
        total: 10,
        items: [
          { id: 'history', size: 3, files: 1, location: HOME },
          { id: 'offlane-folder', size: 7, files: 2, location: FOLDER },
        ],
      }),
    };
    const registry = {
      has: (name: string) => Object.hasOwn(answers, name),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        if (Object.hasOwn(refuse, method)) {
          return { error: { code: -32000, message: refuse[method] } };
        }
        return { result: answers[method](params as never) };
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
    const ipc = registerOfflaneFolderIpc({
      ...deps,
      ipcHandle: ipcAdapter(deps),
      home: HOME,
      suggested: SUGGESTED,
      chooseFolder: async (_page, kind, { from }) => {
        dialogs.push({ kind, from });
        return Array.isArray(picked) ? (picked.shift() ?? null) : picked;
      },
      reveal: async (folder) => {
        shown.push(folder);
        return '';
      },
    });
    const invoke = (
      channel: string,
      url: string,
      page: number,
      ...args: unknown[]
    ) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn(
        { senderFrame: { url }, sender: { id: page } },
        ...args,
      ) as Promise<Answer>;
    };
    const fromPage = (channel: string, ...args: unknown[]) =>
      invoke(channel, `${appOrigin}/settings`, 7, ...args);
    const methods = () => asked.map(({ method }) => method);
    return { ipc, asked, methods, dialogs, shown, invoke, fromPage, refuse };
  }

  /** A core that says the Documents folder holds other things, so the
   *  folder goes inside it, and that the place inside, where nothing is
   *  yet, is one to make. */
  const crowded = (params: { path: string }) => ({
    done: false,
    pick:
      params.path === path.dirname(insideAt)
        ? { use: 'inside', path: insideAt, notes: [] }
        : { use: 'make', path: params.path, notes: [] },
  });

  test('how it stands, with where results go, and never a path', async () => {
    const { fromPage, methods } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.details);
    assert.equal(answer.ok, true);
    const view = answer.value as ReturnType<typeof folderDetailsView>;
    assert.equal(view.where, '~/Offlane');
    assert.deepEqual(view.results, { place: '~/Downloads', inFolder: false });
    assert.equal(view.saveResults, 'folder');
    assert.deepEqual(methods(), [
      'folder.state',
      'settings.get',
      'launcher.settings.get',
    ]);
    assert.doesNotMatch(JSON.stringify(answer), new RegExp(HOME));
  });

  test('with no folder, the save folder isn’t asked for', async () => {
    const { fromPage, methods } = wired({ view: NONE });
    const view = (await fromPage(OFFLANE_FOLDER_IPC.details)).value as {
      where: unknown;
      suggested: string;
    };
    assert.equal(view.where, null);
    assert.equal(view.suggested, '~/Offlane');
    // Save Results is: the page says where results go without a folder.
    assert.deepEqual(methods(), ['folder.state', 'launcher.settings.get']);
  });

  test('its size is the folder’s line of Storage, and nothing else', async () => {
    const { fromPage } = wired();
    assert.deepEqual((await fromPage(OFFLANE_FOLDER_IPC.size)).value, {
      bytes: 7,
      files: 2,
    });
  });

  test('a move opens the dialog beside the folder, asks, and then moves', async () => {
    const to = path.join(HOME, 'Work');
    const { fromPage, asked, dialogs } = wired({ picked: to });
    // What a page sends with it is never looked at.
    const answer = await fromPage(OFFLANE_FOLDER_IPC.move, '/etc');
    assert.deepEqual(dialogs, [{ kind: 'move', from: HOME }]);
    assert.deepEqual(answer.value, {
      use: 'make',
      where: '~/Work',
      found: null,
      notes: [],
    });
    // Nothing is moved before the person says Move Here.
    assert.deepEqual(
      asked.filter(({ method }) => method === 'folder.move'),
      [{ method: 'folder.move', params: { path: to } }],
    );
    const done = await fromPage(OFFLANE_FOLDER_IPC.confirmMove, '/etc');
    assert.deepEqual(
      asked.filter(({ method }) => method === 'folder.move')[1],
      {
        method: 'folder.move',
        params: { path: to, use: 'make' },
      },
    );
    const value = done.value as { view: { where: string }; said: string };
    assert.equal(value.view.where, '~/Work');
    assert.match(value.said, /old copy stays where it was.*Results moved\.$/);
    assert.doesNotMatch(JSON.stringify([answer, done]), new RegExp(HOME));
    // Once only.
    const again = await fromPage(OFFLANE_FOLDER_IPC.confirmMove);
    assert.equal(again.error?.message, NOTHING_TO_MOVE);
  });

  test('a place that holds other things is told as the folder made inside it', async () => {
    const { fromPage, asked } = wired({
      picked: path.join(HOME, 'Documents'),
      judge: crowded,
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.move);
    assert.deepEqual(answer.value, {
      use: 'inside',
      where: '~/Documents/Offlane',
      found: null,
      notes: [],
    });
    // Moved on the first press, to the folder picked, which the core
    // judges again as it did.
    const moved = await fromPage(OFFLANE_FOLDER_IPC.confirmMove);
    assert.equal(moved.error?.message, undefined);
    assert.equal(
      (moved.value as { view: { where: string } }).view.where,
      '~/Documents/Offlane',
    );
    assert.deepEqual(
      asked.filter(({ method }) => method === 'folder.move')[1],
      {
        method: 'folder.move',
        params: { path: path.dirname(insideAt), use: 'inside' },
      },
    );
  });

  test('only the page that was asked can move, and only to where it was asked', async () => {
    const { fromPage, invoke, ipc, methods } = wired({
      picked: path.join(HOME, 'Documents'),
      judge: crowded,
    });
    await fromPage(OFFLANE_FOLDER_IPC.move);
    const other = await invoke(
      OFFLANE_FOLDER_IPC.confirmMove,
      `${appOrigin}/settings`,
      8,
    );
    assert.equal(other.error?.message, NOTHING_TO_MOVE);
    // A place to move to is never a folder to use.
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.use)).error?.message,
      NOTHING_TO_USE,
    );
    assert.deepEqual(methods(), ['folder.state', 'folder.move']);
    // Nor is a folder to use a place to move to.
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).error?.message,
      NOTHING_TO_MOVE,
    );
    // A page that goes leaves nothing behind.
    await fromPage(OFFLANE_FOLDER_IPC.move);
    ipc.forgetPage(7);
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).error?.message,
      NOTHING_TO_MOVE,
    );
  });

  test('a dialog closed without a choice forgets the place asked about before', async () => {
    const { fromPage, methods } = wired({
      picked: [path.join(HOME, 'Work'), null],
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.move)).ok, true);
    assert.deepEqual(await fromPage(OFFLANE_FOLDER_IPC.move), {
      ok: true,
      value: null,
    });
    assert.equal(
      (await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).error?.message,
      NOTHING_TO_MOVE,
    );
    assert.equal(
      methods().filter((method) => method === 'folder.move').length,
      1,
    );
  });

  test('with no folder there is nothing to move, and no dialog', async () => {
    const { fromPage, dialogs } = wired({ view: NONE, picked: HOME });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.move);
    assert.equal(answer.error?.message, FOLDER_REFUSALS.none);
    assert.deepEqual(dialogs, []);
  });

  test('Check Folder says what it found', async () => {
    const { fromPage } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.check);
    assert.match((answer.value as { said: string }).said, /^1 thing this Mac/);
  });

  test('Stop Using answers no folder, and forgets where it was to move', async () => {
    const { fromPage, methods } = wired({
      picked: path.join(HOME, 'Documents'),
      judge: crowded,
    });
    await fromPage(OFFLANE_FOLDER_IPC.move);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(
      (answer.value as { view: { where: unknown } }).view.where,
      null,
    );
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).ok, false);
    // Results are saved outside the folder, so they stay where they are.
    assert.deepEqual(methods(), [
      'folder.state',
      'folder.move',
      'folder.state',
      'settings.get',
      'folder.stop',
      'launcher.settings.get',
    ]);
    assert.equal((answer.value as { said: unknown }).said, null);
  });

  test('Stop Using says where the core put results saved in the folder back', async () => {
    const downloads = path.join(HOME, 'Downloads');
    const { fromPage, methods } = wired({
      saveDir: path.join(FOLDER, 'data'),
      givenBack: downloads,
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(answer.ok, true);
    // The core alone sets where results go: main only reads it, before
    // the folder is let go of and after.
    assert.deepEqual(methods(), [
      'folder.state',
      'settings.get',
      'folder.stop',
      'settings.get',
      // Save Results, read once for the view and what is said both.
      'launcher.settings.get',
    ]);
    const done = answer.value as { said: string; view: { where: unknown } };
    assert.equal(done.view.where, null);
    assert.equal(done.said, resultsBackWords('~/Downloads'));
    assert.doesNotMatch(done.said, new RegExp(HOME));
  });

  test('Stop Using says results stay beside the original where Save Results says so', async () => {
    const { fromPage } = wired({
      saveDir: path.join(FOLDER, 'data'),
      givenBack: path.join(HOME, 'Downloads'),
      saveResults: 'beside',
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    const done = answer.value as {
      said: string;
      view: { saveResults: unknown };
    };
    assert.equal(done.view.saveResults, 'beside');
    assert.equal(done.said, resultsBackWords('~/Downloads', 'beside'));
    assert.match(done.said, /^Results keep saving beside the original\./);
    assert.doesNotMatch(done.said, new RegExp(HOME));
  });

  test('results the core couldn’t put back are said beside the original too', async () => {
    const { fromPage } = wired({
      saveDir: path.join(FOLDER, 'data'),
      saveResults: 'beside',
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(
      (answer.value as { said: string }).said,
      resultsNotBackWords('~/Offlane/data', 'beside'),
    );
  });

  test('Save Results is told as it is, and is not known where it can’t be read', async () => {
    for (const save of ['folder', 'beside'] as const) {
      for (const view of [coreView(), NONE]) {
        const { fromPage } = wired({ view, saveResults: save });
        const answer = await fromPage(OFFLANE_FOLDER_IPC.details);
        assert.equal(
          (answer.value as { saveResults: unknown }).saveResults,
          save,
        );
      }
    }
    // No launcher to say: the page is still told how the folder stands.
    const none = await wired({ saveResults: null }).fromPage(
      OFFLANE_FOLDER_IPC.details,
    );
    assert.equal(none.ok, true);
    assert.equal((none.value as { saveResults: unknown }).saveResults, null);
    // One the core refuses to give, or gives as something else.
    const refused = await wired({
      refuse: { 'launcher.settings.get': 'Not now.' },
    }).fromPage(OFFLANE_FOLDER_IPC.details);
    assert.equal(refused.ok, true);
    assert.equal((refused.value as { saveResults: unknown }).saveResults, null);
    // Without it, Stop Using names the place the core gave, as before.
    const stopped = await wired({
      saveDir: path.join(FOLDER, 'data'),
      givenBack: path.join(HOME, 'Downloads'),
      saveResults: null,
    }).fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(
      (stopped.value as { said: string }).said,
      resultsBackWords('~/Downloads'),
    );
  });

  test('where results were saved before the folder is the place said, not the Download Folder', async () => {
    const before = path.join(HOME, 'Pictures', 'Results');
    const { fromPage, methods } = wired({ saveDir: FOLDER, givenBack: before });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.ok(!methods().includes('settings.update'));
    assert.equal(
      (answer.value as { said: string }).said,
      resultsBackWords('~/Pictures/Results'),
    );
  });

  test('a folder whose name only starts the same keeps its results', async () => {
    const { fromPage, methods } = wired({
      saveDir: `${FOLDER} Results`,
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(answer.ok, true);
    assert.ok(!methods().includes('settings.update'));
  });

  test('results the core couldn’t put back are said, with where they still go', async () => {
    const { fromPage, methods } = wired({
      saveDir: path.join(FOLDER, 'data'),
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    // The folder is no longer used all the same.
    assert.equal(answer.ok, true);
    assert.ok(!methods().includes('settings.update'));
    assert.equal(
      (answer.value as { said: string }).said,
      resultsNotBackWords('~/Offlane/data'),
    );
  });

  test('a stop the core refuses leaves where results go as it was', async () => {
    const { fromPage, methods } = wired({
      saveDir: path.join(FOLDER, 'data'),
      refuse: { 'folder.stop': FOLDER_REFUSALS.scriptsNotCopied },
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(answer.ok, false);
    assert.ok(!methods().includes('settings.update'));
  });

  test('a folder whose state can’t be read is still let go of', async () => {
    const { fromPage, methods } = wired({
      saveDir: path.join(FOLDER, 'data'),
      refuse: { 'folder.state': 'The folder couldn’t be read.' },
    });
    await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.ok(methods().includes('folder.stop'));
  });

  test('with no folder in use, Stop Using changes nothing of where results go', async () => {
    const { fromPage, methods } = wired({
      view: NONE,
      saveDir: path.join(FOLDER, 'data'),
    });
    await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.ok(!methods().includes('settings.get'));
    assert.ok(!methods().includes('settings.update'));
  });

  describe('after Stop Using', () => {
    const left = path.join(HOME, 'Work', 'Offlane');
    const suggestedNow = async (
      fromPage: (channel: string) => Promise<Answer>,
    ) =>
      (
        (await fromPage(OFFLANE_FOLDER_IPC.details)).value as {
          suggested: string;
        }
      ).suggested;
    /** Whether Settings is told the folder suggested is the one left. */
    const leftNow = async (fromPage: (channel: string) => Promise<Answer>) =>
      (
        (await fromPage(OFFLANE_FOLDER_IPC.details)).value as {
          suggestedLeft: boolean;
        }
      ).suggestedLeft;

    test('the folder just left is the one suggested, not the usual one', async () => {
      const { fromPage, asked } = wired({ view: coreView({ path: left }) });
      assert.equal(await suggestedNow(fromPage), '~/Offlane');
      assert.equal(await leftNow(fromPage), false);
      const stopped = await fromPage(OFFLANE_FOLDER_IPC.stop);
      const view = (
        stopped.value as { view: { suggested: string; suggestedLeft: boolean } }
      ).view;
      assert.equal(view.suggested, '~/Work/Offlane');
      // So its caption says it is the folder just stopped using.
      assert.equal(view.suggestedLeft, true);
      assert.equal(await suggestedNow(fromPage), '~/Work/Offlane');
      assert.equal(await leftNow(fromPage), true);
      const answer = await fromPage(OFFLANE_FOLDER_IPC.suggest);
      assert.equal((answer.value as { where: string }).where, '~/Work/Offlane');
      assert.deepEqual(asked.at(-1), {
        method: 'folder.choose',
        params: { path: left },
      });
      // Never a path, only words.
      assert.doesNotMatch(JSON.stringify(answer), new RegExp(HOME));
    });

    test('until a folder is used again', async () => {
      const { fromPage } = wired({ view: coreView({ path: left }) });
      await fromPage(OFFLANE_FOLDER_IPC.stop);
      await fromPage(OFFLANE_FOLDER_IPC.suggest);
      assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
      assert.equal(await suggestedNow(fromPage), '~/Offlane');
      assert.equal(await leftNow(fromPage), false);
    });

    test('the usual folder, once left, is said to be the one left', async () => {
      const { fromPage } = wired({
        view: coreView({ path: path.join(HOME, 'Offlane') }),
      });
      await fromPage(OFFLANE_FOLDER_IPC.stop);
      assert.equal(await suggestedNow(fromPage), '~/Offlane');
      assert.equal(await leftNow(fromPage), true);
    });

    test('one the core can no longer judge gives way to the usual one', async () => {
      const { fromPage } = wired({
        view: coreView({ path: left }),
        gone: left,
      });
      await fromPage(OFFLANE_FOLDER_IPC.stop);
      const answer = await fromPage(OFFLANE_FOLDER_IPC.suggest);
      assert.equal(answer.ok, true);
      assert.equal((answer.value as { where: string }).where, '~/Offlane');
      assert.equal(await suggestedNow(fromPage), '~/Offlane');
      assert.equal(await leftNow(fromPage), false);
    });

    test('a stop the core refuses changes nothing suggested', async () => {
      const { fromPage } = wired({
        view: coreView({ path: left }),
        refuse: { 'folder.stop': FOLDER_REFUSALS.scriptsNotCopied },
      });
      await fromPage(OFFLANE_FOLDER_IPC.stop);
      assert.equal(await suggestedNow(fromPage), '~/Offlane');
      assert.equal(await leftNow(fromPage), false);
    });

    test('nor one whose folder couldn’t be read', async () => {
      const { fromPage } = wired({
        refuse: { 'folder.state': 'The folder couldn’t be read.' },
      });
      await fromPage(OFFLANE_FOLDER_IPC.stop);
      const answer = await fromPage(OFFLANE_FOLDER_IPC.suggest);
      assert.equal((answer.value as { where: string }).where, '~/Offlane');
    });
  });

  test('a new password goes to the core with the current one, or without it where forgotten', async () => {
    const { fromPage, asked } = wired();
    const withCurrent = await fromPage(OFFLANE_FOLDER_IPC.changePassword, {
      password: 'a new one here',
      current: 'the old one',
    });
    assert.equal(withCurrent.ok, true);
    const forgotten = await fromPage(OFFLANE_FOLDER_IPC.changePassword, {
      password: 'a new one here',
    });
    assert.equal(forgotten.ok, true);
    assert.deepEqual(asked, [
      {
        method: 'folder.setPassword',
        params: { password: 'a new one here', current: 'the old one' },
      },
      { method: 'folder.setPassword', params: { password: 'a new one here' } },
    ]);
    const value = forgotten.value as {
      view: { private: string };
      note: string;
    };
    assert.equal(value.view.private, 'saved');
    assert.equal(value.note, 'If you forget it…');
    // Neither password is ever answered back.
    assert.doesNotMatch(
      JSON.stringify([withCurrent, forgotten]),
      /a new one here|the old one/,
    );
  });

  test('a new password that isn’t one never reaches the core', async () => {
    const { fromPage, asked } = wired();
    for (const raw of [
      'a new one here',
      { password: '' },
      { password: 'a new one here', current: '' },
      { password: 'a new one here', path: '/etc' },
    ]) {
      const answer = await fromPage(OFFLANE_FOLDER_IPC.changePassword, raw);
      assert.equal(answer.ok, false, JSON.stringify(raw));
    }
    assert.deepEqual(asked, []);
  });

  test('a wrong current password, or a Mac without the key, is said in the core’s words', async () => {
    for (const refusal of [
      'That isn’t this folder’s password',
      FOLDER_REFUSALS.typeCurrent,
      FOLDER_REFUSALS.useHereFirst,
    ]) {
      const { fromPage } = wired({
        refuse: { 'folder.setPassword': refusal },
      });
      const answer = await fromPage(OFFLANE_FOLDER_IPC.changePassword, {
        password: 'a new one here',
      });
      assert.equal(answer.ok, false);
      assert.equal(answer.error?.message, refusal);
    }
  });

  test('the old copy goes in the Trash, or is kept, as the core keeps it, never where a page says', async () => {
    for (const [channel, method, note] of [
      [OFFLANE_FOLDER_IPC.trashOld, 'folder.trashOld', OLD_NOTES.trashed],
      [OFFLANE_FOLDER_IPC.keepOld, 'folder.keepOld', OLD_NOTES.kept],
    ] as const) {
      const { fromPage, asked } = wired();
      const answer = await fromPage(channel, '/etc', { path: '/etc' });
      assert.equal(answer.ok, true, channel);
      const value = answer.value as { view: { where: string }; said: string };
      assert.equal(value.said, note);
      assert.equal(value.view.where, '~/Offlane');
      assert.deepEqual(asked[0], { method, params: undefined });
      assert.doesNotMatch(JSON.stringify(answer), new RegExp(HOME));
    }
  });

  test('an old copy the core won’t put in the Trash is said in its words', async () => {
    for (const refusal of [
      FOLDER_REFUSALS.noOld,
      FOLDER_REFUSALS.oldChanged,
      FOLDER_REFUSALS.oldHoldsResults,
      FOLDER_REFUSALS.notTrashed,
    ]) {
      const { fromPage } = wired({ refuse: { 'folder.trashOld': refusal } });
      const answer = await fromPage(OFFLANE_FOLDER_IPC.trashOld);
      assert.equal(answer.ok, false);
      assert.equal(answer.error?.message, refusal);
    }
  });

  test('a stop the core refuses, as when scripts couldn’t be copied out, is said in its words', async () => {
    const { fromPage } = wired({
      refuse: { 'folder.stop': FOLDER_REFUSALS.scriptsNotCopied },
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(answer.error?.message, FOLDER_REFUSALS.scriptsNotCopied);
  });

  test('a move the core refuses is said in its words, and the place kept to try again', async () => {
    const to = path.join(HOME, 'Work');
    for (const refusal of [
      FOLDER_REFUSALS.noSpace,
      FOLDER_REFUSALS.notMoved,
      FOLDER_REFUSALS.elsewhereForMove,
    ]) {
      const { fromPage, refuse } = wired({ picked: to });
      assert.equal((await fromPage(OFFLANE_FOLDER_IPC.move)).ok, true);
      // The place was judged; the move itself is refused.
      refuse['folder.move'] = refusal;
      const answer = await fromPage(OFFLANE_FOLDER_IPC.confirmMove);
      assert.equal(answer.error?.message, refusal);
      delete refuse['folder.move'];
      assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).ok, true);
    }
  });

  test('Use It on This Mac asks the core', async () => {
    const { fromPage, methods } = wired({
      view: coreView({ state: 'elsewhere' }),
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.useHere)).ok, true);
    assert.equal(methods()[0], 'folder.useHere');
  });

  test('Show in Finder opens the folder in use, and only it', async () => {
    const { fromPage, shown } = wired();
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.reveal, '/etc')).ok, true);
    assert.deepEqual(shown, [FOLDER]);
  });

  test('Show in Finder says why it can’t, with no folder or one away', async () => {
    const none = wired({ view: NONE });
    assert.equal(
      (await none.fromPage(OFFLANE_FOLDER_IPC.reveal)).error?.message,
      FOLDER_REFUSALS.none,
    );
    const away = wired({ view: coreView({ state: 'away' }) });
    assert.equal(
      (await away.fromPage(OFFLANE_FOLDER_IPC.reveal)).error?.message,
      FOLDER_LINES.away,
    );
    assert.deepEqual([...none.shown, ...away.shown], []);
  });

  test('results are saved in the folder’s data, never where a page says', async () => {
    const { fromPage, asked } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.resultsHere, '/etc');
    assert.equal(answer.ok, true);
    assert.deepEqual(
      asked.find(({ method }) => method === 'settings.update'),
      {
        method: 'settings.update',
        params: { downloadDir: path.join(FOLDER, 'data') },
      },
    );
  });

  test('results are saved in a locked folder too', async () => {
    const { fromPage, methods } = wired({
      view: coreView({ state: 'locked' }),
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.resultsHere)).ok, true);
    assert.ok(methods().includes('settings.update'));
  });

  test('results aren’t moved to a folder in any other state, nor while it moves', async () => {
    const cases = [
      ...REFUSING_STATES.map((state) => ({
        view: coreView({ state }),
        said: RESULTS_REFUSALS[state as keyof typeof RESULTS_REFUSALS],
      })),
      {
        view: coreView({ moving: { from: FOLDER, to: path.join(HOME, 'W') } }),
        said: RESULTS_WHILE_MOVING,
      },
      { view: coreView({ state: 'teleported' }), said: FOLDER_REFUSALS.notNow },
      { view: NONE, said: FOLDER_REFUSALS.none },
    ];
    for (const { view, said } of cases) {
      const { fromPage, methods } = wired({ view });
      const answer = await fromPage(OFFLANE_FOLDER_IPC.resultsHere);
      assert.equal(answer.ok, false, String(view.state));
      assert.equal(answer.error?.message, said, String(view.state));
      assert.equal(methods().includes('settings.update'), false);
    }
  });
});

describe('choosing the save folder', () => {
  /** The dialog gives `picked`; the core's settings say `now`. */
  function asked(picked: string | null, now = path.join(HOME, 'Downloads')) {
    const calls: { method: string; params: unknown }[] = [];
    const opened: (string | undefined)[] = [];
    const answer = chooseDownloadDir({
      call: async (method, params) => {
        calls.push({ method, params });
        return method === 'settings.get' ? { downloadDir: now } : {};
      },
      choose: async (from) => {
        opened.push(from);
        return picked;
      },
      home: HOME,
    });
    return { answer, calls, opened };
  }

  test('the folder chosen is kept, and the page is told it only as words', async () => {
    const dir = path.join(HOME, 'Results');
    const { answer, calls, opened } = asked(dir);
    assert.equal(await answer, '~/Results');
    assert.deepEqual(opened, [path.join(HOME, 'Downloads')]);
    assert.deepEqual(calls.at(-1), {
      method: 'settings.update',
      params: { downloadDir: dir },
    });
  });

  test('a folder outside the home folder is told by its name, never where it is', async () => {
    const dir = '/Volumes/Backup/Results';
    const { answer, calls } = asked(dir);
    assert.equal(await answer, 'Results');
    assert.deepEqual(calls.at(-1), {
      method: 'settings.update',
      params: { downloadDir: dir },
    });
  });

  test('Preferences is told the folder in use as the Offlane Folder pane says it', () => {
    const dir = path.join(HOME, 'Downloads');
    const told = settingsForPage(
      { downloadDir: dir, maxConcurrent: 3, preferCompatible: true },
      HOME,
    );
    assert.deepEqual(told, {
      downloadDir: '~/Downloads',
      maxConcurrent: 3,
      preferCompatible: true,
    });
    // The same words as the Offlane Folder pane's for the same folder.
    assert.equal(
      (told as { downloadDir: string }).downloadDir,
      folderDetailsView(coreView(), options(dir)).results?.place,
    );
    assert.doesNotMatch(JSON.stringify(told), new RegExp(HOME));
    // Elsewhere, by its name alone, as the dialog's answer is.
    assert.deepEqual(
      settingsForPage({ downloadDir: '/Volumes/Backup/Results' }, HOME),
      { downloadDir: 'Results' },
    );
    // Anything that isn't settings with a folder is passed on as it is.
    for (const answer of [null, 7, 'x', {}, { downloadDir: 7 }]) {
      assert.deepEqual(settingsForPage(answer, HOME), answer);
    }
  });

  test('both of the settings’ channels tell the page the folder as words', () => {
    const ipc = readFileSync(
      path.join(import.meta.dirname, '../../main/ipc.ts'),
      'utf8',
    );
    for (const channel of ['IPC.getSettings', 'IPC.updateSettings']) {
      const at = ipc.indexOf(`${channel},`);
      assert.ok(at > 0, channel);
      const handler = ipc.slice(at, ipc.indexOf(');\n', at));
      assert.match(
        handler,
        /settingsForPage\(settings, homedir\(\)\)/,
        channel,
      );
    }
  });

  test('a dialog closed without a choice changes nothing', async () => {
    const { answer, calls } = asked(null);
    assert.equal(await answer, null);
    assert.deepEqual(
      calls.map(({ method }) => method),
      ['settings.get'],
    );
  });

  test('the dialog says what is chosen, and its button says Choose', () => {
    const from = path.join(HOME, 'Downloads');
    const options = downloadDirDialogOptions(from);
    assert.equal(options.title, 'Choose a Folder for Results');
    assert.equal(options.message, 'Your results and downloads are saved here.');
    // As the Offlane folder's dialog says it, never macOS's own "Open".
    assert.equal(options.buttonLabel, 'Choose');
    assert.equal(
      options.buttonLabel,
      folderDialogOptions('new', {}, HOME).buttonLabel,
    );
    assert.equal(options.defaultPath, from);
    assert.deepEqual(options.properties, ['openDirectory', 'createDirectory']);
    // With no folder known, it opens where macOS would.
    assert.equal('defaultPath' in downloadDirDialogOptions(undefined), false);
  });

  test('the window’s chooser is shown with those words', () => {
    const ipc = readFileSync(
      path.join(import.meta.dirname, '../../main/ipc.ts'),
      'utf8',
    );
    const handler = ipc.slice(ipc.indexOf('handleFrom(IPC.chooseDownloadDir'));
    assert.match(
      handler.slice(0, 700),
      /const options = downloadDirDialogOptions\(from\);[\s\S]*dialog\.showOpenDialog\(window, options\)[\s\S]*dialog\.showOpenDialog\(options\)/,
    );
  });
});

describe('the folder dialog’s words', () => {
  const home = path.join(tmpdir(), 'home');

  test('a new folder on a first start: results are saved in it', () => {
    const options = folderDialogOptions('new', { keepsResults: false }, home);
    assert.equal(options.title, 'Choose a Folder for Offlane');
    assert.equal(
      options.message,
      'Your results, settings and everything you make are saved here.',
    );
    assert.equal(options.defaultPath, home);
  });

  test('a new folder for an install that keeps its results: they are left out', () => {
    const options = folderDialogOptions('new', { keepsResults: true }, home);
    assert.equal(
      options.message,
      'Your settings and everything you make are saved here.',
    );
    assert.doesNotMatch(options.message ?? '', /results/i);
  });

  test('a move opens where the folder is, and a folder made before at home', () => {
    const from = path.join(home, 'Documents');
    assert.equal(folderDialogOptions('move', { from }, home).defaultPath, from);
    assert.equal(folderDialogOptions('existing', {}, home).defaultPath, home);
  });
});
