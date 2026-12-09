// SPDX-License-Identifier: GPL-3.0-or-later
// The Activity Board as the app draws it: what it takes of the core's
// readings and what it refuses, apps' paths kept from the page, the
// history read a page at a time, the readings each graph keeps and the
// lines it draws, what the measures and the battery's health say, and the
// board's messages to main: started and stopped for the page that asks,
// stopped as that page goes, and refused for any other page.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { IpcMainInvokeEvent } from 'electron';

import { localOwner } from 'offlane-core/shared/core/owner';
import {
  type ActivitySample,
  HISTORY_PAGE_MAX,
} from 'offlane-core/shared/system/activity';
import type { CallContext } from 'offlane-core/dist/core.js';
import {
  ACTIVITY_METHODS,
  registerActivityIpc,
} from '../../../main/launcher/activityIpc';
import {
  ACTIVITY_IPC,
  batteryHealth,
  type BoardHistoryPage,
  boardNote,
  FIRST_READING_MS,
  GRAPH_HEIGHT,
  GRAPH_WIDTH,
  graphTop,
  historyOf,
  historyParams,
  keepSamples,
  linePath,
  liveOf,
  measureText,
  MOST_HISTORY_PAGES,
  readHistory,
  sampleOf,
} from '../../../shared/launcher/activityBoard';

const AT = 1_765_000_000_000;

/** A reading as the core makes one, with every part read. */
function reading(at = AT): ActivitySample {
  return {
    at,
    span: 2000,
    cpu: { busy: 0.25, user: 0.15, system: 0.1 },
    gpu: 0.4,
    power: { cpu: 1.2, gpu: 0.8, ane: null, dram: 0.1, total: 2.1 },
    memory: {
      total: 16e9,
      used: 8e9,
      apps: 5e9,
      wired: 2e9,
      compressed: 1e9,
      cached: 3e9,
      share: 0.5,
    },
    battery: {
      percent: 80,
      onBattery: true,
      charging: false,
      minutesLeft: 125,
      cycleCount: 312,
      health: 0.91,
      worn: false,
      designCapacity: 5000,
      maxCapacity: 4550,
      temperature: 31.25,
    },
    thermal: 'fair',
    disk: { free: 100e9, total: 500e9, read: 2e6, written: 1e6 },
    network: { down: 1.5e6, up: 2e4 },
  };
}

const APP = {
  name: 'TextEdit',
  path: '/System/Applications/TextEdit.app',
  value: 1.5,
  text: '150%',
};

describe('a reading the core said', () => {
  test('is taken as it is, and its apps without their paths', () => {
    const live = liveOf({
      ...reading(),
      apps: { cpu: [APP], memory: [], energy: [{ ...APP, path: null }] },
    });
    assert.ok(live);
    const { apps, ...sample } = live;
    assert.deepEqual(sample, reading());
    assert.deepEqual(apps.cpu, [
      { name: 'TextEdit', value: 1.5, text: '150%' },
    ]);
    assert.deepEqual(apps.energy, [
      { name: 'TextEdit', value: 1.5, text: '150%' },
    ]);
    // Nowhere in what the page is given is there a path.
    assert.ok(!JSON.stringify(live).includes('/System'));
  });

  test('none yet, or what isn’t one, is nothing to draw', () => {
    assert.equal(liveOf(null), null);
    assert.equal(liveOf('reading'), null);
    assert.equal(liveOf({ ...reading(), at: 'now' }), null);
    assert.equal(liveOf({ ...reading(), at: -1 }), null);
    assert.equal(sampleOf([reading()]), null);
  });

  test('a part that isn’t what it should be is not available, and the rest stays', () => {
    const sample = sampleOf({
      ...reading(),
      cpu: { busy: 'high' },
      gpu: Number.NaN,
      power: { total: -1 },
      memory: { total: 0, used: 1, share: 0 },
      battery: { percent: 50 },
      thermal: 'melting',
      network: { down: 1 },
    });
    assert.ok(sample);
    assert.equal(sample.cpu, null);
    assert.equal(sample.gpu, null);
    assert.equal(sample.power, null);
    assert.equal(sample.memory, null);
    assert.equal(sample.battery, null);
    assert.equal(sample.thermal, null);
    assert.equal(sample.network, null);
    assert.deepEqual(sample.disk, reading().disk);
  });

  test('shares are held between none and all, and a battery’s health that went wrong is dropped', () => {
    const sample = sampleOf({
      ...reading(),
      cpu: { busy: 1.4, user: -0.2, system: 0.5 },
      battery: {
        ...reading().battery,
        percent: 140,
        health: 3,
        cycleCount: 2.5,
      },
    });
    assert.deepEqual(sample?.cpu, { busy: 1, user: 0, system: 0.5 });
    assert.equal(sample?.battery?.percent, 100);
    assert.equal(sample?.battery?.health, null);
    assert.equal(sample?.battery?.cycleCount, null);
  });

  test('apps are few, named, and their words short', () => {
    const many = Array.from({ length: 30 }, (_, at) => ({
      name: `App ${at}`,
      value: 30 - at,
      text: 'x'.repeat(500),
    }));
    const live = liveOf({
      ...reading(),
      apps: {
        cpu: [...many, { name: '', value: 1, text: '1%' }],
        memory: [{ name: 'Bad', value: -5, text: '–' }, 'Finder', null],
        energy: 'all of them',
      },
    });
    assert.equal(live?.apps.cpu.length, 10);
    assert.equal(live?.apps.cpu[0].text.length, 200);
    assert.deepEqual(live?.apps.memory, []);
    assert.deepEqual(live?.apps.energy, []);
  });
});

describe('the history, a page at a time', () => {
  /** A history of `count` readings a minute apart, paged as the core
   *  pages it, keeping each `after` it was asked with. */
  function paged(count: number, size = HISTORY_PAGE_MAX) {
    const all = Array.from({ length: count }, (_, at) =>
      reading(AT + at * 60_000),
    );
    const asked: (number | null)[] = [];
    const page = async (after: number | null): Promise<BoardHistoryPage> => {
      asked.push(after);
      const from = after === null ? 0 : all.findIndex((one) => one.at > after);
      if (from < 0) return { samples: [], next: null };
      const samples = all.slice(from, from + size);
      return {
        samples,
        next: from + size < all.length ? samples.at(-1)!.at : null,
      };
    };
    return { all, asked, page };
  }

  test('every page is read until the last, the oldest first', async () => {
    const { all, asked, page } = paged(1000);
    const read = await readHistory(page);
    assert.deepEqual(read, all);
    assert.deepEqual(asked, [null, all[359].at, all[719].at]);
  });

  test('from a time, only what came after it is read', async () => {
    const { all, asked, page } = paged(500);
    const read = await readHistory(page, all[449].at);
    assert.deepEqual(read, all.slice(450));
    assert.deepEqual(asked, [all[449].at]);
  });

  test('an empty history is one page', async () => {
    const { asked, page } = paged(0);
    assert.deepEqual(await readHistory(page), []);
    assert.deepEqual(asked, [null]);
  });

  test('a page that says to go on from no later stops it, rather than going round forever', async () => {
    let asked = 0;
    const read = await readHistory(async () => {
      asked += 1;
      return { samples: [reading()], next: AT };
    }, AT);
    assert.equal(asked, 1);
    assert.equal(read.length, 1);
  });

  test('no more than a day of pages is read', async () => {
    let asked = 0;
    await readHistory(async (after) => {
      asked += 1;
      const at = (after ?? AT) + 60_000;
      return { samples: [reading(at)], next: at };
    });
    assert.equal(asked, MOST_HISTORY_PAGES);
  });

  test('what the core answers is checked: bad readings left out, a page cut', () => {
    const page = historyOf({
      samples: [reading(), 'reading', { at: 'then' }, reading(AT + 60_000)],
      next: AT + 60_000,
    });
    assert.deepEqual(page.samples, [reading(), reading(AT + 60_000)]);
    assert.equal(page.next, AT + 60_000);
    assert.deepEqual(historyOf(null), { samples: [], next: null });
    assert.deepEqual(historyOf({ samples: [], next: 'more' }), {
      samples: [],
      next: null,
    });
    const long = historyOf({
      samples: Array.from({ length: 1000 }, (_, at) => reading(AT + at)),
      next: null,
    });
    assert.equal(long.samples.length, HISTORY_PAGE_MAX);
  });

  test('the page asks from the start or after a time, and nothing else', () => {
    assert.deepEqual(historyParams(null), {});
    assert.deepEqual(historyParams(undefined), {});
    assert.deepEqual(historyParams(AT), { after: AT });
    for (const bad of ['1', -1, Number.NaN, Infinity, {}, [AT]]) {
      assert.throws(() => historyParams(bad), /Not a time/, String(bad));
    }
  });
});

describe('the readings a graph keeps', () => {
  const at = (...times: number[]) => times.map((time) => ({ at: time }));

  test('each time once, the newer winning, the oldest first', () => {
    const kept = keepSamples(
      [
        { at: 3, n: 'old' },
        { at: 1, n: 'a' },
      ],
      [
        { at: 3, n: 'new' },
        { at: 2, n: 'b' },
      ],
      0,
      10,
    );
    assert.deepEqual(kept, [
      { at: 1, n: 'a' },
      { at: 2, n: 'b' },
      { at: 3, n: 'new' },
    ]);
  });

  test('none from before the graph starts, and at most so many, the newest kept', () => {
    assert.deepEqual(keepSamples(at(1, 2, 3), at(4, 5), 2, 10), at(2, 3, 4, 5));
    assert.deepEqual(keepSamples(at(1, 2, 3), at(4, 5), 0, 2), at(4, 5));
    assert.deepEqual(keepSamples(at(1), at(2), 0, 0), []);
  });
});

describe('the lines a graph draws', () => {
  const busy = (sample: ActivitySample) => sample.cpu?.busy ?? null;
  const span = { from: AT, to: AT + 10_000, top: 1, everyMs: 2000 };

  test('each reading where its time and value fall', () => {
    const d = linePath([reading(AT), reading(AT + 10_000)], busy, {
      ...span,
      everyMs: 5000,
    });
    const y = (GRAPH_HEIGHT * 0.75).toFixed(1);
    assert.equal(d, `M0.0 ${y} L${GRAPH_WIDTH.toFixed(1)} ${y}`);
  });

  test('a reading not available breaks the line', () => {
    const none = { ...reading(AT + 2000), cpu: null };
    const d = linePath(
      [reading(AT), none, reading(AT + 4000), reading(AT + 6000)],
      busy,
      span,
    );
    assert.deepEqual(
      d
        .split(' ')
        .filter((part) => /^[ML]/.test(part))
        .map((part) => part[0]),
      ['M', 'M', 'L'],
    );
  });

  test('a gap of more than three readings’ time breaks it too', () => {
    const d = linePath([reading(AT), reading(AT + 8000 + 1)], busy, span);
    assert.equal((d.match(/M/g) ?? []).length, 2);
    assert.ok(!d.includes('L'));
  });

  test('what is out of the graph is held to its edge, and nothing is drawn of nothing', () => {
    const high = {
      ...reading(AT + 5000),
      power: { ...reading().power!, total: 50 },
    };
    const d = linePath([high], (s) => s.power?.total ?? null, {
      ...span,
      top: 10,
    });
    assert.match(d, / 0\.0$/);
    assert.equal(linePath([], busy, span), '');
    assert.equal(linePath([reading()], busy, { ...span, to: AT }), '');
    assert.equal(linePath([reading(AT - 1)], busy, span), '');
  });

  test('a graph scaled to its most goes up to a round number over it', () => {
    assert.equal(graphTop([0.3, 2.1], 1), 5);
    assert.equal(graphTop([0.3], 1), 1);
    assert.equal(graphTop([1.2e6, 3e5], 1e5), 2e6);
    assert.equal(graphTop([7e6], 1e5), 1e7);
    assert.equal(graphTop([], 0), 1);
    assert.equal(graphTop([Number.NaN], 1), 1);
  });
});

describe('what the board says', () => {
  test('each measure, and those this Mac can’t read', () => {
    assert.deepEqual(measureText('cpu', reading()), {
      value: '25%',
      detail: 'User 15%, system 10%',
    });
    assert.equal(measureText('power', reading()).value, '2.1 W');
    assert.equal(
      measureText('power', reading()).detail,
      'CPU 1.2 W, GPU 800 mW, memory 100 mW',
    );
    assert.equal(
      measureText('battery', reading()).detail,
      'On battery, 2:05 left',
    );
    const none = { ...reading(), gpu: null, battery: null, disk: null };
    assert.equal(measureText('gpu', none).detail, 'Not available on this Mac');
    assert.equal(
      measureText('battery', none).detail,
      'This Mac has no battery',
    );
    assert.equal(measureText('disk', none).value, '–');
    assert.equal(measureText('cpu', null).detail, 'Waiting for a reading');
  });

  test('the battery’s health, and what its controller didn’t say', () => {
    const battery = reading().battery!;
    assert.deepEqual(batteryHealth(battery), [
      { label: 'Condition', value: 'Normal' },
      { label: 'Holds', value: '91% of what it held new' },
      { label: 'Capacity', value: '4550 of 5000 mAh' },
      { label: 'Cycle Count', value: '312' },
      { label: 'Temperature', value: '31.3 °C' },
    ]);
    const worn = batteryHealth({ ...battery, health: 0.7, worn: true });
    assert.match(worn[0].value, /^Worn/);
    const unknown = batteryHealth({
      ...battery,
      health: null,
      cycleCount: null,
      designCapacity: null,
      temperature: null,
    });
    assert.deepEqual(
      unknown.map(({ value }) => value),
      Array(5).fill('Not available'),
    );
  });

  test('reading, nothing read while the launcher is off, and readings stopped', () => {
    assert.equal(boardNote(null, AT, AT + 1000), 'Reading this Mac…');
    assert.match(
      boardNote(null, AT, AT + FIRST_READING_MS) ?? '',
      /while the launcher is on/,
    );
    assert.equal(boardNote({ at: AT }, AT, AT + 3000), null);
    assert.match(boardNote({ at: AT }, AT, AT + 60_000) ?? '', /stopped/);
  });
});

/** A page as main sees it: its number, and word of it going. */
function fakePage(id: number) {
  const listeners = new Map<string, (() => void)[]>();
  const add = (event: string, listener: () => void) => {
    listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  };
  return {
    id,
    once: add,
    on: add,
    fire: (event: string) => {
      for (const listener of listeners.get(event) ?? []) listener();
    },
  };
}

const APP_ORIGIN = 'app://bundle/main_window';

function boardIpc(
  answer: (name: string, params: unknown) => unknown = () => null,
) {
  const handlers = new Map<
    string,
    (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
  >();
  const calls: { name: string; owner: string; params: unknown }[] = [];
  const opened: number[] = [];
  const letGo: number[] = [];
  const board = registerActivityIpc({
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
        return { result: answer(name, params) };
      },
    },
    appOrigin: APP_ORIGIN,
    open: () => void opened.push(1),
    letGo: (page) => void letGo.push(page),
    log: () => {},
  });
  const invoke = (
    channel: string,
    page: ReturnType<typeof fakePage>,
    ...args: unknown[]
  ) =>
    handlers.get(channel)!(
      {
        senderFrame: { url: `${APP_ORIGIN}/activity-board` },
        sender: page,
      } as never,
      ...args,
    );
  const invokeFrom = (channel: string, url: string, ...args: unknown[]) =>
    handlers.get(channel)!(
      { senderFrame: { url }, sender: fakePage(99) } as never,
      ...args,
    );
  return { board, calls, opened, letGo, invoke, invokeFrom, handlers };
}

/** Lets a promise main started settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('the board’s messages to main', () => {
  test('each reaches the method the table names', () => {
    assert.deepEqual(ACTIVITY_METHODS, {
      [ACTIVITY_IPC.live]: 'launcher.activity.watch',
      [ACTIVITY_IPC.stop]: 'launcher.activity.watch',
      [ACTIVITY_IPC.history]: 'launcher.activity.history',
    });
  });

  test('asking for the latest keeps the board open for that page, and gives no path', async () => {
    const w = boardIpc(() => ({ ...reading(), apps: { cpu: [APP] } }));
    const page = fakePage(7);
    const answer = (await w.invoke(ACTIVITY_IPC.live, page)) as {
      ok: true;
      value: unknown;
    };
    assert.equal(answer.ok, true);
    assert.ok(!JSON.stringify(answer.value).includes('TextEdit.app'));
    assert.deepEqual(w.calls, [
      {
        name: 'launcher.activity.watch',
        owner: localOwner(7),
        params: { on: true },
      },
    ]);
    assert.equal(w.board.watching(7), true);
  });

  test('stopping asks the core once, and only for a page with a board', async () => {
    const w = boardIpc();
    const page = fakePage(7);
    await w.invoke(ACTIVITY_IPC.stop, page);
    assert.deepEqual(w.calls, []);
    await w.invoke(ACTIVITY_IPC.live, page);
    await w.invoke(ACTIVITY_IPC.stop, page);
    await w.invoke(ACTIVITY_IPC.stop, page);
    assert.deepEqual(
      w.calls.map(({ params }) => params),
      [{ on: true }, { on: false }],
    );
    assert.equal(w.board.watching(7), false);
  });

  test('a page that goes stops its board, and what it held is let go of', async () => {
    const w = boardIpc();
    const page = fakePage(7);
    await w.invoke(ACTIVITY_IPC.live, page);
    await w.invoke(ACTIVITY_IPC.live, page);
    page.fire('destroyed');
    await settle();
    assert.deepEqual(
      w.calls.map(({ params, owner }) => [params, owner]),
      [
        [{ on: true }, localOwner(7)],
        [{ on: true }, localOwner(7)],
        [{ on: false }, localOwner(7)],
      ],
    );
    assert.deepEqual(w.letGo, [7]);
    assert.equal(w.board.watching(7), false);
  });

  test('a page that loads something else stops its board too', async () => {
    const w = boardIpc();
    const page = fakePage(3);
    await w.invoke(ACTIVITY_IPC.live, page);
    page.fire('did-navigate');
    await settle();
    assert.deepEqual(w.calls.at(-1)?.params, { on: false });
    assert.equal(w.board.watching(3), false);
  });

  test('a stop the core refuses is said, and still counts as stopped', async () => {
    const w = boardIpc((_name, params) => {
      if ((params as { on: boolean }).on === false) throw new Error('Gone');
      return null;
    });
    const page = fakePage(5);
    await w.invoke(ACTIVITY_IPC.live, page);
    const answer = await w.invoke(ACTIVITY_IPC.stop, page);
    assert.deepEqual(answer, { ok: true, value: undefined });
    assert.equal(w.board.watching(5), false);
  });

  test('a page of the history after a time; any other time is refused unasked', async () => {
    const w = boardIpc(() => ({ samples: [reading()], next: null }));
    const page = fakePage(2);
    const answer = await w.invoke(ACTIVITY_IPC.history, page, AT - 1);
    assert.deepEqual(answer, {
      ok: true,
      value: { samples: [reading()], next: null },
    });
    assert.deepEqual(w.calls, [
      {
        name: 'launcher.activity.history',
        owner: localOwner(2),
        params: { after: AT - 1 },
      },
    ]);
    for (const bad of ['yesterday', -5, { after: 1 }]) {
      const refused = (await w.invoke(ACTIVITY_IPC.history, page, bad)) as {
        ok: boolean;
      };
      assert.equal(refused.ok, false, String(bad));
    }
    assert.equal(w.calls.length, 1);
  });

  test('opening the window is main’s own work', async () => {
    const w = boardIpc();
    await w.invoke(ACTIVITY_IPC.open, fakePage(1));
    assert.deepEqual(w.opened, [1]);
    assert.deepEqual(w.calls, []);
  });

  test('another page, or a page gone elsewhere, reaches none of it', async () => {
    const w = boardIpc();
    const forbidden = { ok: false, error: { message: 'Forbidden' } };
    for (const channel of Object.values(ACTIVITY_IPC)) {
      for (const url of ['app://bundle/launcher/', 'https://example.com/']) {
        assert.deepEqual(
          await w.invokeFrom(channel, url, AT),
          forbidden,
          channel,
        );
      }
    }
    assert.deepEqual(w.calls, []);
    assert.deepEqual(w.opened, []);
  });
});
