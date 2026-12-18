// What a click on a row of the launcher's results, or a cell of its grids,
// does. The pointer resting on a row does nothing: the selection stays
// where the keys or a click left it. A click selects, as the arrow keys
// would, and a double click does what ↵ does, once; so does a press that
// no pointer made, such as VoiceOver's or another app's through
// accessibility.
// No Electron, Node or React imports, so the page and the unit tests load it.

/** What a click does: tick a file, select the row, run it, or nothing. */
export type RowPress = 'tick' | 'select' | 'run' | 'none';

/** A click as the page sees it: which click of a run of them it is (the
 *  event's `detail`, which is 0 for a press no pointer made), whether ⌘
 *  was held, and whether a pointer made it, where that is known. */
export interface Press {
  count: number;
  command: boolean;
  /** False for a press no pointer made, whatever it counts: through
   *  accessibility, or a key on the row's button. Left out, a press that
   *  counts no click is taken as one no pointer made. */
  pointer?: boolean;
}

/** Whether a click was made with a pointer, from the event and the press
 *  before it. A press through accessibility (VoiceOver's, or another app's)
 *  is sent as a whole mouse click: a press, a release and a click that
 *  names the mouse and counts one click, just as a real one does. Only its
 *  press tells it apart: a real press counts its click, as the click after
 *  it does, and one sent by accessibility counts none. A click with no
 *  press seen before it names the kind of pointer that made it, or none for
 *  one made without (with a key, or by the page); where it doesn't say, it
 *  is taken by its count, as a press no pointer made counts no click. */
export const byPointer = (click: {
  detail: number;
  pointerType?: string;
  /** The count of the press this click ends, where one was seen. */
  pressed?: number | null;
}): boolean => {
  if (click.pressed === 0) return false;
  return click.pointerType === undefined
    ? click.detail > 0
    : click.pointerType !== '';
};

/**
 * What a click on a row does. The first click of a double click selects and
 * the second runs, so the row runs once, never once per click as well; a
 * third click in a row does nothing, so a row that asks before it runs, or
 * that starts a tool, still runs only once. A press counted as no click at
 * all was made through accessibility (pressing the row, or its text, with
 * VoiceOver or from another app), which has no double press: it runs the
 * row pressed, whatever the row does, as ↵ on it would; so does a press
 * that a pointer didn't make, whatever it counts. ⌘-click ticks a
 * file to hold several together, and ⌘ with a double click, or with a
 * press that is no click, adds nothing to that.
 */
export function rowPress(
  { count, command, pointer = count > 0 }: Press,
  tickable: boolean,
): RowPress {
  if (command) {
    if (count !== 1) return 'none';
    return tickable ? 'tick' : 'select';
  }
  if (!pointer) return 'run';
  if (count === 1) return 'select';
  if (count === 0 || count === 2) return 'run';
  return 'none';
}

/**
 * Whether pressing on a row keeps the keys where they are by cancelling the
 * press, so typing goes on in the search field at once. A row that can be
 * dragged out can't be cancelled, as that would stop the drag from
 * starting; it gives the keys back after the click instead.
 */
export const keepsKeysOnPress = (dragsOut: boolean) => !dragsOut;

/** A key as the page sees it: which key, and the keys held with it. */
export interface Key {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * What a key pressed on a row's button does. The button has the keys only
 * once accessibility has moved them there (VoiceOver reading through the
 * rows), so ↵ or Space alone runs the row the person chose that way. Any
 * other key is the search field's, as it would be had the keys never left
 * it: typing goes on, and ↑, ↓, ⇥ and ⌘-numbers do what they do there.
 */
export function buttonKey({
  key,
  metaKey,
  ctrlKey,
  altKey,
  shiftKey,
}: Key): 'run' | 'field' {
  const alone = !metaKey && !ctrlKey && !altKey && !shiftKey;
  return alone && (key === 'Enter' || key === ' ') ? 'run' : 'field';
}
