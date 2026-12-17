// SPDX-License-Identifier: GPL-3.0-or-later
import { type ReactNode, useEffect, useState } from 'react';

import { Row, Section, softButton } from '../../components/settingsParts';
import { BusyRing } from '../../components/sidebarRow';
import { goButton } from '../../toolkit/styles';
import { account, useAccount } from './useAccount';
import {
  accountView,
  FINISHING,
  FINISHING_NOTE,
  WAITING,
  WAITING_NOTE,
  WHAT_FOR,
} from './view';
import { OFFLANE_ACCOUNT } from '../searchGroups';

// Settings › Account: the person's Offlane account. Signing in happens in
// their browser, on Offlane's own page, so nothing is typed here: this pane
// starts it, says it is waiting, and shows who is signed in, with Sign Out
// and Manage Account. An account is deleted only on its page on the website,
// which Manage Account opens, so nothing here can delete one. The core keeps
// the session; the page is only told who is signed in.

/** The one button that moves on. */
const brandButton = goButton.replace('bg-ink', 'bg-brand');

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Under the rows: what just happened or went wrong, then the buttons. */
function Footer({
  notice,
  error,
  children,
}: {
  notice: string;
  error: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      {error ? (
        <p role="alert" className="flex-1 text-xs text-brand">
          {error}
        </p>
      ) : (
        <p role="status" className="flex-1 text-xs text-ink-soft">
          {notice}
        </p>
      )}
      {children}
    </div>
  );
}

export function Account() {
  const { state, notice } = useAccount();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Whoever is signed in is looked up again as the pane shows.
  useEffect(() => account.opened(), []);

  const view = accountView(state, notice);
  // Sign-in is turned off, or was while this showed: nothing of accounts.
  if (view.kind === 'none') return null;

  const run = (action: () => Promise<void>) => {
    setError('');
    setBusy(true);
    action()
      .catch((failure: unknown) => setError(errorText(failure)))
      .finally(() => setBusy(false));
  };

  if (view.kind === 'signedOut') {
    return (
      <Section
        title={OFFLANE_ACCOUNT.name}
        anchor={OFFLANE_ACCOUNT.id}
        footer={
          <Footer notice={view.notice} error={error}>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(account.signIn)}
              className={brandButton}
            >
              {view.action}
            </button>
          </Footer>
        }
      >
        <Row label="Not Signed In" note={WHAT_FOR} />
      </Section>
    );
  }

  if (view.kind === 'signingIn') {
    return (
      <Section
        title={OFFLANE_ACCOUNT.name}
        anchor={OFFLANE_ACCOUNT.id}
        footer={
          <Footer notice={view.notice} error={error}>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(account.cancelSignIn)}
              className={softButton}
            >
              Cancel
            </button>
            {/* Once the browser has handed the sign-in back, its part is
                over, so it isn't offered again. */}
            {!view.finishing && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(account.signIn)}
                className={softButton}
              >
                Open Browser Again
              </button>
            )}
          </Footer>
        }
      >
        {view.finishing ? (
          // The same ring as the sidebar's foot shows meanwhile, at the size
          // of this row's text. The ring is hidden from assistive technology;
          // the row says it is busy, and its words are read as they are.
          <div aria-busy="true">
            <Row
              label={
                <span className="flex items-center gap-2.5">
                  <BusyRing size={15} />
                  {FINISHING}
                </span>
              }
              note={FINISHING_NOTE}
            />
          </div>
        ) : (
          <Row label={WAITING} note={WAITING_NOTE} />
        )}
      </Section>
    );
  }

  return (
    <Section
      title={OFFLANE_ACCOUNT.name}
      anchor={OFFLANE_ACCOUNT.id}
      footer={
        <Footer notice={view.notice} error={error}>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(account.signOut)}
            className={softButton}
          >
            Sign Out
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(account.manage)}
            className={softButton}
          >
            Manage Account
          </button>
        </Footer>
      }
    >
      <Row
        label={<span className="select-text">{view.title}</span>}
        note={view.email && <span className="select-text">{view.email}</span>}
      />
      <Row
        label="Signed In"
        note={
          <>
            {view.checked}
            {view.problem && (
              <span className="block text-brand">{view.problem}</span>
            )}
          </>
        }
      >
        {view.signInAgain && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(account.signIn)}
            className={brandButton}
          >
            Sign In Again
          </button>
        )}
      </Row>
    </Section>
  );
}
