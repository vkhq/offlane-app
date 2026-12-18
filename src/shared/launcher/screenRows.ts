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

/**
 * Whether ↑ in the empty search field may bring back the last search from
 * `selected`: only from the first row, or with no row selected at all.
 * From a starting row further down it moves up the list instead, so the
 * rows passed over above it, a run just finished among them, are reached
 * by the keys too; ↑ from the first row then brings the search back.
 */
export const recallsFrom = (selected: number): boolean => selected <= 0;

/**
 * The row ↑ or ↓ (`step`: -1 or 1) selects among `count` rows, or null where
 * the selection stays as it is. A row at a time goes round from one end to
 * the other, and with no row selected ↓ goes to the first and ↑ to the last.
 * But ↑ on the first row where it would bring back the last search
 * (`recalls`), when there is none, stays there: ↑ there is for the searches,
 * and sent round it would leave the person at the bottom of a long list.
 */
export function lineMoved({
  selected,
  step,
  count,
  recalls,
}: {
  selected: number;
  step: number;
  count: number;
  recalls: boolean;
}): number | null {
  if (count <= 0 || step === 0) return null;
  if (step < 0 && selected === 0 && recalls) return null;
  const from = selected < 0 && step < 0 ? count : selected;
  return (from + step + count) % count;
}
