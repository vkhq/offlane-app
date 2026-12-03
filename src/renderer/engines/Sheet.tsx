import { type ReactNode, type RefObject, useEffect, useRef } from 'react';

// The frame the engine sheets share, over a tool's page or Settings: the
// dimmed backdrop, the panel with its title, its body and its row of
// buttons, and how it behaves. Esc and a click beside it close it (unless
// `held`), Tab stays inside it, and the focus goes back where it was once
// it closes.

export function Sheet({
  titleId,
  title,
  held = false,
  onClose,
  panel,
  children,
  footer,
}: {
  /** The title's id, which names the dialog. */
  titleId: string;
  title: string;
  /** While true, a click beside it doesn't close it (Esc still does, as
   *  Cancel). */
  held?: boolean;
  /** Closes it, as Cancel. */
  onClose: () => void;
  /** The panel, for the focus to be put inside it. */
  panel?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  footer: ReactNode;
}) {
  const own = useRef<HTMLDivElement>(null);
  const dialog = panel ?? own;
  const close = useRef(onClose);
  close.current = onClose;

  // The focus goes back where it was once the sheet closes.
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  // Esc is Cancel, and closes only the sheet, not Settings under it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      close.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-8 py-10"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !held) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        // Tab stays inside the sheet while it shows.
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const stops = [
            ...event.currentTarget.querySelectorAll<HTMLElement>(
              'button, a[href], input',
            ),
          ];
          if (stops.length === 0) return;
          const at = stops.indexOf(document.activeElement as HTMLElement);
          const to = event.shiftKey
            ? at <= 0
              ? stops.length - 1
              : at - 1
            : at === stops.length - 1
              ? 0
              : at + 1;
          event.preventDefault();
          stops[to].focus();
        }}
        className="flex max-h-full w-full max-w-160 flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-popup backdrop-blur-2xl"
      >
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-7 pt-6 pb-4">
          <h2 id={titleId} className="text-[16px] leading-snug font-semibold">
            {title}
          </h2>
          {children}
        </div>
        <div className="flex items-center gap-2 border-t border-rule px-7 py-3.5">
          {footer}
        </div>
      </div>
    </div>
  );
}

/** A sheet's Cancel. */
export const cancelButton =
  'h-7.5 shrink-0 cursor-pointer rounded-lg bg-group px-3.5 text-[13px] font-medium hover:bg-field';
