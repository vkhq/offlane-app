// Whose Space is it: the focused control's, or the film's (or the canvas's)?
// Space is listened for on the whole window by what plays and what pans, and
// each asks here first, so they never take it from a control.
import type { KeyboardEvent } from 'react';

/** What answers Space itself, or keeps it from the page, when it has the
 *  focus. A dialog is one too: what is behind it doesn't hear its keys. */
const USES_SPACE = [
  'input',
  'textarea',
  'select',
  'button',
  'summary',
  'a',
  '[contenteditable]:not([contenteditable="false"])',
  ...[
    'button',
    'link',
    'tab',
    'checkbox',
    'radio',
    'switch',
    'slider',
    'spinbutton',
    'textbox',
    'searchbox',
    'combobox',
    'listbox',
    'option',
    'menu',
    'menubar',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'treeitem',
    'dialog',
    'alertdialog',
  ].map((role) => `[role="${role}"]`),
].join(', ');

/**
 * Whether Space pressed with the focus on `target` is that control's own.
 * A player drawn over the page gives itself as `within`: only what is
 * inside it counts then, not the player's own frame, nor a control left
 * with the focus on the page behind.
 */
export function takesSpace(
  target: EventTarget | null,
  within?: Element | null,
): boolean {
  // The window or the document itself, which have no `closest`, is nothing.
  const control = (target as Partial<Element> | null)?.closest?.(USES_SPACE);
  if (!control) return false;
  return !within || (control !== within && within.contains(control));
}

/**
 * What a film's own bar or playhead does with its keys: a slider keeps
 * Space from the page, so it plays and pauses the film itself.
 */
export const playsOnSpace =
  (toggle: () => void) => (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== ' ') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    if (!event.repeat) toggle();
  };
