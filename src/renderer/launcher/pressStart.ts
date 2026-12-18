// Where a run of clicks began, for the whole launcher page: a run can begin
// on one part, such as a dialog's button, and end on another, a row under
// it once the dialog has closed. Rows and cells ask it before they act on
// a second click.
import { PressStart } from '../../shared/launcher/pressStart';

/** One for the page: the run of clicks is the page's, not a part's. */
export const pressStart = new PressStart<unknown>();

/** What the page's presses are heard on: the window. */
interface Presses {
  addEventListener(
    type: 'mousedown',
    listener: (event: { target: unknown; detail: number }) => void,
    capture: boolean,
  ): void;
  removeEventListener(
    type: 'mousedown',
    listener: (event: { target: unknown; detail: number }) => void,
    capture: boolean,
  ): void;
}

/** Notes where each run of clicks begins, before any part sees the press,
 *  so a part that stops it is still heard. Gives what stops listening. */
export function listenForPresses(on: Presses): () => void {
  const onDown = (event: { target: unknown; detail: number }) =>
    pressStart.down(event.target, event.detail);
  on.addEventListener('mousedown', onDown, true);
  return () => on.removeEventListener('mousedown', onDown, true);
}

/** Whether a click counting `count` on `row` is its own: a second click is
 *  only where the first press was. */
export const ownsClick = (
  row: { contains(node: never): boolean },
  count: number,
): boolean => pressStart.owns(count, (first) => row.contains(first as never));
