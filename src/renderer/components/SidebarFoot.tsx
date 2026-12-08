// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';

import { openSettings, useSettingsModal } from '../settingsModal';
import { account, useAccount } from '../settings/account/useAccount';
import { ACCOUNT_GROUP, sidebarAccount } from '../settings/account/view';
import { User } from './icons';
import { NavItem, navRow, plainRow } from './sidebarRow';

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
 * The sidebar's foot: who is using the app, as one row that looks like the
 * rows above it. Without accounts in this build, or before how the account
 * stands is known, it is the Mac user's name, which can't be pressed, or
 * nothing when there is none, as in a plain browser. Signed out, and while a
 * sign-in is under way, it is Sign In, which starts a sign-in in the browser
 * and opens Settings › Account only if that page couldn't be opened. Signed
 * in, it is the person's name, which opens Settings › Account, with a dot
 * when they need to sign in again. It is shaded while Settings shows Account.
 */
export function SidebarFoot() {
  const { state } = useAccount();
  const settings = useSettingsModal();
  const shown = sidebarAccount(state, useUserName());
  if (shown.kind === 'none') return null;
  const selected = settings.open && settings.group === ACCOUNT_GROUP;
  // Inset like the list above it, so its row lines up with theirs.
  return (
    <div className="shrink-0 px-2.5 py-2">
      {shown.kind === 'mac' ? (
        <div className={plainRow}>
          <NavItem icon={User} label={shown.name} />
        </div>
      ) : shown.kind === 'signedOut' ? (
        <button type="button" onClick={signIn} className={navRow(selected)}>
          <NavItem icon={User} label={shown.label} />
        </button>
      ) : (
        <button
          type="button"
          onClick={openAccount}
          title={shown.signInAgain ? 'Sign in again' : undefined}
          className={navRow(selected)}
        >
          <NavItem icon={User} label={shown.title} />
          {/* The same dot the tool groups use for the current tool. */}
          {shown.signInAgain && (
            <span className="ml-auto size-1.5 shrink-0 rounded-full bg-brand">
              <span className="sr-only">(sign in again)</span>
            </span>
          )}
        </button>
      )}
    </div>
  );
}
