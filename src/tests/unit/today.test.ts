// SPDX-License-Identifier: GPL-3.0-or-later
// The Today page: its rows, from the core's own, with either permission
// missing and with nothing planned; what each row's buttons are; what the
// page may ask of main, checked before the core is asked; and Join and
// Record This Meeting, which carry out only what they should.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { AgendaEvent } from 'offlane-core/shared/agenda/types';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { registerTodayIpc } from '../../main/today';
import {
  eventIdParam,
  focusParams,
  idParam,
  joinLinks,
  opensRecorder,
  rowButtons,
  rowOf,
  tickParams,
  TODAY_IPC,
  type TodayDay,
  todayPageSections,
} from '../../shared/today';

const HOUR = 3_600_000;
/** Ten in the morning, 14 December 2026, in London. */
const NOW = Date.UTC(2026, 11, 14, 10);
const ZONE = 'Europe/London';
const CALL = 'https://meet.google.com/abc-defg-hij';

const event = (over: Partial<AgendaEvent> = {}): AgendaEvent => ({
  id: `ev1@${String(NOW + HOUR)}`,
  calendar: 'cal',
  title: 'Standup',
  start: NOW + HOUR,
  end: NOW + 2 * HOUR,
  allDay: false,
  days: null,
  timeZone: null,
  location: null,
  call: { url: CALL, service: 'Google Meet' },
  declined: false,
  ...over,
});

const day = (over: Partial<TodayDay> = {}): TodayDay => ({
  day: '2026-12-14',
  calendar: 'allowed',
  reminders: 'allowed',
  events: [event()],
  next: event(),
  due: [
    {
      id: 'rem-1',
      title: 'Send the draft',
      due: { kind: 'timed', at: NOW - HOUR },
      late: true,
    },
  ],
  gaps: [{ start: NOW, end: NOW + HOUR }],
  focus: { running: null, spent: [] },
  evening: null,
  truncated: false,
  ...over,
});

const sections = (given: TodayDay, ticked?: Set<string>) =>
  todayPageSections(given, NOW, ZONE, 'en-GB', ticked);

const titles = (given: TodayDay) =>
  sections(given).map((section) => section.title ?? '');

const itemsOf = (given: TodayDay, title: string) =>
  sections(given).find((section) => section.title === title)?.items ?? [];

describe('the rows', () => {
  test('events, reminders and free time, each with its own buttons', () => {
    const shown = day();
    assert.deepEqual(titles(shown), ['Events', 'Reminders', 'Free Time']);
    const [standup] = itemsOf(shown, 'Events');
    assert.deepEqual(
      rowButtons(standup, shown).map(({ title }) => title),
      ['Join', 'Record This Meeting'],
    );
    assert.deepEqual(rowOf(standup.id), { kind: 'event', id: event().id });
    const [draft] = itemsOf(shown, 'Reminders');
    assert.equal(draft.label, 'Late');
    assert.deepEqual(
      rowButtons(draft, shown).map(({ title }) => title),
      ['Tick Off', 'Move to Tomorrow', 'Focus on This'],
    );
    assert.deepEqual(rowOf(draft.id), { kind: 'reminder', id: 'rem-1' });
    const [free] = itemsOf(shown, 'Free Time');
    assert.match(free.title, /^Free Now until/);
    assert.deepEqual(rowOf(free.id), { kind: 'gap', start: NOW });
    assert.deepEqual(
      rowButtons(free, shown).map(({ title }) => title),
      ['Focus on This'],
    );
  });

  test('an event with no call is recorded, never joined', () => {
    const shown = day({ events: [event({ call: null })] });
    const [row] = itemsOf(shown, 'Events');
    assert.deepEqual(
      rowButtons(row, shown).map(({ action }) => action),
      ['record-meeting'],
    );
  });

  test('Calendar not allowed: its row asks, and the reminders still show', () => {
    const shown = day({ calendar: 'not-asked', events: [], gaps: [] });
    assert.deepEqual(titles(shown), ['Events', 'Reminders']);
    const [allow] = itemsOf(shown, 'Events');
    assert.equal(allow.title, 'Allow Calendar');
    assert.deepEqual(rowButtons(allow, shown), [
      { action: 'allow-calendar', title: 'Allow Calendar' },
    ]);
    assert.equal(itemsOf(shown, 'Reminders')[0].title, 'Send the draft');
  });

  test('Reminders refused: System Settings, and the events still show', () => {
    const shown = day({ reminders: 'denied', due: [] });
    const [refused] = itemsOf(shown, 'Reminders');
    assert.equal(refused.title, 'Reminders Not Allowed');
    assert.deepEqual(rowButtons(refused, shown), [
      { action: 'allow-reminders', title: 'Open System Settings' },
    ]);
    assert.equal(itemsOf(shown, 'Events')[0].title, 'Standup');
  });

  test('Calendar refused, or never usable here: no button that can’t help', () => {
    const denied = day({ calendar: 'denied', events: [] });
    assert.deepEqual(rowButtons(itemsOf(denied, 'Events')[0], denied), [
      { action: 'allow-calendar', title: 'Open System Settings' },
    ]);
    for (const calendar of ['restricted', 'unavailable'] as const) {
      const shown = day({ calendar, events: [] });
      assert.deepEqual(rowButtons(itemsOf(shown, 'Events')[0], shown), []);
    }
  });

  test('a day with nothing says so', () => {
    const shown = day({ events: [], due: [], gaps: [] });
    const all = sections(shown);
    assert.equal(all.length, 1);
    assert.equal(all[0].items[0].title, 'Nothing Planned Today');
    assert.deepEqual(rowButtons(all[0].items[0], shown), []);
  });

  test('a reminder ticked off here is left out until Undo', () => {
    const shown = day();
    assert.equal(
      sections(shown, new Set(['rem-1'])).some(
        (section) => section.title === 'Reminders',
      ),
      false,
    );
  });

  test('the evening’s lines and the focus under way come first', () => {
    const shown = day({
      evening: ['Ticked off 1 reminder: Send the draft'],
      focus: {
        running: { goal: 'Write', endsAt: NOW + HOUR / 2 },
        spent: [],
      },
    });
    assert.deepEqual(titles(shown).slice(0, 2), ['What Got Done', 'Focus']);
    assert.equal(
      itemsOf(shown, 'What Got Done')[0].title,
      'Ticked off 1 reminder: Send the draft',
    );
  });

  test('ids that aren’t a part of the day name nothing', () => {
    for (const id of ['agenda:allow', 'agenda:w1', 'gap:soon', 'gap:-1', '']) {
      assert.deepEqual(rowOf(id), { kind: 'other' });
    }
  });
});

describe('what the page sends', () => {
  test('ids, ticks and focus are checked', () => {
    assert.deepEqual(idParam('rem-1'), { id: 'rem-1' });
    assert.deepEqual(tickParams('rem-1', false), { id: 'rem-1', done: false });
    assert.deepEqual(focusParams({ reminder: 'rem-1' }), { reminder: 'rem-1' });
    assert.deepEqual(focusParams({ gapStart: NOW }), { gapStart: NOW });
    assert.deepEqual(eventIdParam(event().id), { id: event().id });
    for (const bad of [
      () => idParam(''),
      () => idParam(5),
      () => idParam('a\nb'),
      () => idParam('x'.repeat(5000)),
      () => tickParams('rem-1', 'yes'),
      () => focusParams({}),
      () => focusParams({ reminder: 'a', gapStart: NOW }),
      () => focusParams({ gapStart: -1 }),
      () => focusParams({ gapStart: 1.5 }),
      () => focusParams(['rem-1']),
      () => eventIdParam('ev1'),
    ]) {
      assert.throws(bad, /Invalid request/);
    }
  });
});

describe('what Join and Record This Meeting carry out', () => {
  test('Join opens only call links still on the table', () => {
    assert.deepEqual(joinLinks({ effects: [{ kind: 'open', url: CALL }] }), [
      CALL,
    ]);
    for (const url of [
      'http://meet.google.com/abc-defg-hij',
      'https://example.com/meeting',
      'file:///etc/passwd',
      'https://user:pw@meet.google.com/abc',
      5,
    ]) {
      assert.deepEqual(joinLinks({ effects: [{ kind: 'open', url }] }), []);
    }
    assert.deepEqual(
      joinLinks({ effects: [{ kind: 'open', path: '/Applications' }] }),
      [],
    );
    assert.deepEqual(joinLinks(null), []);
    assert.deepEqual(joinLinks({ effects: 'open' }), []);
  });

  test('Record This Meeting opens the recorder only', () => {
    assert.ok(
      opensRecorder({ effects: [{ kind: 'openWindow', window: 'meeting' }] }),
    );
    assert.ok(
      !opensRecorder({ effects: [{ kind: 'openWindow', window: 'tidy' }] }),
    );
    assert.ok(!opensRecorder({ effects: [] }));
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  const page = `${appOrigin}/today`;
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  function wired(answers: Record<string, unknown> = {}) {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const opened: string[] = [];
    let recorders = 0;
    const registry = {
      has: (name: string) => /^(today|agenda)\./.test(name),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        const answer = answers[method];
        if (answer instanceof Error) {
          return { error: { code: -32000, message: answer.message } };
        }
        return { result: answer ?? {} };
      },
    };
    const ipcMain = {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    } as never;
    registerTodayIpc({
      ipcMain,
      ipcHandle: ipcAdapter({
        ipcMain,
        registry: registry as never,
        appOrigin,
      }),
      registry: registry as never,
      appOrigin,
      openUrl: async (url) => {
        opened.push(url);
      },
      openRecorder: () => {
        recorders += 1;
      },
    });
    const invoke = (channel: string, url: string, ...args: unknown[]) =>
      handlers.get(channel)!(
        { senderFrame: { url }, sender: { id: 7 } },
        ...args,
      );
    return { handlers, asked, opened, recorders: () => recorders, invoke };
  }

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(TODAY_IPC).sort(),
    );
    for (const channel of Object.values(TODAY_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
    }
  });

  test('reading the day never asks macOS: only Allow Reminders does', async () => {
    const { invoke, asked } = wired();
    await invoke(TODAY_IPC.day, page);
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['today.day'],
    );
    await invoke(TODAY_IPC.allowReminders, page);
    assert.equal(asked.at(-1)?.method, 'today.allowReminders');
  });

  test('what the page sends reaches the core checked; the rest doesn’t', async () => {
    const { invoke, asked } = wired();
    await invoke(TODAY_IPC.tick, page, 'rem-1', true);
    await invoke(TODAY_IPC.tick, page, 'rem-1', 'yes');
    await invoke(TODAY_IPC.move, page, 'rem-1');
    await invoke(TODAY_IPC.move, page, { id: 'rem-1' });
    await invoke(TODAY_IPC.focus, page, { gapStart: NOW });
    await invoke(TODAY_IPC.focus, page, { gapStart: 'now' });
    await invoke(TODAY_IPC.tick, 'https://example.com/', 'rem-1', true);
    assert.deepEqual(asked, [
      { method: 'today.tick', params: { id: 'rem-1', done: true } },
      { method: 'today.moveToTomorrow', params: { id: 'rem-1' } },
      { method: 'today.focus', params: { gapStart: NOW } },
    ]);
  });

  test('a refusal reaches the page in the core’s own words', async () => {
    const { invoke } = wired({
      'today.tick': new Error('That reminder isn’t there any more'),
      'agenda.join': new Error('That call can’t be joined'),
    });
    const ticked = (await invoke(TODAY_IPC.tick, page, 'rem-1', true)) as {
      ok: boolean;
      error: { message: string };
    };
    assert.equal(ticked.ok, false);
    assert.equal(ticked.error.message, 'That reminder isn’t there any more');
    const joined = (await invoke(TODAY_IPC.join, page, event().id)) as {
      error: { message: string };
    };
    assert.equal(joined.error.message, 'That call can’t be joined');
  });

  test('Join opens the call the core checked, and nothing else', async () => {
    const good = wired({
      'agenda.join': {
        effects: [
          { kind: 'open', url: CALL },
          { kind: 'open', url: 'https://example.com/' },
          { kind: 'openWindow', window: 'tidy' },
        ],
      },
    });
    await good.invoke(TODAY_IPC.join, page, event().id);
    assert.deepEqual(good.opened, [CALL]);
    assert.equal(good.recorders(), 0);
    const bad = wired({
      'agenda.join': {
        effects: [{ kind: 'open', url: 'https://example.com/' }],
      },
    });
    const answer = (await bad.invoke(TODAY_IPC.join, page, event().id)) as {
      ok: boolean;
    };
    assert.equal(answer.ok, false);
    assert.deepEqual(bad.opened, []);
    const unasked = wired();
    await unasked.invoke(TODAY_IPC.join, page, 'not an event');
    assert.deepEqual(unasked.asked, []);
  });

  test('Record This Meeting opens the recorder, which waits', async () => {
    const { invoke, recorders, opened } = wired({
      'agenda.record': { effects: [{ kind: 'openWindow', window: 'meeting' }] },
    });
    await invoke(TODAY_IPC.record, page);
    assert.equal(recorders(), 1);
    assert.deepEqual(opened, []);
  });
});
