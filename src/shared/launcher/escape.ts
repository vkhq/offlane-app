// What Esc and ⌫ do in the launcher, as decisions apart from the page, so
// the order can be tested. No Electron, Node or React imports.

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
