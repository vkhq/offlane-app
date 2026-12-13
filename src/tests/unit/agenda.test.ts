// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Agenda: what the page may ask of main, the words
// for each answer Calendar can give, the calendars chosen, the menu bar
// line and how often it is asked for, and changes that aren't ones, which
// are refused before the core is asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ALERT_DEFAULTS,
  ALERT_MINUTES,
} from 'offlane-core/shared/agenda/screens';
import type { AgendaAccess } from 'offlane-core/shared/agenda/types';
import { registerAgendaIpc } from '../../main/agenda';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import {
  AGENDA_LINE_MS,
  AgendaLine,
} from '../../main/launcher/screen/agendaLine';
import { trayText } from '../../main/launcher/screen/trayMenu';
import {
  AGENDA_IPC,
  alertChangeParam,
  PRIVACY_PANES,
  calendarAccessRow,
  calendarChoiceParam,
  isChosen,
  menuLineOf,
  MINUTE_CHOICES,
  toggleCalendar,
} from '../../shared/agenda';

const ACCESS: readonly AgendaAccess[] = [
  'allowed',
  'add-only',
  'denied',
  'not-asked',
  'restricted',
  'unavailable',
];

describe('the choices', () => {
  test('the notification and the menu bar line are off until turned on', () => {
    assert.equal(ALERT_DEFAULTS.on, false);
    assert.equal(ALERT_DEFAULTS.menuBar, false);
  });

  test('every minute offered is one the core takes, in order', () => {
    assert.deepEqual(
      MINUTE_CHOICES.map(({ value }) => Number(value)),
      [...ALERT_MINUTES].sort((a, b) => a - b),
    );
    assert.equal(MINUTE_CHOICES[0].label, '1 Minute Before');
    for (const { value } of MINUTE_CHOICES) {
      assert.doesNotThrow(() => alertChangeParam({ minutes: Number(value) }));
    }
  });

  test('a change that isn’t one is refused', () => {
    assert.deepEqual(alertChangeParam({ menuBar: true }), { menuBar: true });
    for (const raw of [
      undefined,
      null,
      {},
      [],
      { on: 'yes' },
      { minutes: 3 },
      { minutes: '5' },
      { v: 1 },
      { on: true, extra: 1 },
    ]) {
      assert.throws(() => alertChangeParam(raw), /Invalid request/);
    }
  });

  test('calendars are chosen by id, or all of them; nothing else', () => {
    assert.deepEqual(calendarChoiceParam(null), { calendars: null });
    assert.deepEqual(calendarChoiceParam([]), { calendars: [] });
    assert.deepEqual(calendarChoiceParam(['a', 'a', 'b']), {
      calendars: ['a', 'b'],
    });
    for (const raw of [undefined, 'a', [1], [''], {}, [null]]) {
      assert.throws(() => calendarChoiceParam(raw), /Invalid request/);
    }
  });
});

describe('Calendar’s permission', () => {
  test('each answer has its own words, and at most one button', () => {
    for (const access of [...ACCESS, null]) {
      const row = calendarAccessRow(access);
      assert.ok(row.label.length > 0 && row.note.length > 0, String(access));
    }
  });

  test('Allow Calendar only where macOS can still ask', () => {
    assert.equal(calendarAccessRow(null).button, 'allow');
    assert.equal(calendarAccessRow('not-asked').button, 'allow');
    assert.equal(calendarAccessRow('add-only').button, 'allow');
    assert.equal(calendarAccessRow('denied').button, 'settings');
    for (const access of ['allowed', 'restricted', 'unavailable'] as const) {
      assert.equal(calendarAccessRow(access).button, null, access);
    }
  });

  test('System Settings opens at Calendars or Reminders', () => {
    assert.match(PRIVACY_PANES.calendars, /Privacy_Calendars$/);
    assert.match(PRIVACY_PANES.reminders, /Privacy_Reminders$/);
  });
});

describe('the calendars read', () => {
  const listed = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  test('every one is read while none were chosen', () => {
    assert.ok(isChosen(null, 'a'));
    assert.ok(isChosen(['a'], 'a'));
    assert.ok(!isChosen(['a'], 'b'));
    assert.ok(!isChosen([], 'a'));
  });

  test('turning one off keeps the others; every one on again is all', () => {
    assert.deepEqual(toggleCalendar(listed, null, 'b', false), ['a', 'c']);
    assert.deepEqual(toggleCalendar(listed, ['a'], 'a', false), []);
    assert.deepEqual(toggleCalendar(listed, ['a', 'c'], 'b', true), null);
    assert.deepEqual(toggleCalendar(listed, [], 'c', true), ['c']);
  });
});

describe('the menu bar line', () => {
  test('only a line of words, without what the title reads as colours', () => {
    assert.equal(
      menuLineOf({ menuBar: 'Standup · in 5 min' }),
      'Standup · in 5 min',
    );
    assert.equal(
      menuLineOf({ menuBar: '\u001b[31mRed\u001b[0m' }),
      '[31mRed[0m',
    );
    assert.equal(menuLineOf({ menuBar: 'x'.repeat(500) })?.length, 60);
    for (const answer of [
      null,
      'line',
      {},
      { menuBar: 5 },
      { menuBar: ' \n ' },
    ]) {
      assert.equal(menuLineOf(answer), null);
    }
  });

  test('comes after the session’s countdown and the next timer', () => {
    const none = { said: null, session: null, timerEnds: null };
    assert.equal(
      trayText({ ...none, agenda: 'Standup · in 5 min' }, 0),
      'Standup · in 5 min',
    );
    assert.equal(
      trayText({ ...none, timerEnds: 60_000, agenda: 'Standup · in 5 min' }, 0),
      '1:00  Standup · in 5 min',
    );
    assert.equal(
      trayText({ ...none, said: 'Copied', agenda: 'Standup' }, 0),
      'Copied',
    );
  });

  /** A line with a fake clock: each answer the core gives in turn. */
  function line(answers: unknown[]) {
    let ticks: (() => void) | null = null;
    let asked = 0;
    let changed = 0;
    const every: number[] = [];
    const agenda = new AgendaLine({
      read: () => {
        asked += 1;
        const answer = answers.shift();
        return answer instanceof Error
          ? Promise.reject(answer)
          : Promise.resolve(answer);
      },
      changed: () => {
        changed += 1;
      },
      every: (fn, ms) => {
        ticks = fn;
        every.push(ms);
        return {
          stop: () => {
            ticks = null;
          },
        };
      },
    });
    const settle = () => new Promise((done) => setImmediate(done));
    return {
      agenda,
      settle,
      tick: () => ticks?.(),
      ticking: () => ticks !== null,
      asked: () => asked,
      changed: () => changed,
      every,
    };
  }

  const on = (menuBar: string | null) => ({
    settings: { ...ALERT_DEFAULTS, menuBar: true },
    menuBar,
    access: 'allowed',
  });
  const off = { settings: ALERT_DEFAULTS, menuBar: null, access: null };

  test('asked once while off, and never again until turned on', async () => {
    const l = line([off]);
    l.agenda.start();
    await l.settle();
    assert.equal(l.asked(), 1);
    assert.equal(l.ticking(), false);
    assert.equal(l.agenda.now(), null);
    assert.equal(l.changed(), 0);
  });

  test('asked every half minute while on, and drawn as it changes', async () => {
    const l = line([
      on('A · in 6 min'),
      on('A · in 5 min'),
      on('A · in 5 min'),
    ]);
    l.agenda.start();
    await l.settle();
    assert.equal(l.agenda.now(), 'A · in 6 min');
    assert.deepEqual(l.every, [AGENDA_LINE_MS]);
    l.tick();
    await l.settle();
    assert.equal(l.agenda.now(), 'A · in 5 min');
    l.tick();
    await l.settle();
    assert.equal(l.asked(), 3);
    // Drawn only when it changed.
    assert.equal(l.changed(), 2);
  });

  test('turned off in Settings: gone at once, and no longer asked for', async () => {
    const l = line([on('A · in 6 min')]);
    l.agenda.start();
    await l.settle();
    l.agenda.heard(off);
    assert.equal(l.agenda.now(), null);
    assert.equal(l.ticking(), false);
  });

  test('turned on in Settings: shown at once, and asked for from then', async () => {
    const l = line([off]);
    l.agenda.start();
    await l.settle();
    l.agenda.heard(on('B · now'));
    assert.equal(l.agenda.now(), 'B · now');
    assert.equal(l.ticking(), true);
  });

  test('a core that can’t answer leaves the line as it was', async () => {
    const l = line([on('A · in 6 min'), new Error('gone')]);
    l.agenda.start();
    await l.settle();
    l.tick();
    await l.settle();
    assert.equal(l.agenda.now(), 'A · in 6 min');
  });

  test('stopped: forgotten, and what comes after is not heard', async () => {
    const l = line([on('A · in 6 min')]);
    l.agenda.start();
    await l.settle();
    l.agenda.stop();
    l.agenda.heard(on('B'));
    assert.equal(l.agenda.now(), null);
    assert.equal(l.ticking(), false);
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  function wired() {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const opened: string[] = [];
    const heard: unknown[] = [];
    const registry = {
      has: (name: string) => name.startsWith('agenda.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        return {
          result: { settings: ALERT_DEFAULTS, menuBar: null, access: null },
        };
      },
    };
    const ipcMain = {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    } as never;
    registerAgendaIpc({
      ipcMain,
      ipcHandle: ipcAdapter({
        ipcMain,
        registry: registry as never,
        appOrigin,
      }),
      appOrigin,
      openExternal: async (url) => {
        opened.push(url);
      },
      changed: (answer) => heard.push(answer),
    });
    const invoke = (channel: string, url: string, ...args: unknown[]) =>
      handlers.get(channel)!(
        { senderFrame: { url }, sender: { id: 7 } },
        ...args,
      );
    return { handlers, asked, opened, heard, invoke };
  }

  const page = `${appOrigin}/settings`;

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(AGENDA_IPC).sort(),
    );
    for (const channel of Object.values(AGENDA_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
    }
  });

  test('opening the page never asks macOS: only Allow Calendar does', async () => {
    const { invoke, asked } = wired();
    await invoke(AGENDA_IPC.alerts, page);
    await invoke(AGENDA_IPC.calendars, page);
    assert.deepEqual(
      asked.map(({ method }) => method),
      ['agenda.alerts', 'agenda.calendars'],
    );
    await invoke(AGENDA_IPC.allow, page);
    assert.equal(asked.at(-1)?.method, 'agenda.allow');
  });

  test('a change reaches the core checked, and the menu bar hears its answer', async () => {
    const { invoke, asked, heard } = wired();
    await invoke(AGENDA_IPC.setAlerts, page, { menuBar: true });
    await invoke(AGENDA_IPC.setAlerts, page, { minutes: 4 });
    await invoke(AGENDA_IPC.setAlerts, 'app://bundle/launcher_window/', {
      on: true,
    });
    await invoke(AGENDA_IPC.choose, page, ['a']);
    await invoke(AGENDA_IPC.choose, page, 'a');
    assert.deepEqual(asked, [
      { method: 'agenda.setAlerts', params: { menuBar: true } },
      { method: 'agenda.choose', params: { calendars: ['a'] } },
    ]);
    assert.equal(heard.length, 1);
  });

  test('System Settings opens only at a pane named from the list', async () => {
    const { invoke, opened } = wired();
    await invoke(AGENDA_IPC.openSettings, page, 'calendars');
    await invoke(AGENDA_IPC.openSettings, page, 'reminders');
    await invoke(AGENDA_IPC.openSettings, page, 'https://example.com');
    await invoke(AGENDA_IPC.openSettings, page, PRIVACY_PANES.calendars);
    await invoke(AGENDA_IPC.openSettings, 'https://example.com/', 'calendars');
    assert.deepEqual(opened, [
      PRIVACY_PANES.calendars,
      PRIVACY_PANES.reminders,
    ]);
  });
});
