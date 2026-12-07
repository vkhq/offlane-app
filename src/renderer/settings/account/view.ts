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

/** Beside the email address until its owner has confirmed it. */
export const NOT_VERIFIED = 'Email not verified';

/** Under the last check when the sign-in service couldn't be reached. */
export const OFFLINE_NOTE =
  'Offlane couldn’t reach the sign-in service. It tries again by itself.';

/** Under the last check when the session is over. */
export const SIGN_IN_AGAIN_NOTE =
  'Your sign-in has ended. Sign in again to carry on.';

/** Why a sign-in started when the person asked to delete their account. */
export const DELETE_NEEDS_SIGN_IN =
  'To delete your account, sign in again first, so Offlane knows it is you. Then choose Delete Account once more.';

/** Once the account is gone. */
export const DELETED = 'Your account was deleted.';

/** The question the sheet asks before the account is deleted. */
export const DELETE_QUESTION =
  'This deletes your Offlane account, and what Offlane keeps with it, for good. Your files and everything else on this Mac stay as they are.';

/**
 * Whether Settings lists Account. Not while sign-in is turned off in this
 * build, and not before it is known: an entry that then vanished would be
 * worse than one that shows a moment late.
 */
export const hasAccountEntry = (state: AccountState | null): boolean =>
  state !== null && state.kind !== 'unavailable';

/**
 * Something the pane says once, about what just happened: a sign-in link
 * that wasn't taken, a deletion that needs a new sign-in first, or a
 * deletion that is done.
 */
export type Notice = 'none' | 'linkExpired' | 'deleteNeedsSignIn' | 'deleted';

/**
 * The notice that still holds once the account stands as `state`. Each is
 * dropped where it would no longer be true: "sign in again" under someone
 * whose sign-in is good, "sign in to delete" once nobody is signed in or
 * signing in, "your account was deleted" once a new sign-in begins. None
 * holds while sign-in is turned off.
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
    case 'deleteNeedsSignIn':
      return state.kind === 'signingIn' || state.kind === 'signedIn'
        ? notice
        : 'none';
    case 'deleted':
      return state.kind === 'signedOut' ? notice : 'none';
    default:
      return 'none';
  }
}

const NOTICE_TEXT: Readonly<Record<Notice, string>> = {
  none: '',
  linkExpired: LINK_EXPIRED_TEXT,
  deleteNeedsSignIn: DELETE_NEEDS_SIGN_IN,
  deleted: DELETED,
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
  | { kind: 'signedOut'; notice: string }
  | { kind: 'signingIn'; notice: string }
  | {
      kind: 'signedIn';
      /** The person's name; with none, their email address; with neither,
       *  that they are signed in. */
      title: string;
      /** The email address under a name, or empty when it is the title or
       *  there is none. */
      email: string;
      /** Whether "Email not verified" shows. */
      unverified: boolean;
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
  if (state.kind === 'signedOut') return { kind: 'signedOut', notice: said };
  if (state.kind === 'signingIn') return { kind: 'signingIn', notice: said };
  const name = state.user.name?.trim() ?? '';
  const email = state.user.email?.trim() ?? '';
  return {
    kind: 'signedIn',
    title: name || email || 'Signed In',
    email: name ? email : '',
    // An account with no email address has none to verify.
    unverified: email !== '' && !state.user.emailVerified,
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
