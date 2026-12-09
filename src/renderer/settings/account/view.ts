// SPDX-License-Identifier: GPL-3.0-or-later
// What Settings › Account shows, worked out from how the account stands:
// whether Settings lists Account at all, which of its three faces shows,
// and every line it says. Pure, so it is tested without a page.
import type { AccountState } from 'offlane-core/shared/account/api';
import { LINK_EXPIRED_TEXT } from '../../../shared/account';
import { sentTime } from '../privacy/words';

/** The Account group's id in Settings, and in a link to it. */
export const ACCOUNT_GROUP = 'account';

/** What an account is for, and that nothing waits on one. */
export const WHAT_FOR =
  'An Offlane account is yours on every Mac you use. Everything in Offlane works without one.';

/** While the sign-in page is open in the browser. */
export const WAITING = 'Finish signing in in your browser';
export const WAITING_NOTE =
  'Offlane is waiting for you to sign in there. Its page opened in your browser.';

/** Once the browser has handed the sign-in back, while it is being finished. */
export const FINISHING = 'Signing In';
export const FINISHING_NOTE = 'Getting your account details.';

/** The one way in. An account is made the first time its owner signs in,
 *  so there is no second button for making one. */
export const SIGN_IN = 'Sign In';

/** Under the last check when the sign-in service couldn't be reached. */
export const OFFLINE_NOTE =
  'Offlane couldn’t reach the sign-in service. It tries again by itself.';

/** Under the last check when the session is over. */
export const SIGN_IN_AGAIN_NOTE =
  'Your sign-in has ended. Sign in again to carry on.';

/**
 * Whether Settings lists Account. Not while sign-in is turned off in this
 * build, and not before it is known: an entry that then vanished would be
 * worse than one that shows a moment late.
 */
export const hasAccountEntry = (state: AccountState | null): boolean =>
  state !== null && state.kind !== 'unavailable';

/** Something the pane says once, about what just happened: a sign-in link
 *  that wasn't taken. */
export type Notice = 'none' | 'linkExpired';

/**
 * The notice that still holds once the account stands as `state`. The
 * expired link's line is dropped under someone whose sign-in is good, and
 * while sign-in is turned off.
 */
export function noticeFor(notice: Notice, state: AccountState | null): Notice {
  // Not known yet: it is kept, and looked at again when the state comes.
  if (state === null) return notice;
  switch (notice) {
    case 'linkExpired':
      return state.kind === 'signedOut' ||
        state.kind === 'signingIn' ||
        (state.kind === 'signedIn' && state.problem === 'signInAgain')
        ? notice
        : 'none';
    default:
      return 'none';
  }
}

const NOTICE_TEXT: Readonly<Record<Notice, string>> = {
  none: '',
  linkExpired: LINK_EXPIRED_TEXT,
};

/** "Last checked 10:42", "Last checked yesterday, 18:05". */
export function checkedWords(
  at: number,
  now = Date.now(),
  locale?: string,
): string {
  const when = sentTime(at, now, locale);
  return `Last checked ${when.replace(/^Yesterday/, 'yesterday')}`;
}

/** What the pane shows. `notice` is the line about what just happened, or
 *  empty. */
export type AccountView =
  /** Nothing of accounts: sign-in is turned off, or not known yet. */
  | { kind: 'none' }
  | {
      kind: 'signedOut';
      /** The one button, and what it says. */
      action: string;
      notice: string;
    }
  | {
      kind: 'signingIn';
      notice: string;
      /** Whether the browser has handed the sign-in back and it is being
       *  finished, so the browser has nothing more to do. */
      finishing: boolean;
    }
  | {
      kind: 'signedIn';
      /** The person's name; with none, their email address; with neither,
       *  that they are signed in. */
      title: string;
      /** The email address under a name, or empty when it is the title or
       *  there is none. */
      email: string;
      /** When the sign-in service last answered. */
      checked: string;
      /** What is wrong, under the last check, or empty. */
      problem: string;
      /** Whether the session is over, so Sign In Again is offered. */
      signInAgain: boolean;
      notice: string;
    };

/** The pane for how the account stands. */
export function accountView(
  state: AccountState | null,
  notice: Notice = 'none',
  now = Date.now(),
  locale?: string,
): AccountView {
  if (state === null || state.kind === 'unavailable') return { kind: 'none' };
  const said = NOTICE_TEXT[noticeFor(notice, state)];
  if (state.kind === 'signedOut')
    return { kind: 'signedOut', action: SIGN_IN, notice: said };
  if (state.kind === 'signingIn')
    return {
      kind: 'signingIn',
      notice: said,
      finishing: isFinishingSignIn(state),
    };
  const name = state.user.name?.trim() ?? '';
  const email = state.user.email?.trim() ?? '';
  return {
    kind: 'signedIn',
    title: name || email || 'Signed In',
    email: name ? email : '',
    checked: checkedWords(state.checkedAt, now, locale),
    problem:
      state.problem === 'offline'
        ? OFFLINE_NOTE
        : state.problem === 'signInAgain'
          ? SIGN_IN_AGAIN_NOTE
          : '',
    signInAgain: state.problem === 'signInAgain',
    notice: said,
  };
}

/** The sidebar's foot when signed out: the same words as Settings › Account,
 *  and signing in for the first time is also how an account is made. */
export const SIDEBAR_SIGN_IN = SIGN_IN;

/** What the sidebar's foot shows. */
export type SidebarAccount =
  /** Sign-in is turned off in this build, or how the account stands isn't
   *  known yet: nothing at all. */
  | { kind: 'none' }
  /** Signed out, or a sign-in is under way in the browser: Sign In either
   *  way, as pressing it again only starts a fresh sign-in. `busy` once the
   *  browser has handed the sign-in back and it is being finished, when
   *  pressing it would only get in the way. */
  | { kind: 'signedOut'; label: string; busy: boolean }
  | {
      kind: 'signedIn';
      /** The same title as Settings › Account's, on one line. */
      title: string;
      /** Whether the session is over, so a dot asks to sign in again. */
      signInAgain: boolean;
    };

/**
 * Whether the browser has handed a sign-in back and it is being finished.
 * The field is read without leaning on the account's type, which gains it
 * only in a later core; an older core never sends it, so this is false there.
 */
export const isFinishingSignIn = (state: AccountState): boolean =>
  state.kind === 'signingIn' &&
  'finishing' in state &&
  state.finishing === true;

/** The sidebar's foot for how the account stands. */
export function sidebarAccount(state: AccountState | null): SidebarAccount {
  if (state === null || state.kind === 'unavailable') return { kind: 'none' };
  if (state.kind === 'signedOut' || state.kind === 'signingIn')
    return {
      kind: 'signedOut',
      label: SIDEBAR_SIGN_IN,
      busy: isFinishingSignIn(state),
    };
  // The title is worked out once, in the pane's view, so the two never
  // disagree.
  const view = accountView(state);
  return {
    kind: 'signedIn',
    title: view.kind === 'signedIn' ? view.title : '',
    signInAgain: state.problem === 'signInAgain',
  };
}
