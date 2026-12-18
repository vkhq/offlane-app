// The rows the launcher's starting row is chosen from, and where ↑ leaves
// the list. The row selected to begin with is the core's choice
// (firstSelected), the same rule the native launcher keeps: with nothing
// typed and nothing held, only a row that opens or shows something, by the
// mark the core gives every command, or none. No Electron, Node or React
// imports, so the launcher page and the unit tests load it.
import { firstSelected } from 'offlane-core/shared/launcher/finished';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

/**
 * The rows as the core is given them to choose the starting row from: an
 * ended run counts as already seen, so it doesn't take the selection, once
 * a key has been pressed this show (`pressed`), or when ↵ on it would do
 * something other than open or show what it made. The core lets any run
 * not yet seen take it, but one that failed tries again with ↵, and a
 * stray ↵ on the empty launcher must never run anything.
 */
export function startingRows(
  rows: readonly LauncherItem[],
  pressed: boolean,
): readonly LauncherItem[] {
  return rows.map((item) =>
    item.source === 'run' &&
    item.fresh &&
    (pressed || (item.actions[0] !== 'open' && item.actions[0] !== 'reveal'))
      ? { ...item, fresh: undefined }
      : item,
  );
}

/**
 * The row selected now, and so the one ↵ runs, by its place in `rows`, or
 * -1 for none. A row the person chose (`chosen`: with the arrows, a click,
 * or a place kept after a re-rank) is run whatever it does, a capture as
 * any other. With none chosen, the core's choice from the starting rows:
 * with something typed, or files held (`held`), the first row, a capture
 * as any other; only with nothing typed, or just after a run before a key
 * is pressed (`pressed`), is it kept to a row the core marks as safe.
 */
export function selectedRow({
  rows,
  query,
  chosen,
  pressed,
  held,
}: {
  rows: readonly LauncherItem[];
  query: string;
  chosen: number;
  pressed: boolean;
  held: boolean;
}): number {
  if (chosen !== -1) return chosen;
  return firstSelected(startingRows(rows, pressed), query, held);
}

/** What ↵ in the search field does: runs the row selected for the text
 *  the rows were drawn for, or first lists the rows for the text the field
 *  holds, where that differs, and runs the row selected among them. */
export type EnterStep = 'run' | 'list-first';

/**
 * What ↵ does, given the text in the search field as it is pressed
 * (`field`) and the text the rows were drawn for (`listed`). They differ
 * only where text reached the field without the page being told, as text
 * put in through accessibility can be: ↵ on the rows drawn for an empty
 * field would then run the empty launcher's starting row, not what the
 * person typed for. So the rows for the field's text are listed first.
 */
export const enterStep = (field: string, listed: string): EnterStep =>
  field === listed ? 'run' : 'list-first';

/**
 * Whether ↑ leaves the list from `selected`, for the search recalled or the
 * cards above it: from the first row; and with nothing typed, also from the
 * starting row (`start`) or from no row, as the rows above a starting row
 * further down are ones the launcher passed over.
 */
export function atListTop(
  selected: number,
  start: number,
  typed: boolean,
): boolean {
  if (selected === 0) return true;
  return !typed && (selected === -1 || selected === start);
}
