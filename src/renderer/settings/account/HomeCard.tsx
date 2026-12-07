// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useSyncExternalStore } from 'react';

import { useActivities } from '../../history';
import { openSettings } from '../../settingsModal';
import { askPlace } from '../privacy/sharing';
import { useSharing } from '../privacy/useSharing';
import { createOffer, offersAccount, OFFER_LABEL, settlesOffer } from './offer';
import { account, useAccount } from './useAccount';
import { ACCOUNT_GROUP, WHAT_FOR } from './view';

// The offer of an Offlane account, put once on Home after the person's
// first run of a tool. Create Account starts a sign-in in their browser and
// opens Settings › Account, which says to finish there; Not Now only closes
// it. Either is remembered, so it is never put again.

/** One copy for the page: every Home tab closes with the same answer. */
const offer = createOffer(() => localStorage);

export function AccountCard() {
  const { state } = useAccount();
  const answered = useSyncExternalStore(offer.subscribe, offer.get);
  const ran = useActivities().length > 0;
  const sharing = useSharing();
  const asking = askPlace(sharing.state, sharing.stage) === 'home';

  // Someone who signed in from Settings has an account: not offered one.
  const settled = settlesOffer(state);
  useEffect(() => {
    if (settled) offer.answer();
  }, [settled]);

  if (!offersAccount({ state, ran, answered, asking })) return null;

  const create = () => {
    offer.answer();
    // Settings shows at once. If the browser's page couldn't be opened, its
    // own Create Account and Sign In are there to try again.
    openSettings(ACCOUNT_GROUP);
    account.signIn().catch((error: unknown) => {
      console.warn('The sign-in page was not opened:', error);
    });
  };

  return (
    <section
      aria-label={OFFER_LABEL}
      className="mx-auto mb-6 flex w-full max-w-208 px-10"
    >
      <div className="flex w-full flex-wrap items-center justify-end gap-x-3 gap-y-2.5 rounded-2xl bg-canvas px-5 py-3.5 shadow-float">
        <p className="min-w-60 flex-1 text-[13px] text-ink">{WHAT_FOR}</p>
        <button
          type="button"
          onClick={() => offer.answer()}
          className="h-7.5 shrink-0 rounded-lg bg-group px-3.5 font-medium hover:bg-field"
        >
          Not Now
        </button>
        <button
          type="button"
          onClick={create}
          className="h-7.5 shrink-0 rounded-lg bg-brand px-3.5 font-semibold text-canvas hover:opacity-90"
        >
          Create Account
        </button>
      </div>
    </section>
  );
}
