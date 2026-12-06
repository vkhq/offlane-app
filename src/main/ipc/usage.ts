// SPDX-License-Identifier: GPL-3.0-or-later
// Sharing anonymous usage data, between the main window's page and the
// core, which keeps the person's answer and does the sending. The page asks
// how sharing stands, changes it, and reports what only the window sees;
// main itself reports that the app started, that the window came forward,
// and whether the window has the person's attention.
//
// Nothing the page reports is passed on as it came. A report is measured,
// then put through the core's own check of what may be sent, and what goes
// on is what that check built: names and values from its fixed lists, so
// nothing typed, no file's name, path or link and no error's words can go
// with it. The core checks it again.
//
// No Electron value is imported: `ipcMain` and the way to the core are
// passed in, so tests drive this with fakes.
import type { IpcMain } from 'electron';

import type { UsageSent, UsageState } from 'offlane-core/shared/usage/api';
import {
  FACES,
  type Face,
  type UsageParams,
} from 'offlane-core/shared/usage/catalogue';
import { check, type UsageEvent } from 'offlane-core/shared/usage/check';
import { USAGE_IPC } from '../../shared/usage';
import {
  callForPage,
  type ChannelTable,
  type MethodTable,
  screenHandlers,
} from './adapter';

/** The longest name of an event or of a value looked at; Google Analytics
 *  takes none longer. */
export const MAX_NAME = 40;
/** The most values one report may carry. */
export const MAX_PARAMS = 25;
/** The longest value looked at. */
export const MAX_VALUE = 100;
/** The most sent events handed to the page, as many as the core keeps. */
export const MAX_RECENT = 100;

/**
 * What the page may report: what happens inside the window, which only it
 * sees. That the app started or its window came forward is main's to say,
 * and everything else is the core's own.
 */
export const PAGE_REPORTS: ReadonlySet<string> = new Set([
  'page_view',
  'tool_opened',
  'setting_changed',
]);

/** An object written as `{…}`, and nothing with behaviour of its own. */
const isPlain = (raw: unknown): raw is Record<string, unknown> => {
  if (typeof raw !== 'object' || raw === null) return false;
  const proto: unknown = Object.getPrototypeOf(raw);
  return proto === Object.prototype || proto === null;
};

/**
 * A report from the page, as it may be passed on, or null. It is measured
 * first, so nothing long is ever looked through: a name, a count of values
 * or a value over its limit drops the report whole. Then it must be one of
 * the page's own events, and pass the core's check, whose answer (built
 * from the core's lists, not from what the page sent) is what goes on.
 */
export function pageReport(name: unknown, params?: unknown): UsageEvent | null {
  if (typeof name !== 'string' || name.length > MAX_NAME) return null;
  if (!PAGE_REPORTS.has(name)) return null;
  if (params !== undefined) {
    if (!isPlain(params)) return null;
    const entries = Object.entries(params);
    if (entries.length > MAX_PARAMS) return null;
    for (const [key, value] of entries) {
      if (key.length > MAX_NAME) return null;
      if (typeof value === 'string') {
        if (value.length > MAX_VALUE) return null;
      } else if (
        typeof value !== 'boolean' &&
        !(typeof value === 'number' && Number.isFinite(value))
      ) {
        return null;
      }
    }
  }
  return check({ name, params: params ?? {} });
}

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

/**
 * The core's `usage.state`, as the page is told it: its five answers and
 * nothing else. An answer that isn't the shape it should be reads as
 * sharing being off and not to be had, never as on.
 */
export function stateOf(raw: unknown): UsageState {
  const state = isPlain(raw) ? raw : {};
  return {
    available: state.available === true,
    on: state.on === true,
    asked: state.asked === true,
    queued: count(state.queued),
    lastSent:
      typeof state.lastSent === 'number' && Number.isFinite(state.lastSent)
        ? state.lastSent
        : null,
  };
}

/**
 * The core's `usage.recent`, as the page shows it: each event put through
 * the check once more, so the page is shown only what could have been sent,
 * with where it came from and when.
 */
export function recentOf(raw: unknown): UsageSent[] {
  if (!Array.isArray(raw)) return [];
  const sent: UsageSent[] = [];
  for (const entry of raw.slice(-MAX_RECENT)) {
    if (!isPlain(entry)) continue;
    const { face, at, name, params } = entry;
    const event = check({ name, params });
    if (!event) continue;
    if (typeof face !== 'string' || !FACES.includes(face as Face)) continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    sent.push({ ...event, face: face as Face, at });
  }
  return sent;
}

export type UsageIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  /** The core's methods, called as the app for the page that asked. */
  registry: MethodTable;
  channels?: ChannelTable;
};

/** Answers `window.usage`, for the main window's page only. */
export function registerUsageIpc(deps: UsageIpcDeps): void {
  const { registry } = deps;
  const { handleFrom } = screenHandlers(deps);

  handleFrom(USAGE_IPC.state, async (page) =>
    stateOf(await callForPage(registry, page, 'usage.state')),
  );
  handleFrom(USAGE_IPC.set, async (page, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Sharing is on or off.');
    return stateOf(await callForPage(registry, page, 'usage.set', { on }));
  });
  handleFrom(USAGE_IPC.asked, async (page) =>
    stateOf(await callForPage(registry, page, 'usage.asked')),
  );
  // A report answers the same whatever became of it, as the core's does: a
  // page can't learn from the answer what is on the list.
  handleFrom(USAGE_IPC.track, async (page, name: unknown, params: unknown) => {
    const event = pageReport(name, params);
    if (!event) return;
    try {
      await callForPage(registry, page, 'usage.track', event);
    } catch {
      // The core is away: the report is lost, and the page carries on.
    }
  });
  handleFrom(USAGE_IPC.recent, async (page) =>
    recentOf(await callForPage(registry, page, 'usage.recent')),
  );
}

/** How the app came to start, as it is reported. */
export type AppStart = UsageParams<'desktop_loaded'>['start'];

/**
 * How the app came to start: opened with a link, opened with files, started
 * in the background (at login, to make the launcher ready), or opened by
 * the person. Only which of these, never the link or the files.
 */
export function startOf(how: {
  background: boolean;
  link: boolean;
  files: boolean;
}): AppStart {
  if (how.link) return 'link';
  if (how.files) return 'files';
  if (how.background) return 'login';
  return 'user';
}

export type UsageTellerDeps = {
  /** Calls a method of the core on the app's own connection. */
  call: (method: string, params?: unknown) => Promise<unknown>;
  log?: (line: string) => void;
};

/** What main itself tells the core. */
export type UsageTeller = {
  /** The app has started. */
  loaded(params: UsageParams<'desktop_loaded'>): void;
  /** The main window opened or came forward. */
  windowShown(via: UsageParams<'window_shown'>['via']): void;
  /** The main window gained or lost focus. Told only when it changes. */
  focus(focused: boolean): void;
  /** The app's connection to the core was made again: the core no longer
   *  knows the window is focused, so it is told afresh if it is. */
  connected(): void;
};

/**
 * Tells the core what main sees. Nothing here waits for the core or fails
 * because of it: a report that can't be made is lost. Each event goes
 * through the same check as the page's, so main can't send what isn't on
 * the list either.
 */
export function usageTeller(deps: UsageTellerDeps): UsageTeller {
  const { log = () => {} } = deps;
  let focused = false;

  const tell = (method: string, params: unknown): void => {
    Promise.resolve()
      .then(() => deps.call(method, params))
      .catch(() => {
        // Only that it failed: the core's words are never needed here.
        log(`The core couldn't be told (${method}).`);
      });
  };
  const report = (name: string, params: unknown): void => {
    const event = check({ name, params });
    if (event) tell('usage.track', event);
  };

  return {
    loaded: (params) => report('desktop_loaded', params),
    windowShown: (via) => report('window_shown', { via }),
    focus(now) {
      if (now === focused) return;
      focused = now;
      tell('usage.focus', { focused });
    },
    connected() {
      if (focused) tell('usage.focus', { focused: true });
    },
  };
}
