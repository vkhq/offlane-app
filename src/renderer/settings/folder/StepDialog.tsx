// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from 'react';

import { CircleAlert } from '../../components/icons';
import { dialogKeys } from './steps';

// The window each of the Offlane folder's screens is drawn in, and what they
// share: their buttons, their fields, and how they say what went wrong.

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const primaryButton =
  'h-7.5 shrink-0 rounded-lg bg-ink px-3.5 font-semibold text-canvas disabled:opacity-50';
export const quietButton =
  'h-7.5 shrink-0 rounded-lg bg-group px-3.5 font-medium disabled:opacity-50';
export const linkButton =
  'shrink-0 text-[13px] font-medium text-accent hover:underline disabled:opacity-50';
export const field =
  'h-7.5 w-full rounded-lg bg-group px-2.5 text-[13px] outline-none select-text focus:ring-3 focus:ring-accent';

/**
 * Keeps the keys inside the dialog while it is open: Escape is the
 * dialog's alone, heard before anything else, so Settings behind it stays
 * open; and Tab and Shift-Tab go round its own controls, never out to the
 * window behind. `onEscape` closes the dialog where it can be closed now.
 */
function useDialogKeys(
  dialog: { current: HTMLElement | null },
  onEscape: (() => void) | undefined,
) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const box = dialog.current;
      if (box) dialogKeys(event, box, document.activeElement, escape.current);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dialog]);
}

/** The window a step is drawn in, as the toolkits' first screen is. */
export function StepDialog({
  title,
  text,
  children,
  footer,
  onSubmit,
  onEscape,
}: {
  title: string;
  text: string;
  children?: ReactNode;
  footer: ReactNode;
  onSubmit?: (event: FormEvent) => void;
  /** What Escape does: closes the dialog, where it can be closed now. */
  onEscape?: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLElement | null>(null);
  useDialogKeys(box, onEscape);
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-12 py-12">
      <Body
        ref={(node: HTMLElement | null) => {
          box.current = node;
        }}
        role="dialog"
        aria-modal
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        onSubmit={onSubmit}
        className="flex max-h-full w-full max-w-128 flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-popup backdrop-blur-2xl"
      >
        <div className="flex flex-col gap-2 overflow-y-auto px-7 pt-7 pb-5">
          <h1
            id={`${id}-title`}
            className="font-serif text-[24px] leading-tight font-bold"
          >
            {title}
          </h1>
          <p id={`${id}-text`} className="text-[13px] text-ink-soft">
            {text}
          </p>
          {children}
        </div>
        <div className="flex items-center gap-3 border-t border-rule px-7 py-4">
          {footer}
        </div>
      </Body>
    </div>
  );
}

/** What went wrong, said where the person is looking. */
export function Problem({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="flex gap-1.5 text-xs text-brand">
      <CircleAlert size={13} className="mt-px shrink-0" />
      {text}
    </p>
  );
}
