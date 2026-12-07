// SPDX-License-Identifier: GPL-3.0-or-later
import { type ReactNode, useEffect, useState } from 'react';

import { Row, Section, softButton } from '../../components/settingsParts';
import { cancelButton, Sheet } from '../../engines/Sheet';
import { goButton } from '../../toolkit/styles';
import { account, useAccount } from './useAccount';
import {
  accountView,
  DELETE_QUESTION,
  NOT_VERIFIED,
  WAITING,
  WAITING_NOTE,
  WHAT_FOR,
} from './view';

// Settings › Account: the person's Offlane account. Signing in happens in
// their browser, on Offlane's own page, so nothing is typed here: this pane
// starts it, says it is waiting, and shows who is signed in, with the ways
// out (Sign Out, Delete Account). The core keeps the session; the page is
// only told who is signed in.

/** The one button that moves on, and a destructive action's final one. */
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
  // Whose account the sheet is asking to delete. It shows, and deletes, only
  // while that same person is signed in: a question left open is never an
  // answer about whoever signs in next.
  const [asking, setAsking] = useState<string | null>(null);
  const uid = state?.kind === 'signedIn' ? state.user.uid : null;

  // Once they are no longer signed in, the open question goes with them.
  useEffect(() => {
    if (uid === null) setAsking(null);
  }, [uid]);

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
        title="Offlane Account"
        footer={
          <Footer notice={view.notice} error={error}>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(account.signIn)}
              className={softButton}
            >
              Create Account
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(account.signIn)}
              className={brandButton}
            >
              Sign In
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
        title="Offlane Account"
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
            <button
              type="button"
              disabled={busy}
              onClick={() => run(account.signIn)}
              className={softButton}
            >
              Open Browser Again
            </button>
          </Footer>
        }
      >
        <Row label={WAITING} note={WAITING_NOTE} />
      </Section>
    );
  }

  const remove = () => {
    setAsking(null);
    run(account.delete);
  };

  return (
    <>
      <Section
        title="Offlane Account"
        footer={
          <Footer notice={view.notice} error={error}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setAsking(uid)}
              className={softButton}
            >
              Delete Account…
            </button>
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
          note={
            (view.email || view.unverified) && (
              <>
                {view.email && (
                  <span className="select-text">{view.email}</span>
                )}
                {view.email && view.unverified && ' · '}
                {view.unverified && NOT_VERIFIED}
              </>
            )
          }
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

      {asking !== null && asking === uid && (
        <Sheet
          titleId="delete-account"
          title="Delete Your Account?"
          onClose={() => setAsking(null)}
          footer={
            <>
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => setAsking(null)}
                className={cancelButton}
                // Cancel is the default: ↵ doesn't delete anything.
                autoFocus
              >
                Cancel
              </button>
              <button type="button" onClick={remove} className={brandButton}>
                Delete Account
              </button>
            </>
          }
        >
          <p className="text-[13px] text-ink-soft">{DELETE_QUESTION}</p>
        </Sheet>
      )}
    </>
  );
}
