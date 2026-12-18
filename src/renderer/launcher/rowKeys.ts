// The keys around a click on a row or a cell that drags out. Pressing on it
// can't be cancelled without stopping the drag, so the search field loses
// the keys for a moment; they are given back once the click is done, so
// that typing goes on and ↵ runs the row clicked.

/** The element that has the keys, if any has. */
export const focusedElement = () =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;

/** Gives the keys back to what had them when a row was pressed, and
 *  forgets it. Nothing was kept for a press that was cancelled. */
export function giveKeysBack(keys: { current: HTMLElement | null }) {
  const had = keys.current;
  keys.current = null;
  if (had && had.isConnected && had !== document.activeElement) had.focus();
}

/**
 * Hands a key pressed on a row's button to the search field: the field
 * takes the keys again, and is sent the key as it was pressed, so it does
 * with it what it does with any key. A key it leaves alone goes on as
 * pressed, now in the field: a letter is typed there. One it handles is
 * kept from doing anything else. Gives whether the field handled it.
 */
export function passKey(event: KeyboardEvent, field: HTMLElement): boolean {
  field.focus();
  const handled = !field.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: event.key,
      code: event.code,
      location: event.location,
      repeat: event.repeat,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
  if (handled) event.preventDefault();
  return handled;
}

/** Where the keys go from a row's button: what had them before it, or
 *  else the search field that drives the list, found by the list's id.
 *  Forgets what was kept. */
export function keysOwner(
  keys: { current: HTMLElement | null },
  list: string,
): HTMLElement | null {
  const had = keys.current;
  keys.current = null;
  if (had?.isConnected) return had;
  return document.querySelector<HTMLElement>(`[aria-controls="${list}"]`);
}
