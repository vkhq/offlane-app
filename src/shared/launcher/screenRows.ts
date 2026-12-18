// The rows the launcher's starting row is chosen from, and where ↑ leaves
// the list. The row selected to begin with is the core's choice
// (firstSelected), the same rule the native launcher keeps: with nothing
// typed and nothing held, only a row that opens or shows something, by the
// mark the core gives every command, or none. No Electron, Node or React
// imports, so the launcher page and the unit tests load it.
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
