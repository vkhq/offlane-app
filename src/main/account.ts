// SPDX-License-Identifier: GPL-3.0-or-later
// The person's Offlane account, between the main window's page and the
// core, which keeps the session and talks to the sign-in service. The page
// asks how the account stands and asks for a sign-in, a sign-out or the
// account's deletion; main opens the sign-in and account pages in the
// person's browser, and hands the core the sign-in a link brings back.
//
// The page is never given what it could act with: not the address main
// opens (it carries a sign-in's state), and not the way to finish a
// sign-in, which only a link into the app does. An address the core gives
// is opened only when it is one of Offlane's own two pages.
//
// No Electron value is imported: `ipcMain`, the way to the core and the way
// to the browser are passed in, so tests drive this with fakes.
import type { IpcMain } from 'electron';

import type {
  AccountDeleted,
  AccountState,
} from 'offlane-core/shared/account/api';
import { ACCOUNT_IPC, accountStateOf } from '../shared/account';
import {
  callForPage,
  type ChannelTable,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

/** Where Offlane's sign-in and account pages are, by project: the website,
 *  and its staging copy. Public addresses, the same ones the core is built
 *  with. */
export const HOSTING_BASES = {
  prod: 'https://www.offlane.app',
  staging: 'https://staging.offlane.app',
} as const;

/** The path of each page main opens, on that base. Only these exact paths
 *  are opened: an older core's addresses under `/desktop/` are not, as the
 *  app ships with the core it pins and never meets one. */
const PAGE_PATHS = {
  'sign-in': '/sign-in',
  account: '/account',
} as const;

/**
 * Where this run's sign-in pages are, chosen as the core chooses its
 * project: the one `OFFLANE_CLOUD` names, or else the real one for a
 * packaged app and staging for any other. A name that is neither is not a
 * choice, so the build decides.
 */
export function hostingBaseOf(
  isPackaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const asked = env.OFFLANE_CLOUD;
  if (asked === 'prod' || asked === 'staging') return HOSTING_BASES[asked];
  return isPackaged ? HOSTING_BASES.prod : HOSTING_BASES.staging;
}

/** The pages main opens in the browser, by what they are for. */
export type BrowserPage = keyof typeof PAGE_PATHS;

/** The longest address opened: a sign-in's is a few hundred characters. */
const MAX_ADDRESS = 2048;

/**
 * The address to open in the browser for `page`, or null when `raw` isn't
 * that page at `base`. The core's answer is checked as anything else is:
 * the address must be on Offlane's own host, read as the browser will read
 * it (so a host that only begins with the same letters, or a name and
 * password before it, is another site), over https, and be exactly the
 * page asked for.
 */
export function browserAddress(
  raw: unknown,
  base: string,
  page: BrowserPage,
): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_ADDRESS) return null;
  let url: URL;
  let home: URL;
  try {
    url = new URL(raw);
    home = new URL(base);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.origin !== home.origin) return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.pathname !== PAGE_PATHS[page] || url.hash !== '') return null;
  return url.href;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The address in the core's answer, whatever else the answer holds. */
const addressIn = (answer: unknown): unknown =>
  isRecord(answer) ? answer.url : undefined;

/** How deleting the account ended, as the page reads it. An answer that
 *  says neither is a failure, never a deletion. */
export function deletedOf(raw: unknown): AccountDeleted {
  if (isRecord(raw) && raw.done === true) return { done: true };
  if (isRecord(raw) && raw.signInAgain === true) return { signInAgain: true };
  throw new Error('Your account couldn’t be deleted. Try again.');
}

export type AccountIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  /** The core's methods, called as the app for the page that asked. */
  registry: MethodTable;
  channels?: ChannelTable;
  /** Where this run's sign-in pages are (see hostingBaseOf). */
  hostingBase: string;
  /** Opens an address in the person's browser. */
  openExternal: (address: string) => Promise<void>;
};

/** Answers `window.account`, for the main window's page only. */
export function registerAccountIpc(deps: AccountIpcDeps): void {
  const { registry, hostingBase, openExternal } = deps;
  const { handleFrom } = screenHandlers(deps);

  handleFrom(ACCOUNT_IPC.get, async (page) =>
    accountStateOf(await callForPage(registry, page, 'account.get')),
  );
  handleFrom(ACCOUNT_IPC.refresh, async (page) =>
    accountStateOf(await callForPage(registry, page, 'account.refresh')),
  );
  handleFrom(ACCOUNT_IPC.signIn, async (page) => {
    const address = browserAddress(
      addressIn(await callForPage(registry, page, 'account.signIn')),
      hostingBase,
      'sign-in',
    );
    try {
      if (address === null) throw new Error('Not a page of Offlane’s');
      await openExternal(address);
    } catch {
      // No page was opened, so no sign-in is left waiting for one.
      await callForPage(registry, page, 'account.cancelSignIn').catch(() => {});
      throw new Error('The sign-in page couldn’t be opened. Try again.');
    }
  });
  handleFrom(ACCOUNT_IPC.cancelSignIn, async (page) => {
    await callForPage(registry, page, 'account.cancelSignIn');
  });
  handleFrom(ACCOUNT_IPC.signOut, async (page) => {
    await callForPage(registry, page, 'account.signOut');
  });
  handleFrom(ACCOUNT_IPC.delete, async (page) =>
    deletedOf(await callForPage(registry, page, 'account.delete')),
  );
  handleFrom(ACCOUNT_IPC.manage, async (page) => {
    const address = browserAddress(
      addressIn(await callForPage(registry, page, 'account.manageUrl')),
      hostingBase,
      'account',
    );
    try {
      if (address === null) throw new Error('Not a page of Offlane’s');
      await openExternal(address);
    } catch {
      throw new Error('The account page couldn’t be opened. Try again.');
    }
  });
}

/** What became of a sign-in a link brought back: sign-in is turned off in
 *  this build, the person is signed in, or the link wasn't taken. */
export type LinkOutcome = 'off' | 'done' | 'expired';

/**
 * Hands the core the sign-in a link brought back. Anything can make such a
 * link, so the core decides: it takes only the one sign-in it is waiting
 * for, once. While sign-in is turned off the core is asked how the account
 * stands and nothing more, so a link does nothing there. Neither the code,
 * the state nor the core's words about them are kept or logged here.
 */
export async function finishLink(
  /** Calls a method of the core as the app itself. */
  call: (method: string, params?: unknown) => Promise<unknown>,
  link: { code: string; state: string },
): Promise<LinkOutcome> {
  let state: AccountState;
  try {
    state = accountStateOf(await call('account.get'));
  } catch {
    // The core isn't answering, so the sign-in can't be finished now; the
    // link's code lasts two minutes, and the person is told to start again.
    return 'expired';
  }
  if (state.kind === 'unavailable') return 'off';
  try {
    await call('account.finishSignIn', { code: link.code, state: link.state });
    return 'done';
  } catch {
    return 'expired';
  }
}
