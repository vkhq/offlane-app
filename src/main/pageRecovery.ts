// SPDX-License-Identifier: GPL-3.0-or-later
// A window whose page's process has ended, as macOS ends some when memory
// runs short, is an empty frame that takes no keys, and Electron leaves it
// so. Here its page is loaded again: soon at first, then after longer and
// longer waits while it keeps ending, so a page that can't run doesn't keep
// the Mac busy; or at once, when the person asks for the window.
//
// Only types come from Electron, so the unit tests load this file too.
import type { BrowserWindow } from 'electron';

/** How long is waited before each load in a row; the last is for all
 *  after it. */
export const RECOVERY_WAITS_MS: readonly number[] = [
  250, 2_000, 10_000, 60_000,
];

/** A page that has run this long was well: the waits start over. */
export const RECOVERED_AFTER_MS = 60_000;

export interface PageRecovery {
  /** Loads the page again now, if it is waiting to be; whether it was. */
  now(): boolean;
}

export interface RecoveryOptions {
  /** The window, for the log. */
  label: string;
  /** Told as the process has ended, before the page is loaded again. */
  gone?: () => void;
  /** The clock and the log, for tests. */
  clock?: () => number;
  log?: (line: string) => void;
}

/** Loads the window's page again whenever its process ends by itself. */
export function recoverPage(
  window: BrowserWindow,
  {
    label,
    gone,
    clock = Date.now,
    log = (line) => console.error(line),
  }: RecoveryOptions,
): PageRecovery {
  const { webContents } = window;
  let waiting: ReturnType<typeof setTimeout> | null = null;
  /** How many loads in a row were needed, and when the last was. */
  let tries = 0;
  let loadedAt = 0;

  const stop = () => {
    if (waiting) clearTimeout(waiting);
    waiting = null;
  };
  const load = () => {
    stop();
    if (window.isDestroyed() || webContents.isDestroyed()) return;
    loadedAt = clock();
    webContents.reload();
  };

  webContents.on('render-process-gone', (_event, { reason }) => {
    // A process that ended as it should, with its window or for a page in
    // another, left nothing to mend.
    if (reason === 'clean-exit' || window.isDestroyed()) return;
    if (clock() - loadedAt >= RECOVERED_AFTER_MS) tries = 0;
    const wait =
      RECOVERY_WAITS_MS[Math.min(tries, RECOVERY_WAITS_MS.length - 1)];
    tries += 1;
    log(`[${label}] The page's process ended (${reason}); loading it again.`);
    stop();
    waiting = setTimeout(load, wait);
    gone?.();
  });
  window.once('closed', stop);

  return {
    now: () => {
      if (!waiting) return false;
      load();
      return true;
    },
  };
}
