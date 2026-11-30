// When a tool's page runs it from the keyboard: ⌘↵ from anywhere on it, and
// ↵ on its button, which takes the focus when the page opens with all it
// needs. Plain logic, no React, so the unit tests load it.
import { type Options, type SettingValue, inBar } from '../../shared/tools';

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
