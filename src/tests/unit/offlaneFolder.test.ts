// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder: what the page is told of the folder (never a
// path), the words it shows, and what it may ask of main: a folder only
// from the dialog or the one suggested, confirmed by the same page before
// it is used, and once; passwords checked before the core is asked; and the
// refusals: no folder, a folder away, a dialog closed, another page.
//
// Every folder here is in a temporary folder, which is the home folder the
// handlers are given: no test can reach a real Offlane folder.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { FOLDER_REFUSALS } from 'offlane-core/shared/folder/api';
import { KINDS } from 'offlane-core/shared/folder/kinds';
import { FOLDER_LINES } from 'offlane-core/shared/folder/launcherCommands';
import { ONE_FILES } from 'offlane-core/shared/folder/oneFiles';
import { MIN_FOLDER_PASSWORD } from 'offlane-core/shared/folder/password';
import { PICK_NOTES } from 'offlane-core/shared/folder/pick';
import * as register from 'offlane-core/shared/folder/register';
import {
  FOLDER_STATE_WORDS,
  FOLDER_STATES,
} from 'offlane-core/shared/folder/saving';

import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { chooseDownloadDir } from '../../main/downloadDir';
import { registerOfflaneFolderIpc } from '../../main/offlaneFolder';
import { Confirm } from '../../renderer/settings/folder/OfflaneFolder';
import {
  checkedWords,
  damagedWords,
  folderView,
  LOCKED_PARTS,
  listWords,
  MAX_PASSWORD,
  movedWords,
  NEVER_SAVED,
  newerWords,
  NOT_SAVED_UNLESS_ON,
  OFFLANE_FOLDER_IPC,
  PART_WORDS,
  passwordParam,
  pickOf,
  READABLE_PARTS,
  RESULTS_REFUSALS,
  RESULTS_WHILE_MOVING,
  resultsHereRefusal,
  savedWords,
  waitingWords,
  WHEN_TURNED_ON,
} from '../../shared/offlaneFolder';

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

// A home folder of the tests' own, as macOS gives it: through its link.
const HOME = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-home-')));
after(() => rmSync(HOME, { recursive: true, force: true }));

const FOLDER = path.join(HOME, 'Offlane');
const SUGGESTED = path.join(HOME, 'Offlane');
const PASSWORD = 'correct horse battery';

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

describe('what the page is told of the folder', () => {
  test('every path as words from the home folder', () => {
    const view = folderView(
      coreView({
        moving: { from: FOLDER, to: path.join(HOME, 'Work', 'Offlane') },
      }),
      options(),
    );
    assert.equal(view.place, '~/Offlane');
    assert.equal(view.suggested, '~/Offlane');
    assert.deepEqual(view.moving, {
      from: '~/Offlane',
      to: '~/Work/Offlane',
    });
    assert.deepEqual(view.results, { place: '~/Offlane/data', inFolder: true });
    assert.doesNotMatch(JSON.stringify(view), new RegExp(HOME));
  });

  test('results outside the folder are said to be', () => {
    const view = folderView(coreView(), options(path.join(HOME, 'Downloads')));
    assert.deepEqual(view.results, { place: '~/Downloads', inFolder: false });
    // A folder whose name only starts the same is outside it.
    assert.equal(
      folderView(coreView(), options(`${FOLDER} Old/data`)).results?.inFolder,
      false,
    );
  });

  test('no folder reads as none, with the suggested one, whatever else it says', () => {
    const view = folderView(NONE, options());
    assert.equal(view.place, null);
    assert.equal(view.state, 'none');
    assert.equal(view.results, null);
    assert.equal(folderView(coreView({ path: null }), options()).state, 'none');
  });

  test('an answer that isn’t one reads as no folder', () => {
    for (const answer of [null, 7, 'x', [], {}, { path: 'Offlane' }]) {
      const view = folderView(answer, options());
      assert.equal(view.place, null);
      assert.equal(view.state, 'none');
      assert.equal(view.words, FOLDER_STATE_WORDS.none);
    }
  });

  test('counts are counts, and only known states, parts and notes are kept', () => {
    const view = folderView(
      coreView({
        state: 'teleported',
        words: 'x'.repeat(501),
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
    // Still the folder in use, in a state nothing is asked in.
    assert.equal(view.place, '~/Offlane');
    assert.equal(view.state, 'none');
    assert.doesNotMatch(view.words, /No Offlane folder/);
    assert.ok(view.words.length <= 500);
    assert.equal(view.private, 'no-password');
    assert.equal(view.savedAt, null);
    assert.deepEqual([view.waiting, view.newer, view.damaged], [0, 0, 0]);
    assert.deepEqual(view.newerIn, ['snippets']);
    assert.deepEqual(view.damagedIn, ['scripts']);
    assert.deepEqual(view.missingIn, [PART_WORDS.learnt]);
    assert.deepEqual(view.notes, [PICK_NOTES.cloud]);
    assert.equal(view.moving, null);
  });

  test('the core’s own words are shown as it says them', () => {
    const view = folderView(
      coreView({ state: 'away', words: FOLDER_STATE_WORDS.away }),
      options(),
    );
    assert.equal(view.state, 'away');
    assert.equal(view.words, FOLDER_STATE_WORDS.away);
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

describe('the words the page shows', () => {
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
    const said = movedWords(
      {
        done: true,
        old: path.join(HOME, 'Old'),
        results: { path: '/x', moved: true, note: 'Results moved.' },
      },
      HOME,
    );
    assert.match(said ?? '', /still at ~\/Old\./);
    assert.match(said ?? '', /Results moved\.$/);
    assert.doesNotMatch(said ?? '', new RegExp(HOME));
    assert.equal(movedWords({ done: true }, HOME), null);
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

describe('a picked place', () => {
  test('an empty one is used without asking again', () => {
    assert.deepEqual(
      pickOf(
        { done: false, pick: { use: 'make', path: FOLDER, notes: [] } },
        HOME,
      ),
      { pending: { path: FOLDER, use: 'make' }, ask: null },
    );
  });

  test('one with other things, or an Offlane folder, is asked about in words', () => {
    const inside = pickOf(
      {
        done: false,
        pick: {
          use: 'inside',
          path: path.join(HOME, 'Documents', 'Offlane'),
          found: path.join(HOME, 'Documents', 'Old', 'Offlane'),
          notes: ['cloud'],
        },
      },
      HOME,
    );
    assert.deepEqual(inside?.ask, {
      use: 'inside',
      place: '~/Documents/Offlane',
      found: '~/Documents/Old/Offlane',
      notes: [PICK_NOTES.cloud],
    });
    const open = pickOf(
      { done: false, pick: { use: 'open', path: FOLDER, notes: [] } },
      HOME,
    );
    assert.deepEqual(open?.ask, { use: 'open', place: '~/Offlane', notes: [] });
  });

  test('an answer that isn’t a pick is none', () => {
    for (const answer of [
      null,
      { done: true, view: {} },
      { done: false, pick: { use: 'refused', path: FOLDER } },
      { done: false, pick: { use: 'make', path: 'relative' } },
      { done: false, pick: null },
    ]) {
      assert.equal(pickOf(answer, HOME), null);
    }
  });
});

describe('a password from the page', () => {
  test('is text of a sound length', () => {
    for (const raw of [
      undefined,
      null,
      7,
      {},
      '',
      'x'.repeat(MAX_PASSWORD + 1),
    ]) {
      assert.throws(() => passwordParam(raw, false), /Type a password/);
    }
    assert.equal(passwordParam('a', false), 'a');
  });

  test('a new one follows the folder’s rules', () => {
    assert.throws(() =>
      passwordParam('x'.repeat(MIN_FOLDER_PASSWORD - 1), true),
    );
    assert.equal(passwordParam(PASSWORD, true), PASSWORD);
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  type Answer = { ok: boolean; value?: unknown; error?: { message: string } };

  /**
   * Main's handlers over a core that answers `view` for folder.state,
   * noting what it was asked; the dialog gives `picked`, and Finder notes
   * what it was asked to show.
   */
  function wired({
    view = coreView(),
    picked = null as string | null,
    choose = (params: { path: string; use?: string }) =>
      params.use
        ? { done: true, view: coreView({ path: params.path }) }
        : { done: false, pick: { use: 'make', path: params.path, notes: [] } },
  } = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const dialogs: { purpose: string; from: string }[] = [];
    const shown: string[] = [];
    const answers: Record<string, (params: never) => unknown> = {
      'folder.state': () => view,
      'folder.choose': choose,
      'folder.move': (params: { path: string; use?: string }) =>
        params.use
          ? {
              done: true,
              view: coreView({ path: params.path }),
              old: FOLDER,
              results: { path: '/x', moved: true, note: 'Results moved.' },
            }
          : choose(params),
      'folder.useHere': () => coreView(),
      'folder.setPassword': () => ({ view: coreView(), note: 'Remember it.' }),
      'folder.unlock': () => coreView(),
      'folder.check': () => ({
        view: coreView(),
        takenIn: 1,
        listsPutRight: 0,
      }),
      'folder.stop': () => NONE,
      'settings.get': () => ({ downloadDir: path.join(HOME, 'Downloads') }),
      'settings.update': () => ({}),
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
        return { result: answers[method](params as never) };
      },
    };
    const ipcMain = {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    };
    const ipc = registerOfflaneFolderIpc({
      ipcMain: ipcMain as never,
      registry: registry as never,
      appOrigin,
      home: HOME,
      chooseFolder: async (_page, purpose, from) => {
        dialogs.push({ purpose, from });
        return picked;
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
    return { ipc, handlers, asked, methods, dialogs, shown, invoke, fromPage };
  }

  const insideAt = path.join(HOME, 'Documents', 'Offlane');
  /** A core that says a picked place holds other things. */
  const crowded = (params: { path: string; use?: string }) =>
    params.use
      ? { done: true, view: coreView({ path: params.path }) }
      : {
          done: false,
          pick: { use: 'inside', path: insideAt, notes: [] },
        };

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(OFFLANE_FOLDER_IPC).sort(),
    );
    for (const channel of Object.values(OFFLANE_FOLDER_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(
        PAGE_CHANNELS[channel].method ?? '',
        /^(folder\.|storage\.report$)/,
        channel,
      );
    }
  });

  test('another page, or one gone elsewhere, is refused', async () => {
    const { invoke, asked } = wired();
    for (const channel of Object.values(OFFLANE_FOLDER_IPC)) {
      const answer = await invoke(
        channel,
        'app://bundle/launcher_window/index.html',
        7,
      );
      assert.equal(answer.ok, false, channel);
    }
    assert.deepEqual(asked, []);
  });

  test('how it stands, with where results go, and never a path', async () => {
    const { fromPage, methods } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.state);
    assert.equal(answer.ok, true);
    const view = answer.value as ReturnType<typeof folderView>;
    assert.equal(view.place, '~/Offlane');
    assert.deepEqual(view.results, { place: '~/Downloads', inFolder: false });
    assert.deepEqual(methods(), ['folder.state', 'settings.get']);
    assert.doesNotMatch(JSON.stringify(answer), new RegExp(HOME));
  });

  test('with no folder, the save folder isn’t asked for', async () => {
    const { fromPage, methods } = wired({ view: NONE });
    const view = (await fromPage(OFFLANE_FOLDER_IPC.state)).value as {
      place: unknown;
      suggested: string;
    };
    assert.equal(view.place, null);
    assert.equal(view.suggested, '~/Offlane');
    assert.deepEqual(methods(), ['folder.state']);
  });

  test('its size is the folder’s line of Storage, and nothing else', async () => {
    const { fromPage } = wired();
    assert.deepEqual((await fromPage(OFFLANE_FOLDER_IPC.size)).value, {
      bytes: 7,
      files: 2,
    });
  });

  test('the suggested folder is in the home folder, and made at once when it can be', async () => {
    const { fromPage, asked } = wired({ view: NONE });
    // What a page sends with it is never looked at.
    const answer = await fromPage(OFFLANE_FOLDER_IPC.chooseSuggested, '/etc');
    assert.deepEqual(
      asked.filter(({ method }) => method === 'folder.choose'),
      [
        { method: 'folder.choose', params: { path: SUGGESTED } },
        { method: 'folder.choose', params: { path: SUGGESTED, use: 'make' } },
      ],
    );
    const value = answer.value as { done: boolean; view: { place: string } };
    assert.equal(value.done, true);
    assert.equal(value.view.place, '~/Offlane');
  });

  test('a folder comes from the dialog alone, opened at the home folder', async () => {
    const picked = path.join(HOME, 'Mine');
    const { fromPage, asked, dialogs } = wired({ view: NONE, picked });
    await fromPage(OFFLANE_FOLDER_IPC.choose, '/etc');
    assert.deepEqual(dialogs, [{ purpose: 'choose', from: HOME }]);
    assert.deepEqual(asked[0], {
      method: 'folder.choose',
      params: { path: picked },
    });
  });

  test('a dialog closed without a choice changes nothing', async () => {
    const { fromPage, asked } = wired({ view: NONE });
    assert.deepEqual(await fromPage(OFFLANE_FOLDER_IPC.choose), {
      ok: true,
      value: null,
    });
    assert.deepEqual(asked, []);
  });

  test('a place that needs the person’s word is asked about, then used once', async () => {
    const { fromPage, asked, methods } = wired({
      view: NONE,
      picked: path.join(HOME, 'Documents'),
      choose: crowded,
    });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.choose);
    assert.deepEqual(answer.value, {
      done: false,
      ask: {
        use: 'inside',
        place: '~/Documents/Offlane',
        found: null,
        notes: [],
      },
    });
    assert.deepEqual(methods(), ['folder.choose']);
    // The page says to go ahead; what it sends is never looked at.
    const done = await fromPage(OFFLANE_FOLDER_IPC.confirmChoose, '/etc');
    assert.equal(done.ok, true);
    assert.deepEqual(asked.at(-2), {
      method: 'folder.choose',
      params: { path: insideAt, use: 'inside' },
    });
    // Once only.
    const again = await fromPage(OFFLANE_FOLDER_IPC.confirmChoose);
    assert.equal(again.ok, false);
    assert.equal(again.error?.message, FOLDER_REFUSALS.changed);
  });

  test('only the page that was asked can go ahead, and only for what it was asked', async () => {
    const { fromPage, invoke, ipc, methods } = wired({
      view: NONE,
      picked: path.join(HOME, 'Documents'),
      choose: crowded,
    });
    await fromPage(OFFLANE_FOLDER_IPC.choose);
    const other = await invoke(
      OFFLANE_FOLDER_IPC.confirmChoose,
      `${appOrigin}/settings`,
      8,
    );
    assert.equal(other.ok, false);
    // A move isn't what was asked.
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).ok, false);
    // And that confirmation took it: nothing is left to go ahead with.
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmChoose)).ok, false);
    assert.deepEqual(methods(), ['folder.choose']);
    // A page that goes leaves nothing behind.
    await fromPage(OFFLANE_FOLDER_IPC.choose);
    ipc.forgetPage(7);
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmChoose)).ok, false);
  });

  test('a new choice replaces the place asked about before', async () => {
    const { fromPage, asked } = wired({
      view: NONE,
      picked: null,
      choose: crowded,
    });
    await fromPage(OFFLANE_FOLDER_IPC.chooseSuggested);
    // The dialog is closed this time: the earlier place is gone too.
    await fromPage(OFFLANE_FOLDER_IPC.choose);
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmChoose)).ok, false);
    assert.equal(asked.length, 1);
  });

  test('a move opens the dialog beside the folder, and says where the old one is', async () => {
    const to = path.join(HOME, 'Work');
    const { fromPage, asked, dialogs } = wired({ picked: to });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.move);
    assert.deepEqual(dialogs, [{ purpose: 'move', from: HOME }]);
    assert.deepEqual(
      asked.filter(({ method }) => method === 'folder.move'),
      [
        { method: 'folder.move', params: { path: to } },
        { method: 'folder.move', params: { path: to, use: 'make' } },
      ],
    );
    const value = answer.value as { done: boolean; said: string };
    assert.equal(value.done, true);
    assert.match(value.said, /still at ~\/Offlane\. .*Results moved\.$/);
    assert.doesNotMatch(JSON.stringify(answer), new RegExp(HOME));
  });

  test('with no folder there is nothing to move, and no dialog', async () => {
    const { fromPage, dialogs } = wired({ view: NONE, picked: HOME });
    const answer = await fromPage(OFFLANE_FOLDER_IPC.move);
    assert.equal(answer.error?.message, FOLDER_REFUSALS.none);
    assert.deepEqual(dialogs, []);
  });

  test('a new password is checked before the core is asked, and never told back', async () => {
    const { fromPage, asked } = wired({
      view: coreView({ private: 'no-password' }),
    });
    for (const raw of [undefined, 7, '', 'short']) {
      assert.equal(
        (await fromPage(OFFLANE_FOLDER_IPC.setPassword, raw)).ok,
        false,
      );
    }
    assert.deepEqual(asked, []);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.setPassword, PASSWORD);
    assert.deepEqual(asked[0], {
      method: 'folder.setPassword',
      params: { password: PASSWORD },
    });
    assert.equal((answer.value as { said: string }).said, 'Remember it.');
    assert.doesNotMatch(JSON.stringify(answer), new RegExp(PASSWORD));
  });

  test('a password typed to unlock goes to the core as it is', async () => {
    const { fromPage, asked } = wired({
      view: coreView({ private: 'locked' }),
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.unlock, 'x')).ok, true);
    assert.deepEqual(asked[0], {
      method: 'folder.unlock',
      params: { password: 'x' },
    });
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.unlock, null)).ok, false);
  });

  test('Check Folder says what it found', async () => {
    const { fromPage } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.check);
    assert.match((answer.value as { said: string }).said, /^1 thing this Mac/);
  });

  test('Stop Using answers no folder, and forgets what was asked', async () => {
    const { fromPage, methods } = wired({
      picked: path.join(HOME, 'Documents'),
      choose: crowded,
    });
    await fromPage(OFFLANE_FOLDER_IPC.move);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.stop);
    assert.equal(
      (answer.value as { view: { place: unknown } }).view.place,
      null,
    );
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.confirmMove)).ok, false);
    assert.deepEqual(methods(), ['folder.state', 'folder.move', 'folder.stop']);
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

  test('a dialog closed without a choice changes nothing', async () => {
    const { answer, calls } = asked(null);
    assert.equal(await answer, null);
    assert.deepEqual(
      calls.map(({ method }) => method),
      ['settings.get'],
    );
  });
});

describe('a question on the page', () => {
  const markup = (disabled: boolean) =>
    renderToStaticMarkup(
      createElement(Confirm, {
        action: 'Move Here',
        disabled,
        onConfirm: () => {},
        onCancel: () => {},
        children: 'That folder has other things in it.',
      }),
    );
  /** The buttons as drawn, by their words. */
  const buttons = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(
        ([, attributes, words]) => [words, / disabled=""/.test(attributes)],
      ),
    );

  test('can’t be answered while something else is under way, but can be put away', () => {
    assert.deepEqual(buttons(markup(true)), {
      Cancel: false,
      'Move Here': true,
    });
  });

  test('can be answered otherwise', () => {
    assert.deepEqual(buttons(markup(false)), {
      Cancel: false,
      'Move Here': false,
    });
  });
});
