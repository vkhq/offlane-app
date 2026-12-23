import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { BusyRun } from '../busyTabs';
import { holdTab } from '../focusTrap';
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
 * The button `focus` names starts with the focus, so Return or Space
 * presses it: the confirming one, unless going ahead can't be undone, as
 * removing a toolkit can't. Escape, `keep` or a press outside never goes
 * ahead. Tab stays between its buttons, as it is modal.
 */
export function AskDialog({
  title,
  body,
  confirm: confirmLabel,
  keep,
  focus = 'confirm',
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirm: string;
  keep: string;
  focus?: 'confirm' | 'keep';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirm = useRef<HTMLButtonElement>(null);
  const kept = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Kept aside, so that being drawn again while it is open never moves the
  // focus back to the button it started on.
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  }, [onCancel]);
  useEffect(() => {
    (focus === 'keep' ? kept : confirm).current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancel.current();
      } else if (event.key === 'Tab' && panel.current) {
        // Stopped here, or Settings behind it would take the focus back.
        event.stopPropagation();
        holdTab(event, panel.current, document.activeElement);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focus]);

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-scrim px-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={panel}
        role="alertdialog"
        aria-modal
        aria-labelledby="stop-runs-title"
        aria-describedby="stop-runs-body"
        className="w-full max-w-90 rounded-2xl bg-canvas p-5 shadow-popup"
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
            ref={kept}
            type="button"
            // Marked, as the one that starts with the focus.
            data-starts-focused={focus === 'keep' || undefined}
            onClick={onCancel}
            className="h-8 rounded-lg bg-group px-3.5 text-[13px] font-medium"
          >
            {keep}
          </button>
          <button
            ref={confirm}
            type="button"
            data-starts-focused={focus === 'confirm' || undefined}
            onClick={onConfirm}
            className="h-8 rounded-lg bg-brand-strong px-3.5 text-[13px] font-medium text-white outline-none focus-visible:ring-3 focus-visible:ring-brand/25"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The same question, drawn over the whole window from wherever it is asked:
 * a page that scrolls, fades or blurs would hold it to its own bounds. Once
 * it closes, the focus goes back to what had it, such as the button that
 * asked, unless something else has taken it.
 */
export function AskOver(props: ComponentProps<typeof AskDialog>) {
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      const now = document.activeElement;
      if (now && now !== document.body) return;
      (before as HTMLElement | null)?.focus?.();
    },
    [before],
  );
  return createPortal(<AskDialog {...props} />, document.body);
}
