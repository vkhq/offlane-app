// SPDX-License-Identifier: GPL-3.0-or-later
// Disk Tidy's window as the app draws it: what main takes of what the page
// sends and what it refuses before the core sees it, the ticks the page
// keeps (as the core ticked them, as the person changed them, and after a
// move), what the ticks add up to, a group of copies that can't all go,
// the words of the choices, and the window's messages: each reaching its
// one method for the page that asks, and refused for any other page.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { IpcMainInvokeEvent } from 'electron';

import { localOwner } from 'offlane-core/shared/core/owner';
import type { AppTidyItem } from 'offlane-core/shared/tidy/apps';
import type { DuplicateGroup } from 'offlane-core/shared/tidy/duplicates';
import type { TidyItem } from 'offlane-core/shared/tidy/rules';
import type { CallContext } from 'offlane-core/dist/core.js';
import { registerTidyIpc, TIDY_METHODS } from '../../../main/launcher/tidyIpc';
import {
  addPage,
  appsItemsRequest,
  appsMovable,
  appsScanRequest,
  daysText,
  diskMovable,
  duplicateFiles,
  duplicatesScanRequest,
  firstTicks,
  groupRefusals,
  groupsRequest,
  idsRequest,
  itemsRequest,
  keptTicks,
  MOST_IDS,
  monthsText,
  moveQuestion,
  ruleTicks,
  scannedText,
  scanRequest,
  TIDY_IPC,
  TIDY_PAGE,
  tickedSum,
  ticksWith,
  withSection,
  withTick,
} from '../../../shared/launcher/diskTidy';

/** Something a clean-up scan found. */
const cache = (id: string, over: Partial<TidyItem> = {}): TidyItem => ({
  id,
  rule: 'user-caches',
  label: `~/Library/Caches/com.maker.${id}`,
  bytes: 1000,
  whole: true,
  modifiedAt: 0,
  kept: null,
  ticked: true,
  ...over,
});

/** Something an apps scan found. */
const app = (id: string, over: Partial<AppTidyItem> = {}): AppTidyItem => ({
  id,
  section: 'leftovers',
  label: `~/Library/Application Support/com.gone.${id}`,
  detail: 'Left by com.gone.app.',
  bytes: 500,
  whole: true,
  kept: null,
  ticked: false,
  ...over,
});

/** A group of copies, the first suggested to keep. */
const copies = (id: string, files: number, count = files): DuplicateGroup => ({
  id,
  kind: 'same',
  title: `${count} Copies`,
  count,
  bytes: 300 * count,
  spareBytes: 300 * (count - 1),
  files: Array.from({ length: files }, (_, at) => ({
    id: `${id}-${at}`,
    label: `~/Documents/report ${at}.pdf`,
    bytes: 300,
    modifiedAt: 0,
    keep: at === 0,
    ticked: at > 0,
  })),
});

describe('what main takes of what the page sends', () => {
  test('a clean-up scan takes only an age offered', () => {
    assert.deepEqual(scanRequest(undefined), {});
    assert.deepEqual(scanRequest(null), {});
    assert.deepEqual(scanRequest(90), { downloadAge: 90 });
    for (const bad of [45, '90', 0, -30, 90.5, {}, [90]]) {
      assert.throws(() => scanRequest(bad), /Invalid request/, String(bad));
    }
  });

  test('an apps scan takes only a number of months offered', () => {
    assert.deepEqual(appsScanRequest(undefined), {});
    assert.deepEqual(appsScanRequest(12), { months: 12 });
    for (const bad of [1, '6', 36, Number.NaN]) {
      assert.throws(() => appsScanRequest(bad), /Invalid request/);
    }
  });

  test('a page names one known rule, kind or section, and a place to start', () => {
    assert.deepEqual(itemsRequest('logs', undefined), {
      rule: 'logs',
      offset: 0,
      limit: TIDY_PAGE,
    });
    assert.deepEqual(groupsRequest('similar', 50), {
      kind: 'similar',
      offset: 50,
      limit: TIDY_PAGE,
    });
    assert.deepEqual(appsItemsRequest('login-items', 0), {
      section: 'login-items',
      offset: 0,
      limit: TIDY_PAGE,
    });
    assert.throws(() => itemsRequest('everything', 0), /Invalid request/);
    assert.throws(() => itemsRequest(undefined, 0), /Invalid request/);
    assert.throws(() => groupsRequest('same', -1), /Invalid request/);
    assert.throws(() => appsItemsRequest('leftovers', 1.5), /Invalid request/);
    assert.throws(() => appsItemsRequest('leftovers', '10'), /Invalid request/);
  });

  test('a move names ids a scan gave, each once, as many as the core takes', () => {
    assert.deepEqual(idsRequest(['a', 'b', 'a']), { ids: ['a', 'b'] });
    const most = Array.from({ length: MOST_IDS }, (_, at) => `id${at}`);
    assert.equal(idsRequest(most).ids.length, MOST_IDS);
    for (const bad of [
      [],
      'a',
      [''],
      [7],
      ['x'.repeat(33)],
      ['/Users/me/Library'.padEnd(40, 'x')],
      [...most, 'one more'],
      null,
    ]) {
      assert.throws(() => idsRequest(bad), /Invalid request/);
    }
  });

  test('a duplicates scan takes places offered, a size offered and a yes or no', () => {
    const good = {
      places: ['Documents', 'Pictures'],
      smallest: 1_000_000,
      pictures: true,
    };
    assert.deepEqual(duplicatesScanRequest(good), good);
    for (const bad of [
      null,
      [],
      { ...good, places: [] },
      { ...good, places: ['Library'] },
      { ...good, places: ['/'] },
      { ...good, places: ['Documents', 'Documents'] },
      { ...good, places: 'Documents' },
      { ...good, smallest: 5 },
      { ...good, smallest: undefined },
      { ...good, pictures: 'yes' },
      { ...good, path: '/Users' },
    ]) {
      assert.throws(() => duplicatesScanRequest(bad), /Invalid request/);
    }
  });
});

describe('the ticks the page keeps', () => {
  test('a fresh list is ticked as the core ticked it, where things may go', () => {
    const items = [
      cache('a'),
      cache('b', { ticked: false }),
      // Kept while its app runs: never ticked, whatever the core said.
      cache('c', { kept: 'running' }),
      // The Trash itself is only emptied.
      cache('d', { rule: 'trash' }),
    ];
    assert.deepEqual([...firstTicks(items, diskMovable)], ['a']);
  });

  test('a row read again keeps the tick the person chose; a new one comes as the core ticked it', () => {
    let ticked = firstTicks([cache('a'), cache('b')], diskMovable);
    ticked = withTick(ticked, 'a', false);
    const seen = new Set(['a', 'b']);
    ticked = ticksWith(ticked, seen, [cache('a'), cache('c')], diskMovable);
    assert.deepEqual([...ticked].sort(), ['b', 'c']);
  });

  test('after a move, only ticks that still name a row stay', () => {
    const ticked = new Set(['a', 'b', 'c']);
    assert.deepEqual([...keptTicks(ticked, [cache('b')])], ['b']);
  });

  test('ticking a whole section leaves what can’t go', () => {
    const items = [
      app('a'),
      app('b', { kept: 'listed', section: 'login-items' }),
      app('c', { kept: 'running' }),
    ];
    const all = withSection(new Set(), items, appsMovable, true);
    assert.deepEqual([...all], ['a']);
    assert.deepEqual([...withSection(all, items, appsMovable, false)], []);
  });

  test('the sum counts only ticked rows that may go', () => {
    const items = [
      cache('a', { bytes: 100 }),
      cache('b', { bytes: 200 }),
      cache('c', { bytes: 400, kept: 'apps-unknown' }),
    ];
    assert.deepEqual(
      tickedSum(items, new Set(['a', 'c', 'gone']), diskMovable),
      { ids: ['a'], count: 1, bytes: 100 },
    );
  });

  test('a row read twice is drawn once', () => {
    assert.deepEqual(
      addPage([cache('a'), cache('b')], [cache('b'), cache('c')]).map(
        ({ id }) => id,
      ),
      ['a', 'b', 'c'],
    );
  });

  test('only rules whose rows go to the Trash have ticks', () => {
    assert.equal(ruleTicks('user-caches'), true);
    assert.equal(ruleTicks('old-downloads'), true);
    assert.equal(ruleTicks('ios-backups'), false);
    assert.equal(ruleTicks('trash'), false);
  });
});

describe('groups of copies', () => {
  test('every file of a group ticked is refused, as one always stays', () => {
    const groups = [copies('g1', 3), copies('g2', 2)];
    const all = new Set(duplicateFiles(groups).map(({ id }) => id));
    const refusals = groupRefusals(groups, all);
    assert.deepEqual([...refusals.keys()], ['g1', 'g2']);
    assert.ok(
      groupRefusals(
        groups,
        firstTicks(duplicateFiles(groups), () => true),
      ).size === 0,
    );
  });

  test('a group cut short keeps the files the page never saw', () => {
    const group = copies('g', 2, 40);
    const all = new Set(group.files.map(({ id }) => id));
    assert.equal(groupRefusals([group], all).size, 0);
  });

  test('the files ticked at first are the copies, not the one to keep', () => {
    const files = duplicateFiles([copies('g', 3)]);
    assert.deepEqual([...firstTicks(files, () => true)], ['g-1', 'g-2']);
  });
});

describe('the words drawn', () => {
  test('ages and months as the choices say them', () => {
    assert.deepEqual([30, 90, 180, 365].map(daysText), [
      '30 Days',
      '3 Months',
      '6 Months',
      '1 Year',
    ]);
    assert.deepEqual([3, 6, 12, 24].map(monthsText), [
      '3 Months',
      '6 Months',
      '1 Year',
      '2 Years',
    ]);
  });

  test('what Move to Trash asks', () => {
    assert.match(
      moveQuestion(1, 1_000_000),
      /^Move 1 item \(.+\) to the Trash\?$/,
    );
    assert.match(moveQuestion(1200, 5), /^Move 1,200 items/);
  });

  test('when a part was scanned', () => {
    const now = 1_765_000_000_000;
    assert.equal(scannedText(now, now), 'Scanned just now');
    assert.equal(scannedText(now - 60_000, now), 'Scanned 1 minute ago');
    assert.equal(scannedText(now - 3 * 3_600_000, now), 'Scanned 3 hours ago');
    assert.equal(scannedText(now - 2 * 86_400_000, now), 'Scanned 2 days ago');
    assert.equal(scannedText(now + 5000, now), 'Scanned just now');
  });
});

const APP_ORIGIN = 'app://bundle/main_window';

function tidyIpc() {
  const handlers = new Map<
    string,
    (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
  >();
  const calls: { name: string; owner: string; params: unknown }[] = [];
  const opened: number[] = [];
  registerTidyIpc({
    ipcMain: {
      handle: (
        channel: string,
        handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
      ) => void handlers.set(channel, handler),
      on: () => {
        throw new Error('No one-way messages');
      },
    } as never,
    registry: {
      has: () => true,
      call: async (name: string, ctx: CallContext, params: unknown) => {
        calls.push({ name, owner: ctx.owner, params });
        return { result: { name } };
      },
    },
    appOrigin: APP_ORIGIN,
    open: () => void opened.push(1),
  });
  const invokeFrom = (url: string, channel: string, ...args: unknown[]) =>
    handlers.get(channel)!(
      { senderFrame: { url }, sender: { id: 5 } } as never,
      ...args,
    );
  const invoke = (channel: string, ...args: unknown[]) =>
    invokeFrom(`${APP_ORIGIN}/disk-tidy`, channel, ...args);
  return { handlers, calls, opened, invoke, invokeFrom };
}

describe('Disk Tidy’s messages to main', () => {
  test('every message is answered, each reaching the one method it names', async () => {
    const w = tidyIpc();
    assert.deepEqual(
      [...w.handlers.keys()].sort(),
      Object.values(TIDY_IPC).sort(),
    );
    const sent: Record<keyof typeof TIDY_METHODS, unknown[]> = {
      [TIDY_IPC.reports]: [],
      [TIDY_IPC.scan]: [30],
      [TIDY_IPC.items]: ['logs', 50],
      [TIDY_IPC.trash]: [['a']],
      [TIDY_IPC.emptyTrash]: [],
      [TIDY_IPC.duplicatesScan]: [
        { places: ['Desktop'], smallest: 10_000, pictures: false },
      ],
      [TIDY_IPC.duplicatesGroups]: ['same'],
      [TIDY_IPC.duplicatesTrash]: [['b']],
      [TIDY_IPC.appsScan]: [3],
      [TIDY_IPC.appsItems]: ['unused-apps'],
      [TIDY_IPC.appsTrash]: [['c']],
    };
    for (const [channel, args] of Object.entries(sent)) {
      const method = TIDY_METHODS[channel as keyof typeof TIDY_METHODS];
      assert.deepEqual(await w.invoke(channel, ...args), {
        ok: true,
        value: { name: method },
      });
      assert.equal(w.calls.at(-1)?.name, method);
      assert.equal(w.calls.at(-1)?.owner, localOwner(5));
    }
    assert.deepEqual(
      w.calls.map(({ params }) => params),
      [
        undefined,
        { downloadAge: 30 },
        { rule: 'logs', offset: 50, limit: TIDY_PAGE },
        { ids: ['a'] },
        undefined,
        { places: ['Desktop'], smallest: 10_000, pictures: false },
        { kind: 'same', offset: 0, limit: TIDY_PAGE },
        { ids: ['b'] },
        { months: 3 },
        { section: 'unused-apps', offset: 0, limit: TIDY_PAGE },
        { ids: ['c'] },
      ],
    );
  });

  test('a request main can’t take is refused before the core sees it', async () => {
    const w = tidyIpc();
    for (const [channel, args] of [
      [TIDY_IPC.scan, [7]],
      [TIDY_IPC.items, ['../../', 0]],
      [TIDY_IPC.trash, [['/Users/me/Documents/a-very-long-path-name']]],
      [
        TIDY_IPC.duplicatesScan,
        [{ places: ['/'], smallest: 10_000, pictures: true }],
      ],
      [TIDY_IPC.appsTrash, [[]]],
      [TIDY_IPC.appsScan, [-1]],
    ] as const) {
      assert.deepEqual(await w.invoke(channel, ...args), {
        ok: false,
        error: { message: 'Forbidden' },
      });
    }
    assert.deepEqual(w.calls, []);
  });

  test('a page from anywhere else is refused, and opens nothing', async () => {
    const w = tidyIpc();
    const elsewhere = 'https://example.com/disk-tidy';
    assert.deepEqual(await w.invokeFrom(elsewhere, TIDY_IPC.trash, ['a']), {
      ok: false,
      error: { message: 'Forbidden' },
    });
    assert.deepEqual(await w.invokeFrom(elsewhere, TIDY_IPC.open), {
      ok: false,
      error: { message: 'Forbidden' },
    });
    assert.deepEqual(w.calls, []);
    assert.deepEqual(w.opened, []);
    assert.deepEqual(await w.invoke(TIDY_IPC.open), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(w.opened, [1]);
  });
});
