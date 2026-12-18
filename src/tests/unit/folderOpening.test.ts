// SPDX-License-Identifier: GPL-3.0-or-later
// Opening an Offlane folder that is in use already: what the page is told
// of what it holds (words and counts, never a path, and no text from the
// folder, which someone may have changed, but the other Mac's name, cleaned,
// cut short and shown as text), the choice the page sends and what main
// refuses of it, the folder's password going straight to the core and never
// back, and the screens: what each shows, and how far taking it in has gone.
//
// Every folder here is in a temporary folder of the tests' own, and the
// core is a fake: nothing reads or writes a real Offlane folder.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { FOLDER_REFUSALS } from 'offlane-core/shared/folder/api';
import {
  ALL_PARTS,
  CLASH_LABELS,
  CLASH_WORDS,
  shortWords,
} from 'offlane-core/shared/folder/opening';
import { ipcAdapter } from '../../main/ipc/adapter';
import { registerOfflaneFolderIpc } from '../../main/offlaneFolder';
import {
  insideView,
  newerOfflaneWords,
  openChoiceParam,
  openingView,
  PART_NAMES,
  shownMacName,
  USED_BY_WORDS,
  usedByWords,
} from '../../shared/folderOpening';
import {
  folderPageView,
  foundInsideWords,
  MAX_FOLDER_PASSWORD,
  OFFLANE_FOLDER_IPC,
  type OfflaneFolderApi,
  PART_WORDS,
  passwordParam,
  type FolderPageView,
  type FolderPickView,
} from '../../shared/offlaneFolder';
import {
  CLASH_OPTIONS,
  openingProgress,
  progressWords,
  setUpLikeWords,
  stillOpening,
} from '../../renderer/settings/folder/opening';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-open-')));
after(() => rmSync(root, { recursive: true, force: true }));

const HOME = path.join(root, 'home');
const SUGGESTED = path.join(HOME, 'Offlane');
const COPIED = path.join(HOME, 'Copied', 'Offlane');

/** What the core says a folder copied from another Mac holds. */
const INSIDE = {
  usedBy: 'other',
  locked: true,
  holds: [
    { name: 'snippets', count: 12 },
    { name: 'history', count: 30 },
    { name: 'settings.json', count: 1 },
    { name: 'scripts', count: 2 },
    { name: 'quicklinks', count: 1200 },
  ],
  short: [],
  setUpLike: true,
  savedAt: 1_765_000_000_000,
  version: 1,
};

describe('what the page is told of what a folder holds', () => {
  test('which Mac used it, and each part in Settings’ order, as words', () => {
    const view = insideView(INSIDE);
    assert.deepEqual(view, {
      usedBy: 'other',
      from: USED_BY_WORDS.other,
      macName: null,
      setUpLabel: 'Set Up Like the Other Mac',
      locked: true,
      holds: [
        { part: 'Settings', holds: 'Saved' },
        { part: 'Quicklinks', holds: '1,200' },
        { part: 'Scripts', holds: '2' },
        { part: 'Snippets', holds: '12' },
        { part: 'History', holds: '30 days' },
      ],
      short: null,
      setUpLike: true,
      savedAt: 1_765_000_000_000,
      newer: null,
    });
  });

  test('every part the core can take in has a name', () => {
    for (const part of ALL_PARTS) assert.ok(PART_NAMES[part], part);
    assert.ok(PART_NAMES.scripts);
  });

  test('nothing that isn’t one is a view', () => {
    for (const raw of [null, undefined, 7, 'inside', [INSIDE]]) {
      assert.equal(insideView(raw), null);
    }
  });

  test('a folder someone changed tells nothing it shouldn’t', () => {
    const view = insideView({
      usedBy: 'everyone',
      locked: 'yes',
      holds: [
        { name: '../../etc', count: 4 },
        { name: path.join(root, 'snippets'), count: 4 },
        { name: 'recipes', count: -3 },
        { name: 'rules', count: 1.5 },
        { name: 'pad', count: Number.MAX_SAFE_INTEGER },
        { name: 'signatures', count: '9' },
        { name: 'snippets', count: 3 },
        { name: 'snippets', count: 99 },
        { name: 'schemes', count: 0 },
        'snippets',
      ],
      short: [{ name: 'snippets', should: 'all', has: 0 }, { name: 'x' }],
      setUpLike: 'yes',
      savedAt: 1_765_000_000_000,
      needs: { offlane: 'Visit example.com to update', things: 2 },
    });
    assert.ok(view);
    assert.equal(view.usedBy, 'unknown');
    assert.equal(view.from, USED_BY_WORDS.unknown);
    assert.equal(view.locked, false);
    // A known part counted twice is said once, as first counted.
    assert.deepEqual(view.holds, [{ part: 'Snippets', holds: '3' }]);
    assert.equal(view.short, null);
    // That Mac's own settings are said only beside the choice they are for.
    assert.equal(view.setUpLike, false);
    assert.equal(view.savedAt, null);
    // A version that isn't one is never shown, as it could say anything.
    assert.equal(
      view.newer,
      '2 things here need a newer version of Offlane. They’re safe, and will show once you update.',
    );
    assert.ok(!JSON.stringify(view).includes(root));
    assert.ok(!JSON.stringify(view).includes('example.com'));
  });

  test('a time no date can be is never said', () => {
    // A whole number of milliseconds the folder's file may hold, but past
    // the last day a date can name.
    for (const savedAt of [8_640_000_000_000_001, Number.MAX_SAFE_INTEGER]) {
      const view = insideView({ ...INSIDE, savedAt });
      assert.ok(view);
      assert.equal(view.setUpLike, true);
      assert.equal(view.savedAt, null);
      assert.equal(setUpLikeWords(view.savedAt, Date.now()), '');
    }
  });

  test('a copy cut short says how much is missing, in the core’s words', () => {
    const short = [
      { name: 'snippets', should: 12, has: 9 },
      { name: 'pad', should: 3, has: 2 },
    ];
    const view = insideView({ ...INSIDE, short });
    assert.equal(view?.short, shortWords(short));
    assert.match(view?.short ?? '', /4 files are missing/);
    // One that isn't short, or a part this app doesn't know, says nothing.
    assert.equal(
      insideView({
        ...INSIDE,
        short: [
          { name: 'snippets', should: 2, has: 2 },
          { name: 'later-kind', should: 5, has: 0 },
        ],
      })?.short,
      null,
    );
  });

  test('what it needs of a newer Offlane', () => {
    assert.equal(newerOfflaneWords(undefined), null);
    assert.equal(newerOfflaneWords({ things: 0 }), null);
    assert.equal(
      newerOfflaneWords({ offlane: '2.3.0', things: 1 }),
      '1 thing here needs Offlane 2.3.0 or later. They’re safe, and will show once you update.',
    );
    assert.equal(
      newerOfflaneWords({ offlane: '2.3.0' }),
      'This folder needs Offlane 2.3.0 or later. Offlane carries on with what this Mac has, and changes nothing in it.',
    );
  });

  test('the other Mac is named where the core gives its name', () => {
    const view = insideView({ ...INSIDE, macName: 'Studio Mac' });
    assert.equal(view?.macName, 'Studio Mac');
    assert.equal(
      view?.from,
      'Last used on Studio Mac. Once it’s open here, that Mac stops saving to it.',
    );
    assert.equal(view?.setUpLabel, 'Set Up Like Studio Mac');
  });

  test('without a name the other Mac is said as before', () => {
    for (const macName of [undefined, null, '', '   ', 7, { name: 'x' }]) {
      const view = insideView({ ...INSIDE, macName });
      assert.equal(view?.macName, null);
      assert.equal(view?.from, USED_BY_WORDS.other);
      assert.equal(view?.setUpLabel, 'Set Up Like the Other Mac');
    }
  });

  test('a name is never said of this Mac, or of none', () => {
    for (const usedBy of ['this', 'none', 'unknown', 'everyone']) {
      const view = insideView({ ...INSIDE, usedBy, macName: 'Studio Mac' });
      assert.equal(view?.macName, null);
      assert.ok(!JSON.stringify(view).includes('Studio Mac'), usedBy);
    }
  });

  test('a long name is given whole, for the screen to cut where its line runs out', () => {
    // The core keeps a name to 64 characters; all of them are shown.
    const long = `Re${'a'.repeat(60)}ch`;
    const view = insideView({ ...INSIDE, macName: long });
    assert.equal(view?.macName, long);
    assert.equal(view?.setUpLabel, `Set Up Like ${long}`);
    assert.ok(view?.from.startsWith(`Last used on ${long}. `));
    // No ellipsis is put in by the words, so none is ever before a full
    // stop.
    assert.ok(!JSON.stringify(view).includes('…'));
    // Longer than the core keeps is cut to that, with no ellipsis either.
    const longer = shownMacName('M'.repeat(200));
    assert.equal(longer, 'M'.repeat(64));
  });

  test('a name is cleaned of what could make it read as something else', () => {
    assert.equal(shownMacName('Studio\u202E caM\n\u0000'), 'Studio caM');
    assert.equal(shownMacName('\u200F\u2066'), null);
  });

  test('each Mac it may name is said', () => {
    for (const usedBy of ['this', 'other', 'none', 'unknown'] as const) {
      assert.equal(
        insideView({ ...INSIDE, usedBy })?.from,
        USED_BY_WORDS[usedBy],
      );
    }
  });
});

describe('how taking a folder in stands', () => {
  test('the parts left as words, in the order they are taken', () => {
    const view = openingView(
      { clash: 'both', setUpLike: false, left: ['history', 'quicklink'] },
      false,
      PART_WORDS,
    );
    assert.deepEqual(view, {
      clash: 'both',
      left: ['quicklinks', 'History'],
      leftCount: 2,
      waitsForPassword: false,
      short: null,
    });
  });

  test('all that is left locked, without the password, waits for it', () => {
    const left = ['snippet', 'pad', 'learnt'];
    assert.equal(
      openingView({ clash: 'mac', left }, true, PART_WORDS)?.waitsForPassword,
      true,
    );
    // With the password typed it is taken in.
    assert.equal(
      openingView({ clash: 'mac', left }, false, PART_WORDS)?.waitsForPassword,
      false,
    );
    // Something readable left is taken in meanwhile.
    assert.equal(
      openingView(
        { clash: 'mac', left: [...left, 'quicklink'] },
        true,
        PART_WORDS,
      )?.waitsForPassword,
      false,
    );
  });

  test('an answer that isn’t one is nothing under way', () => {
    for (const raw of [null, {}, { clash: 'all', left: [] }, 'both']) {
      assert.equal(openingView(raw, false, PART_WORDS), null);
    }
    const odd = openingView(
      { clash: 'folder', left: ['snippet', '../x', 7, 'snippet'] },
      false,
      PART_WORDS,
    );
    assert.deepEqual(odd?.left, ['snippets']);
    assert.equal(odd?.leftCount, 1);
  });

  test('the page is told it only while a folder is in use', () => {
    const answer = {
      path: COPIED,
      state: 'ready',
      private: 'locked',
      opening: { clash: 'both', setUpLike: false, left: ['snippet'] },
    };
    assert.deepEqual(folderPageView(answer, HOME).opening, {
      clash: 'both',
      left: ['snippets'],
      leftCount: 1,
      waitsForPassword: true,
      short: null,
    });
    assert.ok(!('opening' in folderPageView({ ...answer, path: null }, HOME)));
    assert.ok(
      !('opening' in folderPageView({ ...answer, opening: undefined }, HOME)),
    );
  });
});

describe('the page’s choice', () => {
  test('nothing sent is no choice', () => {
    assert.equal(openChoiceParam(undefined, passwordParam), null);
    assert.equal(openChoiceParam(null, passwordParam), null);
  });

  test('only what is known is passed on', () => {
    assert.deepEqual(
      openChoiceParam(
        {
          clash: 'folder',
          setUpLike: true,
          password: 'long enough',
          path: '/',
        },
        passwordParam,
      ),
      { clash: 'folder', setUpLike: true, password: 'long enough' },
    );
    assert.deepEqual(
      openChoiceParam({ clash: 'mac', setUpLike: false }, passwordParam),
      { clash: 'mac' },
    );
  });

  test('anything else is refused', () => {
    for (const raw of [
      '/etc',
      7,
      [],
      {},
      { clash: 'all' },
      { clash: 'both', setUpLike: 'yes' },
      { clash: 'both', password: 7 },
      { clash: 'both', password: '' },
      { clash: 'both', password: 'x'.repeat(MAX_FOLDER_PASSWORD + 1) },
    ]) {
      assert.throws(
        () => openChoiceParam(raw, passwordParam),
        JSON.stringify(raw),
      );
    }
  });
});

describe('main, opening a folder in use already', () => {
  const appOrigin = 'app://bundle/main_window';
  type Answer =
    | { result: unknown }
    | { error: { code: number; message: string } };
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  /** Main's handlers over a fake core, whose dialog gives `COPIED`, an
   *  Offlane folder that holds `inside`. A password other than `right` is
   *  refused. */
  function wired({
    inside = INSIDE as Record<string, unknown> | null,
    use = 'open',
    right = 'the right one',
  } = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: Record<string, unknown> }[] = [];
    const pickOf = (at: unknown) => ({
      use,
      path: at,
      notes: [],
      ...(inside && { inside }),
    });
    const call = async (method: string, raw: unknown): Promise<Answer> => {
      const params = (raw ?? {}) as Record<string, unknown>;
      asked.push({ method, params });
      if (method === 'settings.get') {
        return { result: { toolkitsOnboarded: true } };
      }
      if (method !== 'folder.choose') {
        return { error: { code: -32601, message: 'No such method' } };
      }
      if (params.use === undefined) {
        return { result: { done: false, pick: pickOf(params.path) } };
      }
      if (params.password !== undefined && params.password !== right) {
        return { error: { code: -32000, message: 'Wrong password.' } };
      }
      return {
        result: {
          done: true,
          view: {
            path: params.path,
            state: 'ready',
            words: 'Saved to your Offlane folder.',
            private: params.password === undefined ? 'locked' : 'saved',
            privateWords: '',
            notes: [],
            opening: { clash: params.clash, setUpLike: false, left: ['pad'] },
          },
        },
      };
    };
    const registry = {
      has: (name: string) => name.startsWith('folder.'),
      call: (method: string, _ctx: unknown, params: unknown) =>
        call(method, params),
    };
    const deps = {
      ipcMain: {
        handle: (channel: string, fn: Listener) =>
          void handlers.set(channel, fn),
      } as never,
      registry: registry as never,
      appOrigin,
    };
    registerOfflaneFolderIpc({
      ...deps,
      ipcHandle: ipcAdapter(deps),
      home: HOME,
      suggested: SUGGESTED,
      chooseFolder: async () => COPIED,
      reveal: async () => '',
    });
    const fromPage = (channel: string, ...args: unknown[]) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn(
        { senderFrame: { url: `${appOrigin}/` }, sender: { id: 7 } },
        ...args,
      ) as Promise<{
        ok: boolean;
        value?: unknown;
        error?: { message: string };
      }>;
    };
    /** What the core was asked to use, each time. */
    const uses = () =>
      asked
        .filter(
          ({ method, params }) => method === 'folder.choose' && params.use,
        )
        .map(({ params }) => params);
    return { fromPage, asked, uses };
  }

  test('the folder is shown with what it holds, as words, never where it is', async () => {
    const { fromPage } = wired();
    const answer = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.equal(answer.ok, true);
    const shown = answer.value as FolderPickView;
    assert.equal(shown.where, '~/Copied/Offlane');
    assert.deepEqual(shown.inside, insideView(INSIDE));
    assert.ok(!JSON.stringify(answer).includes(root));
  });

  test('the choice is sent with the folder shown, and the password never comes back', async () => {
    const { fromPage, uses } = wired();
    await fromPage(OFFLANE_FOLDER_IPC.open);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.use, {
      clash: 'mac',
      setUpLike: true,
      password: 'the right one',
    });
    assert.equal(answer.ok, true);
    assert.deepEqual(uses(), [
      {
        path: COPIED,
        use: 'open',
        clash: 'mac',
        setUpLike: true,
        password: 'the right one',
      },
    ]);
    assert.ok(!JSON.stringify(answer).includes('the right one'));
    assert.ok(!JSON.stringify(answer).includes(root));
    assert.equal((answer.value as FolderPageView).opening?.clash, 'mac');
  });

  test('a mistyped password is said, and the folder kept to try again', async () => {
    const { fromPage, uses } = wired();
    await fromPage(OFFLANE_FOLDER_IPC.open);
    const wrong = await fromPage(OFFLANE_FOLDER_IPC.use, {
      clash: 'both',
      password: 'not it',
    });
    assert.equal(wrong.error?.message, 'Wrong password.');
    assert.ok(!JSON.stringify(wrong).includes('not it'));
    const right = await fromPage(OFFLANE_FOLDER_IPC.use, {
      clash: 'both',
      password: 'the right one',
    });
    assert.equal(right.ok, true);
    assert.equal(uses().length, 2);
  });

  test('no other Mac’s own settings, or no password, sends neither', async () => {
    const { fromPage, uses } = wired({
      inside: { ...INSIDE, setUpLike: false, locked: false },
    });
    await fromPage(OFFLANE_FOLDER_IPC.open);
    await fromPage(OFFLANE_FOLDER_IPC.use, {
      clash: 'folder',
      setUpLike: true,
      password: 'long enough',
    });
    assert.deepEqual(uses(), [{ path: COPIED, use: 'open', clash: 'folder' }]);
  });

  test('a folder whose insides couldn’t be read still takes the password', async () => {
    const { fromPage, uses } = wired({ inside: null });
    const shown = await fromPage(OFFLANE_FOLDER_IPC.open);
    assert.equal((shown.value as FolderPickView).inside, null);
    await fromPage(OFFLANE_FOLDER_IPC.use, {
      clash: 'both',
      setUpLike: true,
      password: 'the right one',
    });
    assert.deepEqual(uses(), [
      { path: COPIED, use: 'open', clash: 'both', password: 'the right one' },
    ]);
  });

  test('a choice for a new folder is refused before the core, and the folder kept', async () => {
    const { fromPage, uses } = wired({ use: 'make', inside: null });
    await fromPage(OFFLANE_FOLDER_IPC.suggest);
    const answer = await fromPage(OFFLANE_FOLDER_IPC.use, { clash: 'both' });
    assert.equal(answer.error?.message, FOLDER_REFUSALS.notOpen);
    assert.deepEqual(uses(), []);
    assert.equal((await fromPage(OFFLANE_FOLDER_IPC.use)).ok, true);
    assert.deepEqual(uses(), [{ path: SUGGESTED, use: 'make' }]);
  });

  test('a choice that isn’t one is refused before the core', async () => {
    const { fromPage, uses } = wired();
    await fromPage(OFFLANE_FOLDER_IPC.open);
    for (const raw of [
      'both',
      { clash: 'every' },
      { clash: 'both', setUpLike: 1 },
      { clash: 'both', password: '' },
      { clash: 'both', password: 'x'.repeat(MAX_FOLDER_PASSWORD + 1) },
    ]) {
      const answer = await fromPage(OFFLANE_FOLDER_IPC.use, raw);
      assert.equal(answer.ok, false, JSON.stringify(raw).slice(0, 40));
    }
    assert.deepEqual(uses(), []);
  });
});

describe('the screens’ own logic', () => {
  test('Keep Both is offered first, in the core’s words', () => {
    assert.deepEqual(
      CLASH_OPTIONS.map(({ choice }) => choice),
      ['both', 'folder', 'mac'],
    );
    for (const { choice, label, words } of CLASH_OPTIONS) {
      assert.equal(label, CLASH_LABELS[choice]);
      assert.equal(words, CLASH_WORDS[choice]);
    }
  });

  test('progress is the parts taken in of the most ever left, and never goes back', () => {
    assert.deepEqual(openingProgress(4, 4), { done: 0, total: 4, percent: 0 });
    assert.deepEqual(openingProgress(1, 4), { done: 3, total: 4, percent: 75 });
    assert.deepEqual(openingProgress(0, 4), {
      done: 4,
      total: 4,
      percent: 100,
    });
    // A part that joined late makes the whole larger.
    assert.deepEqual(openingProgress(6, 4), { done: 0, total: 6, percent: 0 });
    assert.equal(openingProgress(0, 0).percent, 100);
  });

  test('the screen stays while something can be taken in now', () => {
    const opening = {
      clash: 'both' as const,
      left: ['snippets'],
      leftCount: 1,
      waitsForPassword: false,
      short: null,
    };
    assert.equal(stillOpening(opening), true);
    assert.equal(stillOpening({ ...opening, waitsForPassword: true }), false);
    assert.equal(stillOpening({ ...opening, left: [], leftCount: 0 }), false);
    // An older core says nothing of it: the folder is in use, and done.
    assert.equal(stillOpening(undefined), false);
  });

  test('what is said under the bar', () => {
    const opening = {
      clash: 'both' as const,
      left: ['snippets', 'Pad pages'],
      leftCount: 2,
      waitsForPassword: false,
      short: null,
    };
    assert.equal(
      progressWords(opening, 5),
      '3 of 5 parts taken in. Still to come: Snippets and Pad pages.',
    );
    assert.equal(
      progressWords({ ...opening, left: [], leftCount: 0 }, 1),
      '1 of 1 part taken in.',
    );
  });

  test('when the other Mac last saved its own settings', () => {
    const now = new Date(2026, 11, 17, 15).getTime();
    assert.equal(setUpLikeWords(null, now), '');
    assert.equal(
      setUpLikeWords(new Date(2026, 11, 17, 9).getTime(), now),
      'That Mac’s own settings were last saved today.',
    );
    assert.match(
      setUpLikeWords(new Date(2026, 11, 3, 9).getTime(), now),
      /^That Mac’s own settings were last saved on .*2026\.$/,
    );
  });
});

describe('the screens as they render', () => {
  let OpenScreen: typeof import('../../renderer/settings/folder/OpenFolder').OpenScreen;
  let OpeningScreen: typeof import('../../renderer/settings/folder/OpenFolder').OpeningScreen;

  before(async () => {
    const never = () => new Promise<never>(() => {});
    const offlaneFolder = Object.fromEntries(
      Object.values(OFFLANE_FOLDER_IPC).map((channel) => [channel, never]),
    ) as unknown as OfflaneFolderApi;
    Object.assign(globalThis, { window: { offlaneFolder, usage: {} } });
    ({ OpenScreen, OpeningScreen } =
      await import('../../renderer/settings/folder/OpenFolder'));
  });

  const pick = (inside: unknown): FolderPickView => ({
    use: 'open',
    where: '~/Copied/Offlane',
    found: null,
    notes: [],
    inside: insideView(inside),
  });
  const open = (inside: unknown) =>
    renderToStaticMarkup(
      createElement(OpenScreen, {
        pick: pick(inside),
        onBack: () => {},
        onOpened: () => {},
      }),
    );

  test('is a dialog named by its title, with the folder and which Mac used it', () => {
    const page = open(INSIDE);
    assert.match(page, /role="dialog"/);
    const title = /aria-labelledby="([^"]+)"/.exec(page)?.[1];
    assert.match(
      page,
      new RegExp(`id="${title}"[^>]*>Open Your Offlane Folder<`),
    );
    assert.match(page, />~\/Copied\/Offlane</);
    assert.ok(page.includes(USED_BY_WORDS.other));
  });

  test('names the folder chosen, where the one shown was found inside it', () => {
    assert.doesNotMatch(open(INSIDE), /Found inside/);
    const page = renderToStaticMarkup(
      createElement(OpenScreen, {
        pick: { ...pick(INSIDE), chosen: '~/Copied' },
        onBack: () => {},
        onOpened: () => {},
      }),
    );
    assert.ok(page.includes(foundInsideWords('~/Copied')));
    // Under the folder it names, before which Mac used it.
    assert.ok(
      page.indexOf('~/Copied/Offlane<') < page.indexOf('Found inside') &&
        page.indexOf('Found inside') < page.indexOf(USED_BY_WORDS.other),
    );
  });

  test('lists what each part holds', () => {
    const page = open(INSIDE);
    assert.match(page, />In This Folder</);
    assert.match(page, /<dt[^>]*>Snippets<\/dt><dd[^>]*>12<\/dd>/);
    assert.match(page, /<dt[^>]*>History<\/dt><dd[^>]*>30 days<\/dd>/);
  });

  test('offers the three choices in a group, with Keep Both chosen', () => {
    const page = open(INSIDE);
    assert.match(
      page,
      /<fieldset[^>]*><legend[^>]*>Where Both Have the Same Thing</,
    );
    const radios = page.match(/<input type="radio"[^>]*>/g) ?? [];
    assert.equal(radios.length, 3);
    assert.match(radios[0], /value="both"/);
    assert.match(radios[0], /checked=""/);
    for (const radio of radios.slice(1)) assert.doesNotMatch(radio, /checked/);
    for (const { label } of CLASH_OPTIONS) {
      assert.ok(page.includes(label), label);
    }
  });

  test('asks for the password only where the folder may have one', () => {
    assert.match(open(INSIDE), /type="password"/);
    assert.match(open(undefined), /type="password"/);
    assert.doesNotMatch(open({ ...INSIDE, locked: false }), /type="password"/);
  });

  test('offers to set this Mac up like the other only where it can', () => {
    assert.match(open(INSIDE), />Set Up Like the Other Mac</);
    assert.doesNotMatch(
      open({ ...INSIDE, setUpLike: false }),
      /Set Up Like the Other Mac/,
    );
  });

  test('names the other Mac as plain text, never as markup', () => {
    const page = open({ ...INSIDE, macName: '<b>Studio</b> & Mac' });
    assert.match(
      page,
      /Last used on <\/span><span[^>]*>&lt;b&gt;Studio&lt;\/b&gt; &amp; Mac\.<\/span><\/span> Once it’s open here/,
    );
    assert.match(page, />Set Up Like &lt;b&gt;Studio&lt;\/b&gt; &amp; Mac</);
    assert.doesNotMatch(page, /<b>/);
  });

  test('names a long Mac name whole, cut only where its line runs out', () => {
    const long = `Re${'a'.repeat(60)}ch`;
    const page = open({ ...INSIDE, macName: long });
    // The name and its full stop are one part, cut together where the line
    // runs out, so an ellipsis never has a full stop after it.
    assert.match(
      page,
      new RegExp(
        `Last used on </span><span class="[^"]*\\btruncate\\b[^"]*"[^>]*>${long}\\.</span></span> Once it’s open here`,
      ),
    );
    // "Last used on" and the name are one part, which moves to a line of
    // its own whole: "on" is never left at the end of a line. Its words
    // keep their space, and only the name is ever cut.
    assert.match(
      page,
      new RegExp(
        `<span class="inline-flex max-w-full[^"]*"><span class="shrink-0 whitespace-pre">Last used on </span><span class="min-w-0 truncate" title="${long}">${long}\\.</span></span>`,
      ),
    );
    // The choice's label is cut where its line runs out, too.
    assert.match(
      page,
      new RegExp(`<span class="[^"]*\\btruncate\\b[^"]*">Set Up Like ${long}<`),
    );
    assert.ok(!page.includes('…'));
    assert.match(open(INSIDE), />Set Up Like the Other Mac</);
    assert.ok(open(INSIDE).includes(USED_BY_WORDS.other));
  });

  test('gives the cut Mac name whole, read and on hover', () => {
    const long = `Re${'a'.repeat(60)}ch`;
    const page = open({ ...INSIDE, macName: long });
    // Read as one sentence, with the whole name in it.
    assert.ok(
      page.includes(
        `<span class="sr-only">${usedByWords('other', long)}</span>`,
      ),
    );
    // The line drawn in parts, its name cut, isn't read as well.
    assert.match(
      page,
      /<span aria-hidden="true" class="min-w-0 flex-1"><span class="inline-flex max-w-full/,
    );
    // The name shows whole as the pointer rests on it.
    assert.match(
      page,
      new RegExp(
        `<span class="[^"]*\\btruncate\\b[^"]*" title="${long}">${long}\\.<`,
      ),
    );
    // A name that is markup stays text there too.
    const marked = open({ ...INSIDE, macName: '<b>Studio</b> & Mac' });
    assert.ok(
      marked.includes(
        'Last used on &lt;b&gt;Studio&lt;/b&gt; &amp; Mac. Once it’s open here',
      ),
    );
    assert.ok(marked.includes('title="&lt;b&gt;Studio&lt;/b&gt; &amp; Mac"'));
    // No name: one line, read as it is drawn.
    assert.doesNotMatch(
      open(INSIDE),
      /sr-only|aria-hidden="true" class="min-w-0/,
    );
  });

  test('says when what it holds couldn’t be read, and still opens it', () => {
    const page = open(undefined);
    assert.match(page, /What’s in this folder couldn’t be read\./);
    assert.doesNotMatch(page, /In This Folder/);
    assert.match(page, />Open Folder<\/button>/);
  });

  test('Back and Open Folder, and the focus never starts on Open Folder', () => {
    for (const inside of [INSIDE, { ...INSIDE, locked: false }]) {
      const page = open(inside);
      assert.match(page, />Back<\/button>/);
      assert.match(page, /<button type="submit"[^>]*>Open Folder<\/button>/);
      const focused = page.match(/<[^>]*autofocus[^>]*>/gi) ?? [];
      assert.equal(focused.length, 1);
      assert.doesNotMatch(focused[0], /<button/);
    }
  });

  test('taking it in shows a bar, how far it is, and Continue in Background', () => {
    const first = folderPageView(
      {
        path: COPIED,
        state: 'ready',
        private: 'saved',
        opening: { clash: 'both', left: ['snippet', 'pad'] },
      },
      HOME,
    );
    const page = renderToStaticMarkup(
      createElement(OpeningScreen, { first, onDone: () => {} }),
    );
    assert.match(page, />Taking In Your Folder</);
    assert.match(page, /<progress aria-label="Taking in your folder"/);
    assert.match(
      page,
      /role="status"[^>]*>0 of 2 parts taken in\. Still to come: Snippets and Pad pages\.</,
    );
    assert.match(page, />Continue in Background<\/button>/);
  });
});
