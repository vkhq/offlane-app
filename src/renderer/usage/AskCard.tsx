// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { askPlace } from '../settings/privacy/sharing';
import { sharing, useSharing } from '../settings/privacy/useSharing';
import { ASK_TEXT } from '../settings/privacy/words';

// The question about sharing anonymous usage data, put once: to a new
// install as a step of its own after the toolkits are chosen, and to an
// install set up before, as a card on Home. Either answer is kept by the
// core, so it is never put again; the switch is in Settings › Privacy.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The two answers, and what went wrong if one couldn't be kept. */
function Answers({ notNowFirst = false }: { notNowFirst?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const answer = async (share: boolean) => {
    setError('');
    setBusy(true);
    try {
      await sharing.answer(share);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && (
        <p role="alert" className="min-w-0 flex-1 text-xs text-brand">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void answer(false)}
        // In the step, ↵ answers Not Now: sharing is never agreed to by
        // a key pressed in passing.
        autoFocus={notNowFirst}
        className="h-7.5 shrink-0 rounded-lg bg-group px-3.5 font-medium hover:bg-field"
      >
        Not Now
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void answer(true)}
        className="h-7.5 shrink-0 rounded-lg bg-brand px-3.5 font-semibold text-canvas hover:opacity-90"
      >
        Share Usage Data
      </button>
    </>
  );
}

/** The question on Home, for an install that was set up before. */
export function AskCard() {
  const { state, stage } = useSharing();
  if (askPlace(state, stage) !== 'home') return null;
  return (
    <section
      aria-label="Share anonymous usage data"
      className="mx-auto mb-6 flex w-full max-w-208 px-10"
    >
      <div className="flex w-full flex-wrap items-center justify-end gap-x-3 gap-y-2.5 rounded-2xl bg-canvas px-5 py-3.5 shadow-float">
        <p className="min-w-60 flex-1 text-[13px] text-ink">{ASK_TEXT}</p>
        <Answers />
      </div>
    </section>
  );
}

/** The question as a new install's own step, after its toolkits. */
export function AskStep() {
  const { state, stage } = useSharing();
  if (askPlace(state, stage) !== 'step') return null;
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-12 py-12">
      <div
        role="dialog"
        aria-modal
        aria-labelledby="ask-usage-title"
        aria-describedby="ask-usage-text"
        className="flex max-h-full w-full max-w-128 flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-popup backdrop-blur-2xl"
      >
        <div className="flex flex-col gap-2 overflow-y-auto px-7 pt-7 pb-5">
          <h1
            id="ask-usage-title"
            className="font-serif text-[24px] leading-tight font-bold"
          >
            Share Anonymous Usage Data
          </h1>
          <p id="ask-usage-text" className="text-[13px] text-ink-soft">
            {ASK_TEXT}
          </p>
          <p className="text-xs text-ink-faint">
            You can change this at any time in Settings › Privacy.
          </p>
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-rule px-7 py-4">
          <Answers notNowFirst />
        </div>
      </div>
    </div>
  );
}
