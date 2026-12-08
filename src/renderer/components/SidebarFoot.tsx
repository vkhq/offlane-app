// SPDX-License-Identifier: GPL-3.0-or-later
import { openSettings, useSettingsModal } from '../settingsModal';
import { account, useAccount } from '../settings/account/useAccount';
import { ACCOUNT_GROUP, sidebarAccount } from '../settings/account/view';
import { User } from './icons';
import { BusyRing, NavItem, navRow } from './sidebarRow';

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
 * stands is known, it is nothing at all. Signed out, and while a
 * sign-in is under way, it is Sign In, which starts a sign-in in the browser
 * and opens Settings › Account only if that page couldn't be opened. Once
 * the browser has handed the sign-in back, a ring runs in place of its icon
 * until it is finished, and pressing it does nothing. Signed
 * in, it is the person's name, which opens Settings › Account, with a dot
 * when they need to sign in again. It is shaded while Settings shows Account.
 */
export function SidebarFoot() {
  const { state } = useAccount();
  const settings = useSettingsModal();
  const shown = sidebarAccount(state);
  if (shown.kind === 'none') return null;
  const selected = settings.open && settings.group === ACCOUNT_GROUP;
  // Inset like the list above it, so its row lines up with theirs.
  return (
    <div className="shrink-0 px-2.5 py-2">
      {shown.kind === 'signedOut' ? (
        // While the browser's sign-in is being finished, the ring takes the
        // icon's place and pressing does nothing. The button is disabled
        // without dimming, so the row keeps its look.
        <button
          type="button"
          onClick={shown.busy ? undefined : signIn}
          disabled={shown.busy}
          aria-busy={shown.busy ? true : undefined}
          className={navRow(selected)}
        >
          <NavItem
            icon={User}
            label={shown.label}
            lead={shown.busy ? <BusyRing /> : undefined}
          />
          {shown.busy && <span className="sr-only">Signing in</span>}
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
