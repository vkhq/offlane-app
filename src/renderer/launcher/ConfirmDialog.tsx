import { type KeyboardEvent, type MouseEvent, useId, useRef } from 'react';
import { ownsClick } from './pressStart';

type ConfirmDialogProps = {
  /** What is asked: "Delete this capture? It can’t be undone." */
  question: string;
  /** A line under the question: "This can’t be undone." */
  detail?: string;
  /** The button that does it: "Delete". */
  confirm: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Each button: as the launcher's other buttons are. */
const BUTTON =
  'h-launcher-card-button rounded-launcher-card-button-css squircle border border-launcher-line px-2.5 text-launcher-small font-medium outline-none focus-visible:border-launcher-focus-strong';
const PLAIN_BUTTON = `${BUTTON} bg-launcher-bar text-launcher-ink hover:bg-launcher-press focus-visible:bg-launcher-press`;
/** The one that can't be undone: its red is read on fills of its own. */
const DANGER_BUTTON = `${BUTTON} bg-launcher-danger-bar text-launcher-danger hover:bg-launcher-danger-press focus-visible:bg-launcher-danger-press`;

/**
 * A question asked once before something that can't be undone, over the
 * panel: what is asked, Cancel and the button that does it. Cancel has the
 * keys as it opens, so ↵ pressed out of habit does nothing, and ↵ held
 * down from what opened it presses neither button; Esc cancels, and Tab
 * moves between the two buttons only. VoiceOver reads it as an
 * alert, the question with it, and the line under it, if any, as its
 * description.
 */
export function ConfirmDialog({
  question,
  detail,
  confirm,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const questionId = useId();
  const detailId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // A button answers only a click of its own: not the second click of a
  // double click whose first, on the row beneath, is what asked.
  const answer = (then: () => void) => (event: MouseEvent<HTMLElement>) => {
    if (ownsClick(event.currentTarget, event.detail)) then();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Kept here: not the view's Esc, which would go back from it.
    event.stopPropagation();
    // A repeat of the ↵ that asked: not an answer.
    if (event.key === 'Enter' && event.repeat) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      const other =
        document.activeElement === cancelRef.current ? confirmRef : cancelRef;
      other.current?.focus();
    }
  };

  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center rounded-launcher-panel-css squircle bg-launcher-tint"
      // A press outside it is no answer, and keeps the keys in it.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={questionId}
        aria-describedby={detail ? detailId : undefined}
        onKeyDown={onKeyDown}
        className="flex w-launcher-menu flex-col gap-3 rounded-launcher-menu-css squircle border border-launcher-line bg-launcher-menu p-4 shadow-launcher-menu motion-safe:animate-fade-in"
      >
        <div className="flex flex-col gap-1">
          <p
            id={questionId}
            className="text-launcher-body font-medium text-launcher-ink"
          >
            {question}
          </p>
          {detail && (
            <p id={detailId} className="text-launcher-small text-launcher-soft">
              {detail}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            autoFocus
            onClick={answer(onCancel)}
            className={PLAIN_BUTTON}
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={answer(onConfirm)}
            className={DANGER_BUTTON}
          >
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
