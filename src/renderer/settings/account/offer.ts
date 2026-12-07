// SPDX-License-Identifier: GPL-3.0-or-later
// The offer of an Offlane account on Home: whether it shows, and the one
// thing remembered about it, that it has been answered. It is put once, to
// someone who has run a tool and isn't signed in, and either answer ends it
// for good.
//
// No React and no `window` here, so it is tested without a page: where the
// answer is kept is passed in.
import type { AccountState } from 'offlane-core/shared/account/api';

/** Where the answer is kept, in this browser profile only. It says that the
 *  offer was answered and nothing else: nothing of who the person is. */
export const OFFER_KEY = 'account-offer';
const ANSWERED = 'answered';

/** What the card is called, for those who don't see it. */
export const OFFER_LABEL = 'Create an Offlane account';

/** What decides whether the offer shows. */
export type OfferFacts = {
  /** How the account stands, or null until main has answered. */
  state: AccountState | null;
  /** Whether the person has run a tool. */
  ran: boolean;
  /** Whether the offer was answered before. */
  answered: boolean;
  /** Whether another question is on Home now: one is put at a time. */
  asking: boolean;
};

/**
 * Whether Home offers an account now: only to someone who is signed out, has
 * run a tool and hasn't answered before. Never while sign-in is turned off
 * or before it is known how the account stands, and never beside another
 * question; none of those counts as having been asked.
 */
export const offersAccount = ({
  state,
  ran,
  answered,
  asking,
}: OfferFacts): boolean =>
  state?.kind === 'signedOut' && ran && !answered && !asking;

/**
 * Whether the offer is over without an answer: someone who is signed in has
 * an account, so is never asked to create one, on this Mac, after signing
 * out. Sign-in being turned off settles nothing.
 */
export const settlesOffer = (state: AccountState | null): boolean =>
  state?.kind === 'signedIn';

/** The part of the page's storage this uses. */
export type OfferStorage = Pick<Storage, 'getItem' | 'setItem'>;

export type OfferStore = ReturnType<typeof createOffer>;

/** Whether the offer was answered, remembered across launches. */
export function createOffer(storage: () => OfferStorage) {
  const read = (): boolean => {
    try {
      return storage().getItem(OFFER_KEY) === ANSWERED;
    } catch {
      // Storage is unavailable: the offer may show again, never less.
      return false;
    }
  };

  let answered = read();
  const listeners = new Set<() => void>();

  return {
    /** Whether the offer was answered before. */
    get: (): boolean => answered,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Either answer was given, or the offer is settled: never put again. */
    answer(): void {
      if (answered) return;
      answered = true;
      try {
        storage().setItem(OFFER_KEY, ANSWERED);
      } catch {
        // Storage is full or unavailable; it still holds for this session.
      }
      listeners.forEach((listener) => listener());
    },
  };
}
