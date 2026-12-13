// SPDX-License-Identifier: GPL-3.0-or-later
// The Today page of the main window: the day's events with Join and Record
// This Meeting, the reminders due or late with Tick Off and Move to
// Tomorrow, the free time left with Focus on This, the focus under way and,
// in the evening, what got done. Its rows and their words are the core's,
// the same as the launcher's Today view (offlane-core/shared/agenda/
// todayRows.ts); the core reads Calendar and Reminders, and does each
// thing. Here are only the page's messages, the checks of what it sends,
// the rows' ids, and which buttons a row has.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import type { AgendaEvent } from 'offlane-core/shared/agenda/types';
import { checkCallLink } from 'offlane-core/shared/agenda/callLinks';
import { checkCalendarId } from 'offlane-core/shared/agenda/checks';
import type { RemindersAccess } from 'offlane-core/shared/agenda/reminders';
import type {
  FocusSpent,
  FreeGap,
  TodayReminder,
} from 'offlane-core/shared/agenda/today';
import {
  type TodayShown,
  todaySections,
} from 'offlane-core/shared/agenda/todayRows';
import type { AgendaAccess } from 'offlane-core/shared/agenda/types';
import type {
  ActionId,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';
import type { ViewSection } from 'offlane-core/shared/launcher/views';

/** The main window's messages for the Today page. */
export const TODAY_IPC = {
  /** The day: events, reminders due, free time, focus and the evening. */
  day: 'today:day',
  /** Ticks a reminder off, or back on for Undo. */
  tick: 'today:tick',
  /** Moves a reminder to tomorrow. */
  move: 'today:move',
  /** Starts a Work Session on a reminder, or in the free time now. */
  focus: 'today:focus',
  /** Asks macOS for Reminders: only from the Allow Reminders button. */
  allowReminders: 'today:allow-reminders',
  /** Opens an event's call, once the core has checked it again. */
  join: 'today:join',
  /** Opens the meeting recorder, which waits for the person. */
  record: 'today:record',
} as const;

/** The day, as the core answers `today.day`. */
export interface TodayDay {
  day: string;
  calendar: AgendaAccess;
  reminders: RemindersAccess;
  events: AgendaEvent[];
  next: AgendaEvent | null;
  due: TodayReminder[];
  gaps: FreeGap[];
  focus: {
    running: { goal: string; endsAt: number } | null;
    spent: FocusSpent[];
  };
  evening: string[] | null;
  truncated: boolean;
}

/** What the main window's preload exposes as `window.today`. */
export interface TodayApi {
  day(): Promise<TodayDay>;
  tick(id: string, done: boolean): Promise<{ done: boolean }>;
  move(id: string): Promise<{ moved: boolean }>;
  focus(on: { reminder: string } | { gapStart: number }): Promise<{
    started: string;
  }>;
  allowReminders(): Promise<{ access: RemindersAccess }>;
  join(id: string): Promise<void>;
  record(): Promise<void>;
}

// ---- What the page sends, checked

const invalid = () => new Error('Invalid request');

/** A reminder's or an event's id, as EventKit gives it. */
export function idParam(raw: unknown): { id: string } {
  const id = checkCalendarId(raw);
  if (id === null) throw invalid();
  return { id };
}

export function tickParams(id: unknown, done: unknown) {
  if (typeof done !== 'boolean') throw invalid();
  return { ...idParam(id), done };
}

/** A moment, as ms since 1970, from 1970 to 2200. */
const isMoment = (value: unknown): value is number =>
  Number.isSafeInteger(value) &&
  (value as number) >= 0 &&
  (value as number) <= Date.UTC(2200, 0, 1);

export function focusParams(
  raw: unknown,
): { reminder: string } | { gapStart: number } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw invalid();
  }
  const given = raw as Record<string, unknown>;
  const keys = Object.keys(given);
  if (keys.length !== 1) throw invalid();
  if (keys[0] === 'reminder') return { reminder: idParam(given.reminder).id };
  if (keys[0] === 'gapStart' && isMoment(given.gapStart)) {
    return { gapStart: given.gapStart };
  }
  throw invalid();
}

/** An event's id for Join: EventKit's, ending in its start. */
export function eventIdParam(raw: unknown): { id: string } {
  const { id } = idParam(raw);
  if (!/@\d{1,16}$/.test(id)) throw invalid();
  return { id };
}

// ---- What the core answered, checked

/** The effects the core answered with, where it answered some. */
const effectsOf = (answer: unknown): unknown[] => {
  const effects = (answer as { effects?: unknown } | null)?.effects;
  return Array.isArray(effects) ? effects : [];
};

/** The call links Join is to open: only those that are still call links
 *  on the table of known services. Anything else is left out. */
export function joinLinks(answer: unknown): string[] {
  return effectsOf(answer).flatMap((effect) => {
    if ((effect as { kind?: unknown } | null)?.kind !== 'open') return [];
    const call = checkCallLink((effect as { url?: unknown }).url);
    return call ? [call.url] : [];
  });
}

/** Whether Record This Meeting's answer opens the meeting recorder. */
export const opensRecorder = (answer: unknown): boolean =>
  effectsOf(answer).some(
    (effect) =>
      (effect as { kind?: unknown } | null)?.kind === 'openWindow' &&
      (effect as { window?: unknown }).window === 'meeting',
  );

// ---- The rows

/** A row's id on the page: which part of the day it is, and its own id. */
export type TodayRow =
  | { kind: 'event'; id: string }
  | { kind: 'reminder'; id: string }
  | { kind: 'gap'; start: number }
  | { kind: 'other' };

const eventRow = (event: AgendaEvent) => `event:${event.id}`;
const reminderRow = (reminder: TodayReminder) => `reminder:${reminder.id}`;
const gapRow = (gap: FreeGap) => `gap:${String(gap.start)}`;

/** What a row's id names. */
export function rowOf(itemId: string): TodayRow {
  if (itemId.startsWith('event:'))
    return { kind: 'event', id: itemId.slice(6) };
  if (itemId.startsWith('reminder:')) {
    return { kind: 'reminder', id: itemId.slice(9) };
  }
  if (itemId.startsWith('gap:')) {
    const start = Number(itemId.slice(4));
    if (isMoment(start)) return { kind: 'gap', start };
  }
  return { kind: 'other' };
}

/**
 * The page's sections: the core's own rows for Today, with ids the page
 * can act on. Reminders ticked off here are left out until the day is read
 * again, so Undo can bring one back.
 */
export function todayPageSections(
  day: TodayDay,
  now: number,
  timeZone: string,
  locale: string | undefined,
  ticked: ReadonlySet<string> = new Set(),
): ViewSection[] {
  const shown: TodayShown = {
    calendar: day.calendar,
    reminders: day.reminders,
    events: day.events,
    due: day.due.filter((reminder) => !ticked.has(reminder.id)),
    gaps: day.gaps,
    focus: day.focus,
    evening: day.evening,
    ids: { event: eventRow, reminder: reminderRow, gap: gapRow },
    ctx: { now, timeZone, locale },
  };
  return todaySections(shown);
}

/** The buttons the page draws, for the actions the core gave a row. */
export const BUTTON_TITLES: Partial<Record<ActionId, string>> = {
  'join-call': 'Join',
  'record-meeting': 'Record This Meeting',
  'tick-off': 'Tick Off',
  'move-to-tomorrow': 'Move to Tomorrow',
  'focus-on-this': 'Focus on This',
  'allow-calendar': 'Allow Calendar',
  'allow-reminders': 'Allow Reminders',
};

/** A row's buttons, in the core's order, with their titles. Where macOS
 *  was told no, the allow button opens System Settings instead, as macOS
 *  won't ask again. */
export function rowButtons(
  item: LauncherItem,
  day: Pick<TodayDay, 'calendar' | 'reminders'>,
): { action: ActionId; title: string }[] {
  return item.actions.flatMap((action) => {
    const title = BUTTON_TITLES[action];
    if (!title) return [];
    const refused =
      (action === 'allow-calendar' && day.calendar === 'denied') ||
      (action === 'allow-reminders' && day.reminders === 'denied');
    return [{ action, title: refused ? 'Open System Settings' : title }];
  });
}
