// When a tool's page runs it from the keyboard: ⌘↵ from anywhere on it, and
// ↵ on its button, which takes the focus when the page opens with all it
// needs. Plain logic, no React, so the unit tests load it.
import {
  type Options,
  type SettingValue,
  inBar,
} from 'offlane-core/shared/tools';

/** The hint on the button. */
export const RUN_SHORTCUT = '⌘↵';

/** What is known of a key press, from a KeyboardEvent. */
export interface KeyPress {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  /** Something on the page took it already: a field of its own that uses
   *  ⌘↵, say, which wins. */
  defaultPrevented: boolean;
}

/** What is over the page now: a dialog (Settings, the player), or a menu
 *  or list of choices. A field in an option's menu is none of these. */
export const OVERLAYS =
  '[aria-modal="true"], [role="menu"], [role="listbox"], [role="alertdialog"]';

/** Whether a key press is ⌘↵ for the page: pressed once, not held, with
 *  nothing over the page and nothing else having taken it. Whether the tool
 *  can run is its own to say. */
export const isRunKey = (press: KeyPress, overlay: boolean): boolean =>
  press.key === 'Enter' &&
  press.metaKey &&
  !press.ctrlKey &&
  !press.altKey &&
  !press.shiftKey &&
  !press.repeat &&
  !press.isComposing &&
  !press.defaultPrevented &&
  !overlay;

/** Options that must be chosen before a run: a file an option asks for
 *  (Replace Audio's new soundtrack), not yet picked. */
export function mustChoose<O extends Options>(
  options: O,
  values: Record<string, SettingValue>,
): boolean {
  return Object.entries(options).some(
    ([key, setting]) =>
      setting.kind === 'file' && inBar(options, key, values) && !values[key],
  );
}

/**
 * Whether the button takes the focus as the page opens, so ↵ runs it: it
 * was opened with its files (from the launcher), it can run as it is, and
 * nothing is to be chosen first. Not for a tool with an editor, which is
 * opened to set its options by hand.
 */
export const focusRunOnOpen = ({
  opened,
  ready,
  locked,
  blocked,
  editor,
  choose,
}: {
  opened: boolean;
  ready: boolean;
  locked: boolean;
  blocked: boolean;
  editor: boolean;
  choose: boolean;
}): boolean => opened && ready && !locked && !blocked && !editor && !choose;

/**
 * Where ← and → (and Home and End) move among an options bar's `count`
 * options from the one at `index`, round from either end, as a menu bar's
 * titles do; null for any other key.
 */
export function barStep(
  key: string,
  index: number,
  count: number,
): number | null {
  if (count <= 0 || index < 0) return null;
  switch (key) {
    case 'ArrowRight':
      return (index + 1) % count;
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * Whether the focus goes to the first result now: a run started here has
 * ended (`settled`), and the focus is nowhere (the button that started it
 * went once it ran), so it is never taken from where someone put it.
 */
export const focusResultNow = ({
  pending,
  settled,
  focusFree,
}: {
  pending: boolean;
  settled: boolean;
  focusFree: boolean;
}): boolean => pending && settled && focusFree;

/**
 * Whether the first result is brought into view now: a run started here
 * has ended (`settled`), whether it went well or not, so its card is seen
 * though it sits below the window, as a failed run's does under the form
 * left open. Wherever the focus is: only the scrolling is done.
 */
export const revealResultNow = ({
  pending,
  settled,
}: {
  pending: boolean;
  settled: boolean;
}): boolean => pending && settled;

/** A result's whole card on a page's results (see Results.tsx): what is
 *  brought into view once a run ends, its heading and message with it,
 *  not the pill above it. */
export const RESULT_CARD = '[data-result]';

/**
 * Brings the first result card under `root` into view on its page's
 * `canvas`, as far as it must to be whole, or from its top if it is taller
 * than the window. The canvas moves its own camera, so nothing else that
 * scrolls (the sidebar) moves with it. Whether there was a card to show.
 */
export function revealResult<E>(
  root: { querySelector(selector: string): E | null } | null,
  canvas: {
    reveal(element: E, place?: 'start' | 'end' | 'nearest'): void;
  } | null,
): boolean {
  const card = root?.querySelector(RESULT_CARD) ?? null;
  if (!card || !canvas) return false;
  canvas.reveal(card, 'nearest');
  return true;
}
