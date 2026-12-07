// SPDX-License-Identifier: GPL-3.0-or-later
// The person's Offlane account, as the main window's page holds it: how it
// stands, and the one line about what just happened. The core keeps the
// session; nothing of it is kept here beyond what is on screen, nothing is
// written to disk, and once the person signs out their name and address are
// gone from here with the state that carried them.
//
// No React and no `window` here, so it is tested without a page: the way to
// main is passed in.
import type { AccountState } from 'offlane-core/shared/account/api';
import type { AccountApi } from '../../../shared/account';
import { type Notice, noticeFor } from './view';

/** What the page holds. */
export type Account = {
  /** How the account stands, or null until main has answered. */
  state: AccountState | null;
  notice: Notice;
};

export type AccountStore = ReturnType<typeof createAccount>;

/**
 * The page's one copy of how the account stands, kept in step with main:
 * asked once when first read, then told of every change.
 */
export function createAccount(api: AccountApi) {
  let held: Account = { state: null, notice: 'none' };
  let connected = false;
  /** Counts the states taken, so an answer asked for before a newer state
   *  was told is dropped. */
  let taken = 0;
  const listeners = new Set<() => void>();

  const put = (next: Account) => {
    held = next;
    listeners.forEach((listener) => listener());
  };

  /** Takes how the account stands now, with the notice that still holds. */
  const apply = (state: AccountState, notice: Notice = held.notice) => {
    taken += 1;
    put({ state, notice: noticeFor(notice, state) });
  };

  /** Asks main how the account stands. Main tells of every change, so this
   *  only covers a telling that was missed. */
  const read = () => {
    const mine = taken;
    api
      .get()
      .then((state) => {
        if (mine === taken) apply(state);
      })
      .catch(() => {
        // Not known: Settings lists no Account until main does answer.
      });
  };

  const connect = () => {
    if (connected) return;
    connected = true;
    api.onState((state) => apply(state));
    api.onLinkExpired(() => {
      // Said only where it is true: not under someone whose sign-in is good.
      const notice = noticeFor('linkExpired', held.state);
      if (notice !== 'none') put({ ...held, notice });
    });
    read();
  };

  /** Starts a sign-in, saying `notice` while it waits. */
  const start = async (notice: Notice) => {
    put({ ...held, notice: noticeFor(notice, held.state) });
    await api.signIn();
    read();
  };

  return {
    get: (): Account => held,
    subscribe(listener: () => void) {
      connect();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** The pane is showing: someone signed in is looked up again now. Never
     *  while sign-in is turned off, when the core is asked nothing. */
    opened(): void {
      connect();
      if (held.state?.kind !== 'signedIn') return;
      api
        .refresh()
        .then((state) => apply(state))
        .catch(() => {
          // The state stays as it was; the core says when it changes.
        });
    },

    /** Sign In, Create Account and Open Browser Again: each opens the
     *  sign-in page afresh. What was said about an earlier try is dropped. */
    signIn: () => start('none'),

    async cancelSignIn(): Promise<void> {
      await api.cancelSignIn();
      read();
    },

    async signOut(): Promise<void> {
      await api.signOut();
      read();
    },

    /** Opens the page where the person manages their account. */
    manage: () => api.manage(),

    /**
     * Deletes the account, once the person has said so. Where only a fresh
     * sign-in may, one is started and the pane says why; the deletion is
     * then theirs to ask for again, never done by itself.
     */
    async delete(): Promise<void> {
      const answer = await api.delete();
      if ('done' in answer) {
        // Shown once main says nobody is signed in; until then it is held
        // back, as it would not be true of a state that is still signed in.
        put({ ...held, notice: 'deleted' });
        read();
        return;
      }
      await start('deleteNeedsSignIn');
    },
  };
}
