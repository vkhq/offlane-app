// Move To…: puts the chosen pages at the start or end, or before or after a
// page given by its number, without dragging and without a pointer. It is a
// small dialog that keeps the keys inside it until it closes, then gives
// the focus back to where it was.

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';

import type { Board, BoardCommand } from 'offlane-core/shared/pdf/board';
import { type MoveWhere, moveToCommand } from '../../../shared/pdf/drag';
import { smallButton } from '../../toolkit/styles';

const CHOICES: { where: MoveWhere; label: string }[] = [
  { where: 'before', label: 'Before Page' },
  { where: 'after', label: 'After Page' },
  { where: 'start', label: 'At the Start' },
  { where: 'end', label: 'At the End' },
];

/** What can take the focus inside the dialog, in order. */
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function MoveTo({
  board,
  keys,
  onCommand,
  onClose,
}: {
  board: Board;
  /** The pages to move, in the Board's order. */
  keys: readonly string[];
  onCommand: (command: BoardCommand) => void;
  onClose: () => void;
}) {
  const [where, setWhere] = useState<MoveWhere>('after');
  const [number, setNumber] = useState('');
  const [tried, setTried] = useState(false);
  const dialog = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const problemId = useId();
  const count = keys.length;
  const title = count === 1 ? 'Move Page' : `Move ${count} Pages`;
  const result = moveToCommand(board, keys, where, number);
  const needsNumber = where === 'before' || where === 'after';
  // A number not yet typed isn't a mistake; it is said once Move is tried.
  const problem =
    'problem' in result && (tried || !needsNumber || number.trim() !== '')
      ? result.problem
      : '';

  // The focus comes back to what had it, the Board as a rule, on closing.
  useEffect(() => {
    const had = document.activeElement as HTMLElement | null;
    field.current?.focus();
    return () => had?.focus({ preventScroll: true });
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if ('command' in result) {
      onCommand(result.command);
      onClose();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const inside = [
      ...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
    ];
    if (inside.length === 0) return;
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 grid place-items-center bg-ink/15 px-6"
      // Only a press outside the dialog closes it.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onKeyDown={onKeyDown}
        className="flex w-80 animate-pop-in flex-col gap-4 rounded-2xl bg-canvas p-5 shadow-popup motion-reduce:animate-none"
      >
        <h2 id={titleId} className="text-[15px] font-semibold">
          {title}
        </h2>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="sr-only">Where</legend>
          {CHOICES.map((choice) => (
            <label
              key={choice.where}
              className="flex h-7 cursor-pointer items-center gap-2 text-[13px]"
            >
              <input
                type="radio"
                name="where"
                checked={where === choice.where}
                onChange={() => {
                  setWhere(choice.where);
                  if (choice.where === 'before' || choice.where === 'after')
                    field.current?.focus();
                }}
                className="accent-brand"
              />
              {choice.label}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-[13px]">
          <span className={needsNumber ? '' : 'text-ink-faint'}>Page</span>
          <input
            ref={field}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            disabled={!needsNumber}
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            aria-invalid={problem !== '' && needsNumber}
            aria-describedby={problemId}
            className="h-7 w-16 rounded-md bg-field px-2 text-[13px] tabular-nums outline-none select-text focus:ring-2 focus:ring-accent disabled:text-ink-faint"
          />
          <span className="text-ink-soft">of {board.pages.length}</span>
        </label>
        <p
          id={problemId}
          role="status"
          aria-live="polite"
          className="-mt-2 min-h-4 text-[12px] leading-4 text-red-600"
        >
          {problem}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={smallButton}>
            Cancel
          </button>
          <button
            type="submit"
            aria-describedby={problemId}
            className="inline-flex h-7 cursor-pointer items-center rounded-lg bg-brand px-3 text-[12px] font-semibold text-white hover:opacity-90"
          >
            {title}
          </button>
        </div>
      </form>
    </div>
  );
}
