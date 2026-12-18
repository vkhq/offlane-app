// SPDX-License-Identifier: GPL-3.0-or-later
// Keeping Tab inside a modal dialog. A dialog that says it is modal holds
// the keyboard: Tab past its last control comes back to its first, and
// Shift-Tab before its first goes to its last. Focus that has fallen out of
// it, as it does when the control that had it goes away, comes back in at
// the first control Tab reaches, or the last for Shift-Tab.
//
// A modal dialog drawn inside another, such as Add an AI App inside
// Settings, holds the keyboard while it is open. The Offlane folder's
// screens are drawn outside Settings, over the whole window: they hold Tab
// themselves, and stop the press there, so Settings' own hold never hears
// it (see settings/folder/steps.ts).
//
// No React here, and only the parts of the page it uses, so it is tested
// without one.

/** What a control needs for Tab to land on it. */
export type Focusable = {
  focus(): void;
  /** Empty for one that isn't drawn, which Tab skips. */
  getClientRects(): { length: number };
};

/** Where controls are looked for. */
export type FocusRoot = {
  querySelectorAll(selector: string): ArrayLike<Focusable>;
};

/** Every control Tab can land on. A disabled one is left out, as is one
 *  taken out of the order. */
export const TABBABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** A dialog that holds the keyboard, as React writes it. */
export const MODAL = '[role="dialog"][aria-modal="true"]';

/**
 * Where Tab goes from `current` among `items`, in their order, or null
 * where it goes on to the next one by itself.
 */
export function tabTarget<T>(
  items: readonly T[],
  current: unknown,
  back: boolean,
): T | null {
  if (items.length === 0) return null;
  const first = items[0];
  const last = items[items.length - 1];
  const at = items.indexOf(current as T);
  if (at === -1) return back ? last : first;
  if (back && at === 0) return last;
  if (!back && at === items.length - 1) return first;
  return null;
}

/** The part of a key press this looks at. */
export type TabPress = {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  /** Set where another part of the page already handled the press. */
  defaultPrevented: boolean;
  preventDefault(): void;
};

/**
 * Keeps a Tab press inside `dialog`, or inside the last modal dialog open
 * within it. Answers whether it moved the focus itself. With nothing to
 * land on, the press is stopped, so the focus never leaves.
 */
export function holdTab(
  press: TabPress,
  dialog: FocusRoot,
  active: unknown,
): boolean {
  if (press.key !== 'Tab' || press.altKey || press.ctrlKey || press.metaKey) {
    return false;
  }
  // A sheet that holds Tab itself, such as Add an AI App inside Settings,
  // has moved the focus already: moving it again would skip a control.
  if (press.defaultPrevented) return false;
  const inner = Array.from(dialog.querySelectorAll(MODAL)) as unknown[];
  const root = (inner.at(-1) as FocusRoot | undefined) ?? dialog;
  const items = Array.from(root.querySelectorAll(TABBABLE)).filter(
    (item) => item.getClientRects().length > 0,
  );
  if (items.length === 0) {
    press.preventDefault();
    return false;
  }
  const target = tabTarget(items, active, press.shiftKey);
  if (target === null) return false;
  press.preventDefault();
  target.focus();
  return true;
}
