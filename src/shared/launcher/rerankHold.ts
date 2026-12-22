// Where the launcher's list stays after something re-ranks it without
// closing the panel (Reset Ranking, Pin, Unpin, Hide from Launcher, and ⌘Z
// after a hide): the selection keeps its place in the list rather than
// following the item to its new one, and the list keeps its scroll, so what
// the person was looking at stays where it was. No Electron, Node or React
// imports, so the launcher page and the unit tests load it.
import type { ActionId, RunResult } from 'offlane-core/shared/launcher/types';

/** The actions that change the order of the main results and leave the
 *  panel open, as main answers them. */
export const RERANKS: readonly ActionId[] = [
  'reset-ranking',
  'pin',
  'unpin',
  'hide-item',
];

/** Where the list was when the re-rank was asked for: the selected row's
 *  place, and for what was typed, so that a new search lets it go. */
export interface HeldPlace {
  index: number;
  query: string;
}

/** Whether main's answer to `action` re-ranks the list in place: it was
 *  done, it neither hides the panel, opens a view nor asks again first. */
export const holdsPlace = (action: ActionId, result: RunResult): boolean =>
  RERANKS.includes(action) &&
  result.kind === 'done' &&
  !result.hide &&
  !result.thenHide &&
  !result.confirm &&
  !result.pop &&
  !result.job;

/** The place kept for a re-rank asked for with `index` selected and
 *  `query` typed. Null with nothing typed: the selection is then chosen
 *  afresh, as when the panel shows (the core's firstSelected), so a
 *  command that acts at once never comes to sit where a safe row was. */
export const rerankPlace = (index: number, query: string): HeldPlace | null =>
  query.trim() === '' ? null : { index, query };

/** The row selected after the re-rank: the one now at the same place, or
 *  the last when the list is shorter; -1 when nothing is listed. */
export const holdAfterRerank = (
  prevIndex: number,
  newRows: readonly unknown[],
): number =>
  newRows.length === 0
    ? -1
    : Math.min(Math.max(prevIndex, 0), newRows.length - 1);

/** The scroll kept for the re-ranked list: as it was, but never past the
 *  end of a list that got shorter. */
export const keptScroll = (
  top: number,
  scrollHeight: number,
  clientHeight: number,
): number => Math.max(0, Math.min(top, scrollHeight - clientHeight));

/**
 * Whether the list keeps its place, as after any re-rank, once ⌘Z has
 * answered: only with something typed, where ⌘Z brought back a row just
 * hidden and the list was ranked again. With nothing typed the selection
 * is left on the item the person had it on, by its id: the row kept for a
 * run undone has its run's id, a result ⌘Z came too late for is still
 * listed, and any other row is where it was. Let go of, it would land on
 * the first row ↵ opens, which the person never chose.
 */
export const undoHoldsPlace = (query: string): boolean => query.trim() !== '';

/**
 * Whether no row is selected for now, as the list is drawn between ⌘Z and
 * Undo's answer: the core drops the run's row before Undo answers, and the
 * row kept in its place comes with the answer. A selection that was on
 * that row (`selectedId`, the row Undo is awaited for being `awaited`)
 * finds it gone (`chosen` is -1) and waits for it, on no row, rather than
 * moving to a row ↵ opens for the moment between the two.
 */
export const awaitsUndone = (
  selectedId: string | null,
  awaited: string | null,
  chosen: number,
): boolean => chosen === -1 && awaited !== null && selectedId === awaited;
