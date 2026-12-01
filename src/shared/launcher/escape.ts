// What Esc, ⌫ and ⇥ do in the launcher, as decisions apart from the page,
// so the order can be tested. No Electron, Node or React imports.
import type { LauncherItem } from './types';

/** One rung of what Esc steps back through. */
export type EscapeStep =
  | 'close-panel'
  | 'back'
  | 'to-field'
  | 'clear-text'
  | 'stop-adding'
  | 'let-go'
  | 'hide';

export interface EscapeState {
  /** The ⌘K panel is open. */
  panel: boolean;
  /** A view is open over the search. */
  view: boolean;
  /** The keys are on a job card's buttons. */
  inJobs: boolean;
  /** What is typed in the search field. */
  text: string;
  /** Something is held. */
  held: boolean;
  /** Files are being searched for, to add to those held. */
  adding?: boolean;
}

/**
 * What one Esc does: it closes the ⌘K panel, goes back from a view, brings
 * the keys back from the job cards, clears what is typed, stops adding
 * files, lets go of what is held, and only then hides the launcher. Each
 * press takes one step.
 */
export function escapeStep(state: EscapeState): EscapeStep {
  if (state.panel) return 'close-panel';
  if (state.view) return 'back';
  if (state.inJobs) return 'to-field';
  if (state.text !== '') return 'clear-text';
  if (state.adding) return 'stop-adding';
  if (state.held) return 'let-go';
  return 'hide';
}

/**
 * What ⌫ does with nothing typed: takes off the file added last (which,
 * of one, lets go). Not when it is held down, as it is to clear the text:
 * that never lets go of anything.
 */
export function backspaceStep({
  text,
  held,
  repeat,
}: {
  text: string;
  held: boolean;
  repeat: boolean;
}): 'drop-last' | null {
  return text === '' && held && !repeat ? 'drop-last' : null;
}

/** Whether a row stands for a file that ⇥ can hold: a file found, or one
 *  Offlane made. */
export const holdsFile = (item: LauncherItem | undefined) =>
  item !== undefined && (item.source === 'file' || item.source === 'output');

/**
 * What ⇥ does in the search field. It fills in what a quicklink takes, and
 * holds a file or an output; otherwise it goes to the job cards, if there
 * are any, or does nothing, the keys staying in the field. ⇧⇥ lets go of
 * what is held.
 */
export function tabStep({
  shift,
  item,
  held,
  jobs,
  ticked = 0,
}: {
  shift: boolean;
  /** The selected row. */
  item: LauncherItem | undefined;
  held: boolean;
  /** There are job cards to go to. */
  jobs: boolean;
  /** How many file rows are chosen (⇧↓, ⌘-click): ⇥ holds them all. */
  ticked?: number;
}): 'fill' | 'hold' | 'jobs' | 'let-go' | 'stay' {
  if (shift) return held ? 'let-go' : 'stay';
  if (ticked) return 'hold';
  if (item?.actions.includes('fill')) return 'fill';
  if (holdsFile(item)) return 'hold';
  return jobs ? 'jobs' : 'stay';
}

/**
 * The text in the field once ⇧⇥ has let go: the search it was held from,
 * unless something has been typed since, which stays. Whatever is in the
 * field is never lost.
 */
export const textAfterLetGo = (typed: string, before: string) =>
  typed.trim() ? typed : before;
