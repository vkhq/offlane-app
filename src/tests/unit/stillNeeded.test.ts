// SPDX-License-Identifier: GPL-3.0-or-later
// What this Mac still needs once an Offlane folder from another Mac is
// opened on it: what the page is told of the core's list (checked, as the
// core's answer is read as untrusted), what main does for each button and
// only when it is pressed, what it refuses of what the page sends, and the
// screen that lists it all.
//
// The core is a fake answering with lists the core's own functions made
// from made-up facts. Nothing here reads or writes a folder, opens a link
// or downloads anything.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  MAX_STILL_NEEDED_PAGE,
  STILL_NEEDED_KINDS,
  type StillNeededFacts,
  stillNeeded,
  stillNeededPage,
} from 'offlane-core/shared/folder/stillNeeded';
import { needSettingsUrl } from 'offlane-core/shared/tweaks/permissions';
import { registerStillNeededIpc } from '../../main/stillNeeded';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import {
  appStoreSearch,
  cursorParam,
  isStillNeededKey,
  keyParam,
  LAUNCHER_NOT_SHOWN,
  launcherShowOf,
  MAX_CALLERS,
  NOTHING_TO_PRESS,
  PRESS_LABELS,
  pressOf,
  pressPlace,
  sizeWords,
  STILL_NEEDED_IPC,
  type StillNeededApi,
  type StillNeededPageView,
  stillNeededPageOf,
  stillNeededWords,
} from '../../shared/stillNeeded';
import {
  anyBusy,
  busyWords,
  byKind,
  callerApi,
  inTurn,
  KIND_HEADINGS,
  loadMore,
  loadStillNeeded,
} from '../../renderer/settings/folder/stillNeededTurns';

/** One of each kind, as the parts that own them would say. */
const FACTS: StillNeededFacts = {
  toolkits: [
    {
      id: 'media',
      name: 'Media',
      installed: false,
      installing: false,
      size: 300 * 1024 * 1024,
    },
    {
      id: 'ocr',
      name: 'Text in Pictures',
      installed: false,
      installing: true,
      size: 40 * 1024 * 1024,
    },
  ],
  toolkitsUsed: new Set(['media', 'ocr']),
  tweaks: [
    { title: 'Hide Desktop Icons', on: true, missing: ['accessibility'] },
  ],
  scripts: [{ itemId: 'script:support/hello.sh', title: 'Hello' }],
  rules: [
    {
      id: 'rule-1',
      title: 'Tidy Downloads',
      on: false,
      wasOn: false,
      stopped: false,
      foldersHere: true,
    },
  ],
  hotkeys: [
    {
      itemId: 'app:com.example.notes',
      title: 'Notes',
      hotkey: 'Cmd+Shift+N',
      given: false,
    },
  ],
  apps: [{ bundleId: 'com.example.paint', name: 'Paint', by: 'item' }],
  folders: [
    { owner: 'recipe', id: 'recipe-1', title: 'Shrink Photos' },
    { owner: 'quicklink', id: 'ql-1', title: 'Projects' },
  ],
};

const ALL = stillNeeded(FACTS);

/** The core's answer for a page of `items`. */
const answerOf = (
  items = ALL,
  cursor?: unknown,
  limit?: unknown,
): StillNeededPageView & Record<string, unknown> => {
  const start = cursor === undefined ? 0 : Number(cursor);
  return stillNeededPage(
    items,
    start,
    typeof limit === 'number' ? limit : undefined,
  ) as never;
};

describe('what the page is told of the list', () => {
  test('each thing, with the app’s own button words and a size as words', () => {
    const { page, presses } = stillNeededPageOf(answerOf());
    assert.equal(page.total, ALL.length);
    assert.equal(page.next, null);
    assert.deepEqual(
      page.items.map(({ key }) => key),
      ALL.map(({ key }) => key),
    );
    const media = page.items.find(({ key }) => key === 'toolkit:media');
    assert.deepEqual(media, {
      key: 'toolkit:media',
      kind: 'toolkit',
      title: 'Media Toolkit',
      detail: 'Tools your recipes and settings use need it on this Mac.',
      label: 'Download',
      size: '300.0 MB',
      busy: false,
    });
    // Under way: shown without its button.
    const ocr = page.items.find(({ key }) => key === 'toolkit:ocr');
    assert.equal(ocr?.busy, true);
    assert.equal(ocr?.label, '');
    for (const item of page.items) {
      if (!item.busy) assert.ok(item.label !== '', item.key);
    }
    assert.equal(presses.size, page.items.length);
  });

  test('every press the core makes has words, and a place it is done', () => {
    for (const item of ALL) {
      const press = pressOf(item.press);
      assert.ok(press, item.key);
      assert.ok(PRESS_LABELS[press.do]);
      assert.ok(
        ['main', 'recipes', 'keys', 'launcher'].includes(pressPlace(press)),
      );
    }
  });

  test('each press the launcher carries out names the item it shows', () => {
    for (const item of ALL) {
      const press = pressOf(item.press);
      assert.ok(press, item.key);
      // Every press done in the launcher can be asked of it, and no other.
      assert.equal(
        launcherShowOf(press) !== null,
        pressPlace(press) === 'launcher',
        item.key,
      );
    }
    assert.deepEqual(
      launcherShowOf({ do: 'choose-folder', owner: 'quicklink', id: 'a b' }),
      { itemId: 'quicklink:a b', chooseFolder: true },
    );
    assert.equal(
      launcherShowOf({ do: 'choose-folder', owner: 'recipe', id: 'r' }),
      null,
    );
  });

  test('System Settings is opened at the app’s own pane, never the core’s link', () => {
    const press = pressOf({
      do: 'open-settings',
      need: 'accessibility',
      url: 'https://example.com/',
    });
    assert.deepEqual(press, {
      do: 'open-settings',
      need: 'accessibility',
      url: needSettingsUrl('accessibility'),
    });
    assert.equal(pressOf({ do: 'open-settings', need: 'everything' }), null);
  });

  test('presses this app doesn’t know, or with values of the wrong kind, do nothing', () => {
    for (const raw of [
      null,
      'download',
      { do: 'erase' },
      { do: 'download', toolkit: 'everything' },
      { do: 'review-script', itemId: '' },
      { do: 'review-script', itemId: 'a\nb' },
      { do: 'review-rule', ruleId: '' },
      { do: 'find-app', bundleId: 'com.example/../x' },
      { do: 'find-app', bundleId: 7 },
      { do: 'choose-folder', owner: 'disk', id: 'x' },
      { do: 'choose-folder', owner: 'rule', id: 7 },
    ]) {
      assert.equal(pressOf(raw), null, JSON.stringify(raw));
    }
  });

  test('a list someone changed tells nothing it shouldn’t', () => {
    const good = ALL[0];
    const { page, presses } = stillNeededPageOf({
      items: [
        good,
        good,
        { ...good, key: 'app:com.example.paint' },
        { ...good, key: 'nothing:1' },
        { ...good, key: 'toolkit:' },
        { ...good, key: 'toolkit:a\u200bb' },
        { ...good, key: `toolkit:${'x'.repeat(700)}` },
        { ...good, kind: 'everything', key: 'everything:1' },
        { ...ALL[1], title: '  \u0007 ' },
        { ...ALL[2], title: 'Two\nlines\u202e here', detail: 7 },
        { ...ALL[3], press: { do: 'erase' } },
        { ...ALL[4], size: -1 },
        'toolkit:media',
      ],
      total: Number.MAX_SAFE_INTEGER,
      next: '../next',
    });
    assert.deepEqual(
      page.items.map(({ key }) => key),
      [good.key, ALL[2].key, ALL[3].key, ALL[4].key],
    );
    assert.equal(page.items[1].title, 'Two lines here');
    assert.equal(page.items[1].detail, '');
    // Its button does nothing this app knows, so it has none.
    assert.equal(page.items[2].label, '');
    assert.equal(presses.has(ALL[3].key), false);
    assert.ok(page.total <= STILL_NEEDED_KINDS.length * 500);
    assert.equal(page.next, null);
  });

  test('a page is never longer than the most the core gives', () => {
    const script = ALL.find(({ kind }) => kind === 'script')!;
    const many = Array.from({ length: 300 }, (_, i) => ({
      ...script,
      key: `script:item-${i}`,
    }));
    const { page } = stillNeededPageOf({ items: many, total: 300 });
    assert.equal(page.items.length, MAX_STILL_NEEDED_PAGE);
  });

  test('nothing that isn’t an answer is an empty list', () => {
    for (const raw of [null, 7, 'items', [], { items: 'all' }]) {
      assert.deepEqual(stillNeededPageOf(raw).page, {
        items: [],
        total: 0,
        next: null,
        scriptsOff: 0,
      });
    }
  });

  test('the page’s cursor and key are checked', () => {
    assert.equal(cursorParam(undefined), undefined);
    assert.equal(cursorParam('50'), '50');
    for (const raw of ['-1', '1.5', 'x', '1234567', 7, {}]) {
      assert.throws(() => cursorParam(raw), JSON.stringify(raw));
    }
    assert.equal(keyParam('toolkit:media'), 'toolkit:media');
    // A script's place may have a space in it.
    assert.equal(keyParam('script:My Script.sh'), 'script:My Script.sh');
    for (const raw of [
      '',
      'toolkit',
      'toolkit:',
      'erase:all',
      'toolkit:a\nb',
      ':media',
      '   ',
      7,
      `script:${'x'.repeat(700)}`,
    ]) {
      assert.throws(() => keyParam(raw), JSON.stringify(raw));
      assert.equal(isStillNeededKey(raw), false);
    }
  });

  test('an app is searched for by its name, as one word to search for', () => {
    assert.equal(
      appStoreSearch('Paint & Draw\n?x=1'),
      'macappstore://search.itunes.apple.com/WebObjects/MZSearch.woa/wa/search?mt=12&q=Paint%20%26%20Draw%20%3Fx%3D1',
    );
  });

  test('sizes and counts as words', () => {
    assert.equal(sizeWords(512), '512 B');
    assert.equal(sizeWords(1536), '1.5 KB');
    assert.equal(sizeWords(2 * 1024 ** 3), '2.0 GB');
    assert.equal(stillNeededWords(0), 'This Mac has everything it needs.');
    assert.match(stillNeededWords(1), /^1 thing can’t come in a folder\./);
    assert.match(stillNeededWords(1200), /^1,200 things can’t/);
  });
});

describe('main, the list and its buttons', () => {
  const appOrigin = 'app://bundle/main_window';
  /** The folder in use, as the core gives it to main alone. */
  const FOLDER_IN_USE = '/Users/someone/Offlane';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  type Result = { ok: boolean; value?: unknown; error?: { message: string } };

  /** What the core says of an item that isn't in the launcher any more. */
  const NOT_THERE = 'That isn’t in the launcher any more';

  /** Main's handlers over a fake core that lists `items`. `launcher` is
   *  which launcher is in use, whether the app's own one is on, so it can
   *  be shown, whether the core finds a screen to show it on, and the ids
   *  of items gone from it; each may change between calls. */
  function wired(
    items = ALL,
    install: () => Promise<unknown> = async () => ({ result: [] }),
    launcher: {
      native: boolean;
      on: boolean;
      screen?: boolean;
      gone?: Set<string>;
    } = { native: false, on: true },
    /** Script commands on this Mac, and the scripts the folder holds. */
    scripts: { on: boolean; held: number } = { on: true, held: 0 },
  ) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: Record<string, unknown> }[] = [];
    const opened: string[] = [];
    /** What the core was asked to show in the launcher, each time. */
    const shownItems: Record<string, unknown>[] = [];
    const registry = {
      has: () => true,
      call: async (method: string, _ctx: unknown, raw: unknown) => {
        const params = (raw ?? {}) as Record<string, unknown>;
        asked.push({ method, params });
        if (method === 'folder.stillNeeded') {
          return { result: answerOf(items, params.cursor, params.limit) };
        }
        if (method === 'toolkits.install') return install();
        if (method === 'launcher.settings.get') {
          return {
            result: { scriptsFolder: scripts.on ? '/Users/someone/S' : null },
          };
        }
        if (method === 'folder.state') {
          return { result: { path: FOLDER_IN_USE, state: 'ready' } };
        }
        if (method === 'folder.choose' && params.use === undefined) {
          return {
            result: {
              done: false,
              pick: {
                use: 'open',
                path: params.path,
                notes: [],
                inside: { holds: [{ name: 'scripts', count: scripts.held }] },
              },
            },
          };
        }
        if (method === 'launcher.showItem') {
          shownItems.push(params);
          if (launcher.gone?.has(String(params.itemId))) {
            return { error: { code: -32000, message: NOT_THERE } };
          }
          return { result: { shown: launcher.screen ?? true } };
        }
        return { error: { code: -32601, message: 'No such method' } };
      },
    };
    registerStillNeededIpc({
      ipcMain: {
        handle: (channel: string, fn: Listener) =>
          void handlers.set(channel, fn),
      } as never,
      registry: registry as never,
      appOrigin,
      openExternal: async (url) => void opened.push(url),
      nativeLauncher: () => launcher.native,
      launcherShowable: () => !launcher.native && launcher.on,
    });
    const fromPage = (
      channel: string,
      args: unknown[],
      { page = 7, origin = appOrigin } = {},
    ) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler: ${channel}`);
      return fn(
        { senderFrame: { url: `${origin}/` }, sender: { id: page } },
        ...args,
      ) as Promise<Result>;
    };
    type From = { page?: number; caller?: string };
    const list = (cursor?: string, { caller = 'screen-1', ...at }: From = {}) =>
      fromPage(STILL_NEEDED_IPC.list, [caller, cursor], at);
    const press = (key: unknown, { caller = 'screen-1', ...at }: From = {}) =>
      fromPage(STILL_NEEDED_IPC.press, [caller, key], at);
    return {
      handlers,
      asked,
      opened,
      shownItems,
      launcher,
      list,
      press,
      fromPage,
      launcherShown: () => shownItems.length,
    };
  }

  test('both channels are the main window’s', () => {
    for (const channel of Object.values(STILL_NEEDED_IPC)) {
      assert.equal(PAGE_CHANNELS[channel]?.page, 'main', channel);
    }
  });

  test('the list is asked of the core a page at a time, and does nothing', async () => {
    const main = wired();
    const answer = await main.list();
    assert.equal(answer.ok, true);
    const view = answer.value as StillNeededPageView;
    assert.equal(view.items.length, ALL.length);
    // Only read: the list, and whether script commands are on.
    assert.deepEqual(main.asked, [
      { method: 'folder.stillNeeded', params: { limit: 50 } },
      { method: 'launcher.settings.get', params: {} },
    ]);
    assert.equal(view.scriptsOff, 0);
    assert.deepEqual(main.opened, []);
    assert.equal(main.launcherShown(), 0);
  });

  test('the folder’s scripts are counted while script commands are off', async () => {
    const off = wired(ALL, undefined, undefined, { on: false, held: 3 });
    const first = (await off.list()).value as StillNeededPageView;
    assert.equal(first.scriptsOff, 3);
    // Counted as the core judges the folder in use, which changes nothing:
    // it is never asked to use it.
    assert.deepEqual(
      off.asked.filter(({ method }) => method === 'folder.choose'),
      [{ method: 'folder.choose', params: { path: FOLDER_IN_USE } }],
    );
    // Told with the first page alone.
    const later = (await off.list('1')).value as StillNeededPageView;
    assert.equal(later.scriptsOff, 0);
    // With script commands on, the core lists those to approve itself.
    const on = wired(ALL, undefined, undefined, { on: true, held: 3 });
    assert.equal(
      ((await on.list()).value as StillNeededPageView).scriptsOff,
      0,
    );
    assert.ok(!on.asked.some(({ method }) => method === 'folder.choose'));
  });

  test('a cursor that isn’t one is refused before the core is asked', async () => {
    const main = wired();
    for (const raw of ['x', '-1', 7, {}]) {
      const answer = await main.fromPage(STILL_NEEDED_IPC.list, [
        'screen-1',
        raw,
      ]);
      assert.equal(answer.ok, false, JSON.stringify(raw));
    }
    assert.deepEqual(main.asked, []);
  });

  test('another origin is refused', async () => {
    const main = wired();
    const answer = await main.fromPage(STILL_NEEDED_IPC.list, ['screen-1'], {
      origin: 'https://example.com',
    });
    assert.equal(answer.ok, false);
    assert.deepEqual(main.asked, []);
  });

  test('Download asks the core to download that toolkit, and nothing else', async () => {
    const main = wired();
    await main.list();
    const answer = await main.press('toolkit:media');
    assert.deepEqual(answer, { ok: true, value: { go: null } });
    assert.deepEqual(main.asked.at(-1), {
      method: 'toolkits.install',
      params: { id: 'media' },
    });
    assert.deepEqual(main.opened, []);
  });

  test('Download answers once the download has started, not once it ends', async () => {
    // The core answers `toolkits.install` only when the whole toolkit is
    // in, which can be minutes: the screen must not wait that long.
    let finish = () => {};
    const main = wired(
      ALL,
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ result: [] });
        }),
    );
    await main.list();
    const answer = await Promise.race([
      main.press('toolkit:media'),
      new Promise((resolve) => setTimeout(() => resolve('waiting'), 5000)),
    ]);
    finish();
    assert.deepEqual(answer, { ok: true, value: { go: null } });
  });

  test('a download refused as it starts says why', async () => {
    const main = wired(ALL, async () => ({
      error: { code: -32000, message: 'No internet connection.' },
    }));
    await main.list();
    const answer = await main.press('toolkit:media');
    assert.equal(answer.ok, false);
  });

  test('a download that fails later is left to the list', async () => {
    let fail = () => {};
    const main = wired(
      ALL,
      () =>
        new Promise((resolve) => {
          fail = () =>
            resolve({ error: { code: -32000, message: 'Download failed.' } });
        }),
    );
    await main.list();
    const answer = await main.press('toolkit:media');
    assert.deepEqual(answer, { ok: true, value: { go: null } });
    // Failing once the press has answered is no unhandled rejection.
    fail();
    await new Promise((resolve) => setImmediate(resolve));
  });

  test('a toolkit under way has no button to press', async () => {
    const main = wired();
    await main.list();
    const answer = await main.press('toolkit:ocr');
    assert.equal(answer.ok, true);
    // Its press is still the core's, and downloading again is harmless;
    // the page draws no button for it.
    const view = (await main.list()).value as StillNeededPageView;
    assert.equal(
      view.items.find(({ key }) => key === 'toolkit:ocr')?.label,
      '',
    );
  });

  test('Open System Settings opens the permission’s own pane', async () => {
    const main = wired();
    await main.list();
    await main.press('permission:accessibility');
    assert.deepEqual(main.opened, [needSettingsUrl('accessibility')]);
  });

  test('Find in App Store searches for the app by its name', async () => {
    const main = wired();
    await main.list();
    await main.press('app:com.example.paint');
    assert.deepEqual(main.opened, [appStoreSearch('Paint')]);
  });

  test('the app’s own launcher shows a script, or a quicklink’s folder choice, by its id', async () => {
    const main = wired();
    const view = (await main.list()).value as StillNeededPageView;
    for (const key of [
      'script:script:support/hello.sh',
      'folder:quicklink:ql-1',
    ]) {
      assert.ok(view.items.find((item) => item.key === key)?.label, key);
    }
    assert.deepEqual(
      (await main.press('script:script:support/hello.sh')).value,
      {
        go: 'launcher',
      },
    );
    assert.deepEqual((await main.press('folder:quicklink:ql-1')).value, {
      go: 'launcher',
    });
    assert.deepEqual(main.shownItems, [
      { itemId: 'script:support/hello.sh' },
      { itemId: 'quicklink:ql-1', chooseFolder: true },
    ]);
    assert.deepEqual(main.opened, []);
  });

  test('a launcher that couldn’t be shown is said, not answered as shown', async () => {
    const main = wired(ALL, undefined, { native: false, on: false });
    await main.list();
    const answer = await main.press('script:script:support/hello.sh');
    assert.equal(answer.ok, false);
    assert.equal(answer.error?.message, LAUNCHER_NOT_SHOWN);
    // The core isn't asked while there is no panel to show it in.
    assert.deepEqual(main.shownItems, []);
  });

  test('a show the core found no screen for is said, not answered as shown', async () => {
    const main = wired(ALL, undefined, {
      native: false,
      on: true,
      screen: false,
    });
    await main.list();
    for (const key of [
      'script:script:support/hello.sh',
      'folder:quicklink:ql-1',
    ]) {
      const answer = await main.press(key);
      assert.equal(answer.ok, false, key);
      assert.equal(answer.error?.message, LAUNCHER_NOT_SHOWN, key);
    }
  });

  test('a script or quicklink gone from the launcher is said, in the core’s words', async () => {
    const main = wired(ALL, undefined, {
      native: false,
      on: true,
      gone: new Set(['script:support/hello.sh', 'quicklink:ql-1']),
    });
    await main.list();
    for (const key of [
      'script:script:support/hello.sh',
      'folder:quicklink:ql-1',
    ]) {
      const answer = await main.press(key);
      assert.equal(answer.ok, false, key);
      assert.equal(answer.error?.message, NOT_THERE, key);
    }
    // The rest still do what they do.
    assert.equal((await main.press('app:com.example.paint')).ok, true);
  });

  test('with the native launcher, nothing is offered that would show the launcher', async () => {
    const main = wired(ALL, undefined, { native: true, on: true });
    const view = (await main.list()).value as StillNeededPageView;
    for (const key of [
      'script:script:support/hello.sh',
      'folder:quicklink:ql-1',
    ]) {
      const item = view.items.find((one) => one.key === key);
      // Still listed, with its words, but with no button.
      assert.ok(item?.title, key);
      assert.ok(item?.detail, key);
      assert.equal(item?.label, '', key);
      const answer = await main.press(key);
      assert.equal(answer.error?.message, NOTHING_TO_PRESS, key);
    }
    // The rest keep their buttons.
    assert.ok(
      view.items.find(({ key }) => key === 'folder:recipe:recipe-1')?.label,
    );
    assert.ok(view.items.find(({ key }) => key === 'toolkit:media')?.label);
    assert.deepEqual(main.shownItems, []);
  });

  test('the native launcher turned on after the list was asked shows nothing', async () => {
    const main = wired();
    await main.list();
    main.launcher.native = true;
    const answer = await main.press('script:script:support/hello.sh');
    assert.equal(answer.error?.message, LAUNCHER_NOT_SHOWN);
    assert.deepEqual(main.shownItems, []);
  });

  test('a caller that isn’t one is refused before the core is asked', async () => {
    const main = wired();
    for (const caller of ['', 'a b', 'x'.repeat(41), '../row']) {
      assert.equal((await main.list(undefined, { caller })).ok, false, caller);
    }
    for (const raw of [7, null, { caller: 'row-1' }]) {
      const answer = await main.fromPage(STILL_NEEDED_IPC.list, [raw]);
      assert.equal(answer.ok, false, JSON.stringify(raw));
    }
    assert.deepEqual(main.asked, []);
  });

  test('one caller asking afresh leaves another’s buttons as they were', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      ...ALL.find(({ kind }) => kind === 'app')!,
      key: `app:com.example.app${i}`,
      title: `App ${i}`,
      press: { do: 'find-app' as const, bundleId: `com.example.app${i}` },
    }));
    const main = wired(many);
    // The screen is shown the first two pages.
    await main.list(undefined, { caller: 'screen-1' });
    await main.list('50', { caller: 'screen-1' });
    // Settings' row asks for the first page as the window comes back.
    await main.list(undefined, { caller: 'row-2' });
    // A button on the screen's second page still does what it says.
    const answer = await main.press('app:com.example.app60', {
      caller: 'screen-1',
    });
    assert.deepEqual(answer, { ok: true, value: { go: null } });
    // The row was never shown it.
    assert.equal(
      (await main.press('app:com.example.app60', { caller: 'row-2' })).error
        ?.message,
      NOTHING_TO_PRESS,
    );
    assert.deepEqual(main.opened, [appStoreSearch('App 60')]);
  });

  test('past the most callers, the one asked of longest ago is let go', async () => {
    const main = wired();
    await main.list(undefined, { caller: 'screen-0' });
    for (let i = 1; i <= MAX_CALLERS; i += 1) {
      await main.list(undefined, { caller: `row-${i}` });
    }
    assert.equal(
      (await main.press('app:com.example.paint', { caller: 'screen-0' })).error
        ?.message,
      NOTHING_TO_PRESS,
    );
    assert.equal(
      (await main.press('app:com.example.paint', { caller: 'row-1' })).ok,
      true,
    );
  });

  test('a rule, a recipe’s folder and a hotkey are the page’s to show', async () => {
    const main = wired();
    await main.list();
    assert.deepEqual((await main.press('rule:rule-1')).value, {
      go: 'recipes',
    });
    assert.deepEqual((await main.press('folder:recipe:recipe-1')).value, {
      go: 'recipes',
    });
    // Keys and Names, at the item's own row.
    assert.deepEqual((await main.press('hotkey:app:com.example.notes')).value, {
      go: 'keys',
      item: 'app:com.example.notes',
    });
    assert.deepEqual(main.opened, []);
    assert.equal(main.launcherShown(), 0);
    assert.equal(
      main.asked.filter(
        ({ method }) =>
          method !== 'folder.stillNeeded' && method !== 'launcher.settings.get',
      ).length,
      0,
    );
  });

  test('a key the page wasn’t shown, or shown to another page, is refused', async () => {
    const main = wired();
    // Before any list was asked for.
    let answer = await main.press('toolkit:media');
    assert.equal(answer.ok, false);
    assert.equal(answer.error?.message, NOTHING_TO_PRESS);
    await main.list();
    for (const key of ['toolkit:pdf', 'app:com.example.other']) {
      answer = await main.press(key);
      assert.equal(answer.error?.message, NOTHING_TO_PRESS, key);
    }
    answer = await main.press('toolkit:media', { page: 8 });
    assert.equal(answer.error?.message, NOTHING_TO_PRESS);
    for (const raw of [undefined, 7, 'erase:all', { key: 'toolkit:media' }]) {
      answer = await main.press(raw);
      assert.equal(answer.ok, false, JSON.stringify(raw));
    }
    assert.equal(
      main.asked.filter(({ method }) => method === 'toolkits.install').length,
      0,
    );
    assert.deepEqual(main.opened, []);
  });

  test('what was done drops off: the first page starts the buttons afresh', async () => {
    const items = [...ALL];
    const main = wired(items);
    await main.list();
    // The app is installed meanwhile, so the core lists it no more.
    items.splice(
      items.findIndex(({ key }) => key === 'app:com.example.paint'),
      1,
    );
    await main.list();
    const answer = await main.press('app:com.example.paint');
    assert.equal(answer.error?.message, NOTHING_TO_PRESS);
    assert.deepEqual(main.opened, []);
  });

  test('later pages add to the buttons kept', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      ...ALL.find(({ kind }) => kind === 'app')!,
      key: `app:com.example.app${i}`,
      title: `App ${i}`,
      press: { do: 'find-app' as const, bundleId: `com.example.app${i}` },
    }));
    const main = wired(many);
    const first = (await main.list()).value as StillNeededPageView;
    assert.equal(first.items.length, 50);
    assert.equal(first.next, '50');
    assert.equal(
      (await main.press('app:com.example.app60')).error?.message,
      NOTHING_TO_PRESS,
    );
    await main.list('50');
    assert.equal((await main.press('app:com.example.app60')).ok, true);
    assert.deepEqual(main.opened, [appStoreSearch('App 60')]);
  });

  test('a press waits while the screen reads its list again, so a later page’s button still works', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      ...ALL.find(({ kind }) => kind === 'app')!,
      key: `app:com.example.app${i}`,
      title: `App ${i}`,
      press: { do: 'find-app' as const, bundleId: `com.example.app${i}` },
    }));
    const main = wired(many);
    const valueOf = async <T>(answer: Promise<Result>): Promise<T> => {
      const { ok, value, error } = await answer;
      if (!ok) throw new Error(error?.message);
      return value as T;
    };
    /** Called once the first page of a reading is in, and its later pages
     *  aren't yet: where a press comes as the screen reads again. */
    let between: (() => void) | null = null;
    const api = {
      list: async (cursor?: string) => {
        const page = await valueOf<StillNeededPageView>(main.list(cursor));
        if (cursor === undefined) between?.();
        return page;
      },
      press: (key: string) => valueOf<{ go: null }>(main.press(key)),
    };
    const turn = inTurn(api);
    // The screen is shown the first two pages.
    await turn.load(100);
    // It reads them again (the window came back, or something is under
    // way), and the person presses a second-page button in between.
    let pressed: Promise<unknown> | null = null;
    let direct: Promise<unknown> | null = null;
    between = () => {
      between = null;
      direct = api
        .press('app:com.example.app60')
        .catch((error: Error) => error.message);
      pressed = turn.press('app:com.example.app61');
    };
    await turn.load(100);
    // Pressed straight away, main had let go of the second page's buttons.
    assert.equal(await direct, NOTHING_TO_PRESS);
    // Pressed in turn, it waits for the reading and does what it says.
    assert.deepEqual(await pressed, { go: null });
    assert.deepEqual(main.opened, [appStoreSearch('App 61')]);
  });
});

describe('the screen', () => {
  test('each kind under its heading, in the core’s order', () => {
    const { page } = stillNeededPageOf(answerOf());
    const groups = byKind([...page.items].reverse());
    assert.deepEqual(
      groups.map(({ kind }) => kind),
      STILL_NEEDED_KINDS.filter((kind) =>
        page.items.some((i) => i.kind === kind),
      ),
    );
    for (const kind of STILL_NEEDED_KINDS) assert.ok(KIND_HEADINGS[kind]);
    assert.equal(busyWords('toolkit'), 'Downloading…');
  });

  /** A fake bridge over the core's own pages of `items`. */
  const bridgeOf = (items = ALL) => {
    const cursors: (string | undefined)[] = [];
    const api: Pick<StillNeededApi, 'list'> = {
      list: async (cursor) => {
        cursors.push(cursor);
        return stillNeededPageOf(answerOf(items, cursor, 2)).page;
      },
    };
    return { api, cursors };
  };

  test('asking again fetches as many as were shown, then stops', async () => {
    const { api, cursors } = bridgeOf();
    const list = await loadStillNeeded(api, 5);
    assert.equal(list.items.length, 6);
    assert.deepEqual(cursors, [undefined, '2', '4']);
    assert.equal(list.next, '6');
    const more = await loadMore(api, list);
    assert.equal(more.items.length, Math.min(8, ALL.length));
    const first = await loadStillNeeded(api, 0);
    assert.equal(first.items.length, 2);
    assert.equal(anyBusy(first), true);
    assert.equal(anyBusy(null), false);
  });

  let NeedsList: typeof import('../../renderer/settings/folder/StillNeeded').NeedsList;
  let StillNeededScreen: typeof import('../../renderer/settings/folder/StillNeeded').StillNeededScreen;
  before(async () => {
    const never = () => new Promise<never>(() => {});
    Object.assign(globalThis, {
      window: {
        stillNeeded: { list: never, press: never },
        usage: {},
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    ({ NeedsList, StillNeededScreen } =
      await import('../../renderer/settings/folder/StillNeeded'));
  });

  const listOf = () => {
    const { page } = stillNeededPageOf(answerOf());
    return {
      items: page.items,
      total: page.total,
      next: page.next,
      scriptsOff: 0,
    };
  };

  test('lists each thing with its button, named by the thing', () => {
    const page = renderToStaticMarkup(
      createElement(NeedsList, {
        list: listOf(),
        disabled: false,
        onPress: () => {},
      }),
    );
    assert.match(page, />Toolkits to Download<\/h2>/);
    assert.match(page, />Apps That Aren’t Installed<\/h2>/);
    const media = /id="([^"]+)"[^>]*>Media Toolkit</.exec(page)?.[1];
    assert.ok(media);
    assert.match(
      page,
      new RegExp(
        `<button[^>]*aria-describedby="${media}"[^>]*>Download</button>`,
      ),
    );
    assert.match(
      page,
      />Tools your recipes and settings use need it on this Mac\. 300\.0 MB\./,
    );
    // Under way: words where its button would be.
    assert.match(page, />Downloading…</);
    assert.equal((page.match(/>Download<\/button>/g) ?? []).length, 1);
    assert.match(page, /role="status"[^>]*>\d+ things can’t come in a folder/);
  });

  test('says in its own row why a button couldn’t do what it says', () => {
    const page = renderToStaticMarkup(
      createElement(NeedsList, {
        list: listOf(),
        disabled: false,
        problems: { 'script:script:support/hello.sh': LAUNCHER_NOT_SHOWN },
        onPress: () => {},
      }),
    );
    const row = /<li[^>]*>(?:(?!<\/li>).)*>Hello<(?:(?!<\/li>).)*<\/li>/.exec(
      page,
    )?.[0];
    assert.ok(row);
    assert.match(row, /role="alert"/);
    assert.ok(row.includes(LAUNCHER_NOT_SHOWN));
    assert.equal((page.match(/role="alert"/g) ?? []).length, 1);
  });

  test('is a dialog whose focus starts on Done, and offers more while there is', () => {
    const first = { ...listOf(), next: '50' };
    const page = renderToStaticMarkup(
      createElement(StillNeededScreen, {
        first,
        onGo: () => {},
        onDone: () => {},
      }),
    );
    assert.match(page, /role="dialog"/);
    assert.match(page, />What This Mac Still Needs</);
    const focused = page.match(/<[^>]*autofocus[^>]*>/gi) ?? [];
    assert.equal(focused.length, 1);
    assert.match(focused[0], /<button/);
    assert.match(page, /autofocus=""[^>]*>Done<\/button>|>Done<\/button>/);
    assert.match(page, />Show More<\/button>/);
    const none = renderToStaticMarkup(
      createElement(StillNeededScreen, {
        first: listOf(),
        onGo: () => {},
        onDone: () => {},
      }),
    );
    assert.doesNotMatch(none, /Show More/);
  });

  test('says it is looking before the list comes', () => {
    const page = renderToStaticMarkup(
      createElement(StillNeededScreen, { onGo: () => {}, onDone: () => {} }),
    );
    assert.match(page, />Looking…</);
  });
});

describe('each part of the page asks as itself', () => {
  test('two parts are named apart, and each names itself every time', async () => {
    const asked: string[] = [];
    const api = {
      list: async (caller: string) => {
        asked.push(caller);
        return { items: [], total: 0, next: null, scriptsOff: 0 };
      },
      press: async (caller: string) => {
        asked.push(caller);
        return { go: null };
      },
    };
    const screen = callerApi(api, 'screen');
    const row = callerApi(api, 'row');
    await screen.list();
    await row.list();
    await screen.press('toolkit:media');
    assert.equal(asked[0], asked[2]);
    assert.notEqual(asked[0], asked[1]);
    assert.match(asked[0], /^screen-\d+$/);
    assert.match(asked[1], /^row-\d+$/);
  });
});
