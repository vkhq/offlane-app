// SPDX-License-Identifier: GPL-3.0-or-later
// One line in the app's log as each of the app's main windows gets its
// page's process, and as it closes: the window's kind and the process's id.
// It lets a memory measurement tell the app's page processes apart, which
// otherwise all look alike. The line holds no path, title or anything the
// page shows, so it is always written.
//
// Only types come from Electron, so the bench that reads these lines, and
// the unit tests, load this file too.
import type { BrowserWindow } from 'electron';

/** The windows that log their page's process. */
export const WINDOW_KINDS = ['main', 'launcher', 'pill', 'pad'] as const;
export type WindowKind = (typeof WINDOW_KINDS)[number];

/** What every line starts with, so the lines can be picked from the log. */
export const WINDOW_LOG_PREFIX = 'offlane-window ';

/** One line's facts: the window's page (Electron's id for it) and the
 *  process that draws it. */
export interface WindowEvent {
  event: 'opened' | 'closed';
  kind: WindowKind;
  /** The page's id, the same for the window's whole life. */
  id: number;
  /** The id of the process drawing the page. */
  pid: number;
}

/** The line written for one event. */
export const windowLine = (event: WindowEvent): string =>
  WINDOW_LOG_PREFIX +
  JSON.stringify({
    event: event.event,
    kind: event.kind,
    id: event.id,
    pid: event.pid,
  });

const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** The event a line of the log holds, or null for any other line, or one
 *  that is not quite this shape. */
export function parseWindowLine(line: string): WindowEvent | null {
  const start = line.indexOf(WINDOW_LOG_PREFIX);
  if (start === -1) return null;
  let value: unknown;
  try {
    value = JSON.parse(line.slice(start + WINDOW_LOG_PREFIX.length));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { event, kind, id, pid } = value as Record<string, unknown>;
  if (event !== 'opened' && event !== 'closed') return null;
  if (!(WINDOW_KINDS as readonly unknown[]).includes(kind)) return null;
  if (!whole(id) || !whole(pid)) return null;
  return { event, kind: kind as WindowKind, id, pid };
}

/**
 * Writes the window's line each time its page has loaded in a process it
 * wasn't logged with before (the first load, or a new process after the
 * old one ended), and once as it closes. A window that closes before its
 * page ever loaded writes nothing.
 */
export function logWindowLife(
  window: BrowserWindow,
  kind: WindowKind,
  log: (line: string) => void = (line) => console.log(line),
): void {
  const { webContents } = window;
  // Read now: once the window has closed, its page can't be asked.
  const id = webContents.id;
  let pid = 0;
  webContents.on('did-finish-load', () => {
    if (webContents.isDestroyed()) return;
    const now = webContents.getOSProcessId();
    if (now <= 0 || now === pid) return;
    pid = now;
    log(windowLine({ event: 'opened', kind, id, pid }));
  });
  window.once('closed', () => {
    if (pid > 0) log(windowLine({ event: 'closed', kind, id, pid }));
  });
}
