// SPDX-License-Identifier: GPL-3.0-or-later
// The person's Offlane account, exposed to the main window's page as
// `window.account`: how it stands, and asking for a sign-in, a sign-out or
// the account's deletion. The page is told who is signed in and nothing it
// could sign in with: main opens the browser itself, and only a link into
// the app finishes a sign-in.
import { ipcRenderer, type IpcRendererEvent } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  ACCOUNT_IPC,
  type AccountApi,
  accountStateOf,
} from '../shared/account';

async function call<T>(channel: string): Promise<T> {
  const result = (await ipcRenderer.invoke(channel)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

// A sign-in link that wasn't taken may be said before the page listens (a
// window just opened for it), so it waits here until something does. It is
// dropped when the person starts a sign-in or signs out, so an old link's
// failure is never shown beside a new sign-in.
let linkExpired = false;
const expiredListeners = new Set<() => void>();
ipcRenderer.on(ACCOUNT_IPC.linkExpired, () => {
  if (expiredListeners.size === 0) linkExpired = true;
  for (const listener of expiredListeners) listener();
});

export const account: AccountApi = {
  get: () => call(ACCOUNT_IPC.get),
  signIn: () => {
    linkExpired = false;
    return call(ACCOUNT_IPC.signIn);
  },
  cancelSignIn: () => call(ACCOUNT_IPC.cancelSignIn),
  signOut: () => {
    linkExpired = false;
    return call(ACCOUNT_IPC.signOut);
  },
  delete: () => call(ACCOUNT_IPC.delete),
  refresh: () => call(ACCOUNT_IPC.refresh),
  manage: () => call(ACCOUNT_IPC.manage),
  onState: (listener) => {
    // Read afresh here, so the page gets only what it shows, whichever way
    // the state came.
    const handler = (_event: IpcRendererEvent, state: unknown) =>
      listener(accountStateOf(state));
    ipcRenderer.on(ACCOUNT_IPC.changed, handler);
    return () => {
      ipcRenderer.removeListener(ACCOUNT_IPC.changed, handler);
    };
  },
  onLinkExpired: (listener) => {
    expiredListeners.add(listener);
    if (linkExpired) {
      linkExpired = false;
      listener();
    }
    return () => {
      expiredListeners.delete(listener);
    };
  },
};
