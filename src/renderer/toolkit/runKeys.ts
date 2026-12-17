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
 * Whether a run started here has stopped waiting to move the focus: once
 * it has ended, whether or not the focus was free to move then. A wait
 * kept past its run would take the focus later, from an older card, the
 * next time it is free.
 */
export const resultFocusSpent = ({
  pending,
  settled,
}: {
  pending: boolean;
  settled: boolean;
}): boolean => pending && settled;

/**
 * Where in the first result the focus goes once a run ends, the first
 * found: its Play, else its own action (Show in Finder, Copy), else another
 * of its buttons. Never its menu (…), nor what the page adds to it (Make
 * Searchable PDF): a failed run's card has only those, and then the focus
 * goes back where it was (see focusBackTo).
 */
export const RESULT_FOCUS: readonly string[] = [
  'button[aria-label="Play"]',
  '[data-result-action]:not(:disabled)',
  'button:not([tabindex="-1"]):not(:disabled):not([data-result-menu]):not([data-result-help])',
];

/** What focusBackTo is given of an element: a DOM Element is one. */
export interface Focusable {
  isConnected: boolean;
  matches: (selector: string) => boolean;
}

/**
 * Where the focus goes back to once a run ends with nothing on its result
 * to take it: `from`, where it was as the run started, while it is still
 * there and can take it. The run button is drawn anew once a failed run
 * leaves the form open, so the focus goes to the new one (`runButton`).
 * Null when it was nowhere, or where it was is gone.
 */
export function focusBackTo<T extends Focusable>(
  from: T | null,
  runButton: T | null,
): T | null {
  if (!from) return null;
  if (from.isConnected && !from.matches(':disabled')) return from;
  return from.matches('[data-run-button]') ? runButton : null;
}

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
