// SPDX-License-Identifier: GPL-3.0-or-later
// A trace of the Offlane folder's screens: when they are drawn and taken
// away, which of their buttons ended them, and how Settings around them
// changed, one line each, so a screen that goes without being asked to can
// be followed to what took it away. It is off unless OFFLANE_TRACE=folder
// is set in the app's environment, and while off the page sends nothing and
// nothing is written. A line holds only names this app gives: never a path,
// a folder's name, a Mac's name or anything typed.
// No Electron, Node or React imports, so main, the page and the unit tests
// all load it.

import { TRACE_ENV } from './launcher/trace';

/** The value of OFFLANE_TRACE that turns this trace on. */
export const TRACE_FOLDER = 'folder';

/** What every line starts with, so the lines can be picked from the log. */
export const FOLDER_TRACE_PREFIX = 'folder-trace ';

/** The page's report of one moment, one way to main. */
export const FOLDER_TRACE_IPC = {
  report: 'offlane-folder:trace',
} as const;

/** Whether the trace is on in an environment such as `process.env`. */
export const folderTraceOn = (
  env: Readonly<Record<string, string | undefined>>,
): boolean => env[TRACE_ENV]?.trim() === TRACE_FOLDER;

/** Every moment the page reports, and nothing else. */
export const FOLDER_TRACE_EVENTS = [
  // The folder's screens were drawn, or taken away; and each screen shown.
  'steps.mount',
  'steps.unmount',
  'steps.screen',
  // They ended: done, with the folder's state, or left for later.
  'steps.done',
  'steps.later',
  // The screen for an Offlane folder already: Back, and Open Folder.
  'open.back',
  'open.submit',
  // A click on Cancel, Back or Open Folder that began somewhere else, as
  // macOS's folder dialog closed, so was not taken as a press.
  'press.ignored',
  // Settings opened, closed, or showed another group.
  'settings.open',
  'settings.close',
  'settings.group',
] as const;

export type FolderTraceEvent = (typeof FOLDER_TRACE_EVENTS)[number];

/** One moment, as the page reports it. `detail` is a word the app itself
 *  gives: a screen's name, a folder state, a Settings group's id. */
export interface FolderTraceEntry {
  event: FolderTraceEvent;
  detail?: string;
}

/** A detail is a short word of the app's own, so nothing the person typed
 *  or named can be written through it. */
const DETAIL = /^[a-z][a-z0-9-]{0,39}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A report from the page, which is untrusted: one of the known moments,
 *  and a detail only of the app's own shape. Anything else gives null. */
export function checkFolderTrace(value: unknown): FolderTraceEntry | null {
  if (!isRecord(value)) return null;
  const { event, detail } = value;
  if (!(FOLDER_TRACE_EVENTS as readonly unknown[]).includes(event)) {
    return null;
  }
  if (
    detail !== undefined &&
    (typeof detail !== 'string' || !DETAIL.test(detail))
  ) {
    return null;
  }
  return {
    event: event as FolderTraceEvent,
    ...(detail !== undefined && { detail }),
  };
}

/** The line written for one moment, at `at` in epoch ms; null for a report
 *  that isn't one. */
export function folderTraceLine(value: unknown, at: number): string | null {
  const entry = checkFolderTrace(value);
  if (!entry) return null;
  return FOLDER_TRACE_PREFIX + JSON.stringify({ ...entry, at: Math.round(at) });
}
