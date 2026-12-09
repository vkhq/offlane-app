// SPDX-License-Identifier: GPL-3.0-or-later
// The person's Offlane account, as the main window's page and the app's main
// speak of it. The core keeps the session and talks to the sign-in service;
// the page asks how the account stands and asks for things to be done. It is
// never given a token, a sign-in's code, or the address of the page main
// opens in the browser.
//
// No Electron, Node or React here: the preload and the pages load it.
import {
  ACCOUNT_TOPIC,
  type AccountState,
} from 'offlane-core/shared/account/api';

export const ACCOUNT_IPC = {
  get: 'account:get',
  signIn: 'account:sign-in',
  cancelSignIn: 'account:cancel-sign-in',
  signOut: 'account:sign-out',
  refresh: 'account:refresh',
  manage: 'account:manage',
  /** main → page: how the account stands, whenever it changes. */
  changed: ACCOUNT_TOPIC,
  /** main → page: a sign-in link came back that the core wouldn't take. */
  linkExpired: 'account:link-expired',
} as const;

/** What Settings › Account says when a sign-in link wasn't taken. */
export const LINK_EXPIRED_TEXT =
  'That sign-in link has expired. Sign in again.';

/** `window.account`: the main window's page only. */
export interface AccountApi {
  /** How the account stands now. */
  get(): Promise<AccountState>;
  /** Starts a sign-in and opens its page in the person's browser. One that
   *  was waiting is cancelled, so this is also "Open Browser Again". */
  signIn(): Promise<void>;
  /** Ends a sign-in that is waiting on the browser. */
  cancelSignIn(): Promise<void>;
  /** Forgets the session and what was kept of the account on this Mac. */
  signOut(): Promise<void>;
  /** Asks the sign-in service again now. */
  refresh(): Promise<AccountState>;
  /** Opens the page where the person manages their account. It is deleted
   *  there, on the website, and never from the app. */
  manage(): Promise<void>;
  /** Told how the account stands whenever it changes. Returns an
   *  unsubscribe. */
  onState(listener: (state: AccountState) => void): () => void;
  /** Told when a sign-in link wasn't taken, to say `LINK_EXPIRED_TEXT`.
   *  One that came before anything listened is told at once, and once.
   *  Returns an unsubscribe. */
  onLinkExpired(listener: () => void): () => void;
}

/** The longest id, name or address passed on; real ones are far shorter. */
const MAX_TEXT = 320;

const UNAVAILABLE: AccountState = Object.freeze({ kind: 'unavailable' });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A time in milliseconds, or null for anything else. */
const time = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;

/** A line of text or nothing; anything else, or one too long, is not one. */
const textOrNull = (value: unknown): string | null | undefined => {
  if (value === null) return null;
  return typeof value === 'string' && value.length <= MAX_TEXT
    ? value
    : undefined;
};

/**
 * The core's account state, as the page is told it: the fields the page
 * shows, built afresh, so nothing else an answer carried can go with them.
 * An answer that isn't the shape it should be reads as sign-in being turned
 * off: the page then shows nothing of accounts, never a half-read one.
 */
export function accountStateOf(raw: unknown): AccountState {
  if (!isRecord(raw)) return UNAVAILABLE;
  if (raw.kind === 'signedOut') return { kind: 'signedOut' };
  if (raw.kind === 'signingIn') {
    const since = time(raw.since);
    if (since === null) return UNAVAILABLE;
    if (raw.finishing !== true) return { kind: 'signingIn', since };
    // The browser has handed the sign-in back and the core is finishing it,
    // so the page can show it is busy. It is built apart from the return so
    // that it typechecks whether or not the core's type has the field yet.
    const finishing = {
      kind: 'signingIn' as const,
      since,
      finishing: true as const,
    };
    return finishing;
  }
  if (raw.kind !== 'signedIn' || !isRecord(raw.user)) return UNAVAILABLE;
  const { uid } = raw.user;
  const email = textOrNull(raw.user.email);
  const name = textOrNull(raw.user.name);
  const checkedAt = time(raw.checkedAt);
  const { problem } = raw;
  if (
    typeof uid !== 'string' ||
    uid === '' ||
    uid.length > MAX_TEXT ||
    email === undefined ||
    name === undefined ||
    checkedAt === null ||
    raw.plan !== 'free' ||
    (problem !== null && problem !== 'offline' && problem !== 'signInAgain')
  ) {
    return UNAVAILABLE;
  }
  return {
    kind: 'signedIn',
    user: { uid, email, name, emailVerified: raw.user.emailVerified === true },
    plan: 'free',
    checkedAt,
    problem,
  };
}
