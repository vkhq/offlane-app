// SPDX-License-Identifier: GPL-3.0-or-later
// The name of the person signed in to this computer, for the sidebar.
//
// Looked up without holding anything up: a directory lookup can stall for
// a long time on some Macs, and asked synchronously as the app starts it
// kept the app from ever becoming ready.

import { execFile } from 'node:child_process';
import { userInfo } from 'node:os';

/** How long the full name is waited for before the account name is used. */
export const FULL_NAME_WITHIN_MS = 2000;

/** Runs `id -F` and answers what it printed; rejects if it fails or is too
 *  slow. Passed in so tests need no real lookup. */
export type FullNameLookup = (timeoutMs: number) => Promise<string>;

const idFullName: FullNameLookup = (timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      'id',
      ['-F'],
      { encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL' },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });

/**
 * Their full name on macOS (as in System Settings), else their account
 * name: never waits longer than `withinMs`, and never fails.
 */
export async function userName(
  deps: {
    platform?: NodeJS.Platform;
    lookup?: FullNameLookup;
    account?: () => string;
    withinMs?: number;
  } = {},
): Promise<string> {
  const {
    platform = process.platform,
    lookup = idFullName,
    account = () => userInfo().username,
    withinMs = FULL_NAME_WITHIN_MS,
  } = deps;
  if (platform === 'darwin') {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(''), withinMs);
    });
    try {
      const full = (
        await Promise.race([lookup(withinMs).catch(() => ''), late])
      ).trim();
      if (full) return full;
    } finally {
      clearTimeout(timer);
    }
  }
  return account();
}
