// When a workflow step started from What's Next? (⌘↵, Run Now) runs: once
// its form is there and what its tool knows of its inputs is known, and
// never while that holds it. Plain logic, so the unit tests load it;
// StepCard.tsx uses it.

/** What a step's tool knows of the inputs it will run on themselves (see
 *  StandardTool.useHeld and useLeftOut). */
export type StepHold = {
  /** Why it is held; null when it isn't, undefined while not yet known. */
  held: string | null | undefined;
  /** The inputs its run leaves out, as refKey names them. */
  leftOut: readonly string[];
};

/**
 * What a step asked to run at once does now: `wait` until it can be
 * started and what holds it is known (`hold`, null until its tool has
 * said); then `start` it, or `drop` the ask while it is held, so it isn't
 * started later should what holds it change. Nothing asked is `wait`.
 */
export function autorunNow({
  asked,
  ready,
  hold,
}: {
  /** It was asked to run at once, and hasn't been started. */
  asked: boolean;
  /** Its form is there, so it can be started. */
  ready: boolean;
  hold: StepHold | null;
}): 'wait' | 'start' | 'drop' {
  if (!asked || !ready || !hold || hold.held === undefined) return 'wait';
  return hold.held ? 'drop' : 'start';
}
