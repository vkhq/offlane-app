// Whose Space is it: the focused control's, or the film's (or the canvas's)?
// Space is listened for on the whole window by what plays and what pans, and
// each asks here first, so they never take it from a control.
import type { KeyboardEvent } from 'react';

const roles = (...names: string[]) =>
  names.map((role) => `[role="${role}"]`).join(', ');

/** What has Space whenever it has the focus, however it came: what is typed
 *  into or set, and a real button, which the browser presses for Space
 *  after a click too. A dialog or an open menu keeps its keys from the page
 *  behind it. */
const ALWAYS = [
  'input, textarea, select, button, a',
  '[contenteditable]:not([contenteditable="false"])',
  roles('textbox', 'searchbox', 'combobox', 'spinbutton'),
  roles('slider', 'checkbox', 'switch'),
  roles('menu', 'listbox', 'dialog', 'alertdialog'),
].join(', ');

/** What has it only where the keyboard brought the focus: Space after a
 *  click on a tab plays the film just opened. */
const BY_KEYBOARD = [
  'summary',
  roles('button', 'link', 'tab', 'radio', 'option', 'treeitem'),
  roles('menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio'),
].join(', ');

/** What has the focus, where the mouse was used last rather than the
 *  keyboard: by a click on it, or on something that takes no focus. */
let clicked: EventTarget | null = null;

/**
 * Notes how the focus comes to what has it, on `page`, until what it gives
 * back is called. Asking for `:focus-visible` as Space is pressed is too
 * late: any key makes the browser show the focus before the page hears it,
 * so it is asked as the focus arrives.
 */
export function watchFocus(page: Window) {
  /** What had been clicked as the window was left: coming back to it gives
   *  the focus back, which is no use of the keyboard. */
  let left: EventTarget | null = null;
  /** The mouse was last used on something else than what has the focus. */
  let elsewhere = false;
  const onFocus = (event: FocusEvent) => {
    const target = event.target as Element;
    const back = target === left;
    left = null;
    if (back) return;
    elsewhere = false;
    clicked = target.matches(':focus-visible') ? null : target;
  };
  const onPress = (event: PointerEvent) => {
    // A click that moves no focus, as one on a tab in the tab bar doesn't,
    // leaves it with what the keyboard had reached before: the person has
    // gone on to the mouse all the same. Where it moves, onFocus is next.
    const focused = page.document.activeElement;
    clicked = focused;
    elsewhere = !focused?.contains(event.target as Node);
  };
  const onKey = (event: globalThis.KeyboardEvent) => {
    // A shortcut, such as the one for the next tab, isn't moving about.
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // An arrow after a click on something else moves the film's playhead,
    // not what the keyboard had reached before the click.
    if (event.key === 'Tab') clicked = null;
    else if (event.key.startsWith('Arrow') && !elsewhere) clicked = null;
  };
  const onLeave = () => {
    left = clicked;
  };
  page.addEventListener('focusin', onFocus, true);
  page.addEventListener('pointerdown', onPress, true);
  page.addEventListener('keydown', onKey, true);
  page.addEventListener('blur', onLeave);
  return () => {
    clicked = null;
    page.removeEventListener('focusin', onFocus, true);
    page.removeEventListener('pointerdown', onPress, true);
    page.removeEventListener('keydown', onKey, true);
    page.removeEventListener('blur', onLeave);
  };
}

/** Whether `target`, which has the focus, isn't there by the keyboard. */
export const onlyClicked = (target: EventTarget | null) =>
  target !== null && target === clicked;

/**
 * Whether Space pressed with the focus on `target` is that control's own.
 * A player drawn over the page gives itself as `within`: only what is
 * inside it counts then, not the player's own frame, nor a control left
 * with the focus on the page behind. Needs watchFocus to tell a click.
 */
export function takesSpace(
  target: EventTarget | null,
  within?: Element | null,
): boolean {
  // The window or the document itself, which have no `closest`, is nothing.
  const element = target as Partial<Element> | null;
  const has = (controls: string) => {
    const control = element?.closest?.(controls);
    if (!control) return false;
    return !within || (control !== within && within.contains(control));
  };
  return has(ALWAYS) || (!onlyClicked(target) && has(BY_KEYBOARD));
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
