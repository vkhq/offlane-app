import { useEffect, useRef } from 'react';

import type { BusyRun } from '../busyTabs';
import { closeWords } from './tabWork';

/**
 * Asks before closing tabs whose tool is still at work (downloading,
 * compressing), as closing stops it, or that hold changes not yet saved,
 * as closing loses them. Return or the red button closes them; Escape,
 * Keep Open or a press outside keeps them.
 */
export function StopRunsDialog({
  runs,
  tabs,
  unsaved = [],
  onConfirm,
  onCancel,
}: {
  /** The runs under way in the tabs about to close. */
  runs: BusyRun[];
  /** How many of those tabs are at work or hold changes. */
  tabs: number;
  /** What the tabs about to close hold changes to, not yet saved. */
  unsaved?: string[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <AskDialog
      {...closeWords({ runs, tabs, unsaved })}
      keep="Keep Open"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Asks before something that loses work, in the words given: a title, why,
 * the button that goes ahead (`confirm`) and the one that doesn't (`keep`).
 * Return or the confirming button goes ahead; Escape, `keep` or a press
 * outside doesn't.
 */
export function AskDialog({
  title,
  body,
  confirm: confirmLabel,
  keep,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirm: string;
  keep: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    confirm.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal
        aria-labelledby="stop-runs-title"
        aria-describedby="stop-runs-body"
        className="w-full max-w-90 rounded-2xl bg-canvas/95 p-5 shadow-popup backdrop-blur-2xl backdrop-saturate-150"
      >
        <h2 id="stop-runs-title" className="text-[15px] font-semibold">
          {title}
        </h2>
        <p
          id="stop-runs-body"
          className="pt-1.5 text-[13px] leading-snug text-ink-soft"
        >
          {body}
        </p>
        <div className="flex justify-end gap-2 pt-5">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded-lg bg-group px-3.5 text-[13px] font-medium"
          >
            {keep}
          </button>
          <button
            ref={confirm}
            type="button"
            onClick={onConfirm}
            className="h-8 rounded-lg bg-brand px-3.5 text-[13px] font-medium text-white outline-none focus-visible:ring-3 focus-visible:ring-brand/25"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
