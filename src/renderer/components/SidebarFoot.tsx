// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';

import { openSettings } from '../settingsModal';
import { account, useAccount } from '../settings/account/useAccount';
import {
  ACCOUNT_GROUP,
  SIDEBAR_SIGN_IN_AGAIN,
  sidebarAccount,
} from '../settings/account/view';
import { User } from './icons';

/** The Mac user's name, once the desktop app has told us it. */
function useUserName() {
  const [name, setName] = useState('');
  useEffect(() => {
    let current = true;
    // An app started before this existed has no such bridge call yet.
    window.app
      ?.userName?.()
      .then((value) => current && setName(value))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  return name;
}

/** The foot's height and padding, whether it is a button or not. */
const foot = 'flex h-14 w-full shrink-0 items-center gap-2.5 px-4';

/** A foot that acts: shaded on hover like the rows above it. The focus ring
 *  is drawn inside, as the foot runs to the sidebar's clipped edges. */
const action = `app-no-drag ${foot} text-left text-ink outline-none hover:bg-ink/5 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-inset`;

/** A person's initial in a grey circle. */
function Initial({ letter }: { letter: string }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink/10 text-[13px] font-medium text-ink/75">
      {letter}
    </span>
  );
}

/** Opens Settings › Account, where the account is looked after. */
const openAccount = () => openSettings(ACCOUNT_GROUP);

/**
 * What the signed-out foot's Sign In does: it only starts a sign-in in the
 * browser, so the person isn't taken away from what they were doing. If the
 * browser's page couldn't be opened, Settings › Account is opened instead,
 * where its own Sign In can try again. The two are passed in so this is
 * tested without a page; the promise it gives never rejects.
 */
export function startSignIn(
  signIn: () => Promise<unknown>,
  openAccount: () => void,
): Promise<void> {
  return signIn().then(
    () => {},
    (error: unknown) => {
      console.warn('The sign-in page was not opened:', error);
      openAccount();
    },
  );
}

/** Starts a sign-in in the browser, falling back to Settings › Account. */
const signIn = () => {
  void startSignIn(() => account.signIn(), openAccount);
};

/**
 * The sidebar's foot: who is using the app. Without accounts in this build,
 * or before how the account stands is known, it is the Mac user's initial
 * and name, or nothing when there is none, as in a plain browser. Signed
 * out, it is a button that starts a sign-in in the browser, and opens
 * Settings › Account only if that page couldn't be opened; while the sign-in
 * is under way, a button to Settings › Account; signed in, the person's
 * initial and name, which also opens it.
 */
export function SidebarFoot() {
  const { state } = useAccount();
  const shown = sidebarAccount(state, useUserName());
  switch (shown.kind) {
    case 'none':
      return null;
    case 'mac':
      return (
        <div className={foot}>
          <Initial letter={shown.name[0].toUpperCase()} />
          <span className="truncate text-[14px]">{shown.name}</span>
        </div>
      );
    case 'signedOut':
    case 'signingIn':
      return (
        <button
          type="button"
          onClick={shown.kind === 'signedOut' ? signIn : openAccount}
          className={action}
        >
          <User size={19} strokeWidth={1.75} className="shrink-0" />
          <span className="truncate text-[14px]">{shown.label}</span>
        </button>
      );
    case 'signedIn':
      return (
        <button type="button" onClick={openAccount} className={action}>
          <Initial letter={shown.initial} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[14px]">{shown.title}</span>
            {shown.signInAgain && (
              <span className="truncate text-[12px] text-brand">
                {SIDEBAR_SIGN_IN_AGAIN}
              </span>
            )}
          </span>
        </button>
      );
  }
}
