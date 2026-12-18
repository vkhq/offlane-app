// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type FormEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { CircleAlert } from '../../components/icons';
import {
  bringFocusIn,
  clickFromPointer,
  dialogKeys,
  moreBelow,
  pressGuard,
} from './steps';
import { folderTrace } from './trace';

// The window each of the Offlane folder's screens is drawn in, and what they
// share: their buttons, their fields, and how they say what went wrong.

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const primaryButton =
  'h-7.5 shrink-0 rounded-lg bg-ink px-3.5 font-semibold text-canvas disabled:opacity-50';
export const quietButton =
  'h-7.5 shrink-0 rounded-lg bg-group px-3.5 font-medium disabled:opacity-50';
export const linkButton =
  'shrink-0 text-[13px] font-medium text-accent-text hover:underline disabled:opacity-50';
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

/**
 * A screen's guard on its buttons (see `pressGuard`): `press(action)` gives
 * a button what makes a press of it count, and `guard` lets the screen say
 * when it is covered by macOS's folder dialog. A click refused is stopped,
 * so a submit button sends nothing either.
 */
export function usePresses() {
  const [guard] = useState(pressGuard);
  useEffect(() => {
    guard.shown();
    return () => guard.hidden();
  }, [guard]);
  const press = (action: () => void) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) =>
      guard.down(event.currentTarget),
    onClick: (event: MouseEvent<HTMLElement>) => {
      const native = event.nativeEvent as { pointerType?: unknown };
      const fromPointer = clickFromPointer({
        detail: event.detail,
        pointerType: native.pointerType,
      });
      if (guard.counts(event.currentTarget, fromPointer)) {
        action();
        return;
      }
      event.preventDefault();
      folderTrace('press.ignored');
    },
  });
  return { guard, press };
}

/**
 * Keeps the focus inside the dialog: as it is first drawn, where its own
 * first focus didn't land, and each time the window comes back to the
 * front. A screen drawn as macOS's folder dialog closes is drawn while the
 * window isn't in front, so the focus it is given is lost, and Tab would
 * otherwise start from the page behind it.
 */
function useFocusInside(dialog: { current: HTMLElement | null }) {
  useEffect(() => {
    const bring = () => {
      const box = dialog.current;
      if (box) bringFocusIn(box, document.activeElement);
    };
    // Once now, and once more after the window has put back the focus it
    // had, which may be on a control that has gone.
    bring();
    let later: ReturnType<typeof setTimeout> | undefined;
    const onFront = () => {
      bring();
      clearTimeout(later);
      later = setTimeout(bring, 0);
    };
    window.addEventListener('focus', onFront);
    return () => {
      window.removeEventListener('focus', onFront);
      clearTimeout(later);
    };
  }, [dialog]);
}

/**
 * Whether more is below what the dialog's scrolling part shows, so its
 * edge can say so: macOS hides scroll bars until something scrolls.
 * Measured as it scrolls, as it changes size, and as its content changes.
 */
function useMoreBelow(part: { current: HTMLElement | null }) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const node = part.current;
    if (!node) return;
    const measure = () => setMore(moreBelow(node));
    measure();
    node.addEventListener('scroll', measure);
    const watch =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    watch?.observe(node);
    for (const child of Array.from(node.children ?? [])) {
      watch?.observe(child);
    }
    return () => {
      node.removeEventListener('scroll', measure);
      watch?.disconnect();
    };
  });
  return more;
}

/**
 * The window a step is drawn in, as the toolkits' first screen is. It is
 * drawn over the whole window, at the top of the page, never inside the
 * page that opened it: inside Settings, Settings' blurred panel would hold
 * a fixed layer to its own bounds and draw it beneath its own blur, where
 * it could be in the page and not be seen at all.
 */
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
  const scroller = useRef<HTMLDivElement | null>(null);
  useDialogKeys(box, onEscape);
  useFocusInside(box);
  const more = useMoreBelow(scroller);
  const Body = onSubmit ? 'form' : 'div';
  const layer = (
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
        <div className="relative flex min-h-0 flex-col">
          <div
            ref={scroller}
            className="flex min-h-0 flex-col gap-2 overflow-y-auto px-7 pt-7 pb-5"
          >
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
          {/* The scroll edge: more is below, and the part scrolls. */}
          {more && (
            <div
              aria-hidden
              data-scroll-edge
              className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-canvas"
            />
          )}
        </div>
        <div className="flex items-center gap-3 border-t border-rule px-7 py-4">
          {footer}
        </div>
      </Body>
    </div>
  );
  // Drawn as markup alone where there is no page, as tests draw it.
  return typeof document === 'undefined'
    ? layer
    : createPortal(layer, document.body);
}

/** What went wrong, said where the person is looking. */
export function Problem({ text, id }: { text: string; id?: string }) {
  if (!text) return null;
  return (
    <p id={id} role="alert" className="flex gap-1.5 text-xs text-brand-text">
      <CircleAlert size={13} className="mt-px shrink-0" />
      {text}
    </p>
  );
}
