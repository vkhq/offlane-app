// SPDX-License-Identifier: GPL-3.0-or-later
// A run undone with ⌘Z, as the launcher's cards show it. The core moves
// what the run saved to the Trash and drops its card, and answers what it
// did in a line ("Moved 1 file to the Trash"); the card would just vanish,
// and an older one show in its place. So the page keeps the run's card,
// saying what Undo did in the words a capture's card uses for the same
// thing ("Undone: moved to the Trash"), until it is dismissed or the panel
// hides. A few are kept, so a second ⌘Z doesn't take the first one's card
// away. Before that, the card of the run ⌘Z would undo says so, exactly
// while it would: one function (whoseUndo) decides both what ⌘Z does and
// whether the card says so.
//
// Pure: no Electron, Node or React here.
import { CARD_WORDS } from 'offlane-core/shared/capture/card';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { UNDO_KEY_MS } from 'offlane-core/shared/launcher/undo';
import { undoKeyIsLaunchers } from './undoKey';

/** What the card of the run ⌘Z undoes says, while it does. */
export const UNDO_HINT = '⌘Z to undo';

/** The run ⌘Z undoes at `now`, as the core picks it: the one that ended
 *  last, while it ended no more than UNDO_KEY_MS before. Null where that
 *  run saved nothing, as there is then nothing to undo. */
export function undoableRun(
  jobs: readonly QuickJob[],
  now: number,
): { job: QuickJob; until: number } | null {
  let newest: QuickJob | null = null;
  for (const job of jobs) {
    if (job.state === 'running' || job.endedAt === undefined) continue;
    if (!newest || job.endedAt > (newest.endedAt ?? 0)) newest = job;
  }
  if (!newest || newest.endedAt === undefined) return null;
  if (newest.state !== 'done' || newest.made === 0) return null;
  const until = newest.endedAt + UNDO_KEY_MS;
  return now <= until ? { job: newest, until } : null;
}

/** What the launcher knows of what came lately, besides the runs: what is
 *  typed, and when it was typed or a row was hidden. */
export interface UndoMarks {
  /** Whether anything is typed in the search field. */
  typed: boolean;
  /** When the field's text was last changed by typing; 0 for never. */
  editedAt: number;
  /** When a row was last hidden or disabled from the ⌘K menu this show,
   *  or null for never. */
  hiddenAt: number | null;
}

/** Nothing typed and nothing hidden. */
export const NO_UNDO_MARKS: UndoMarks = {
  typed: false,
  editedAt: 0,
  hiddenAt: null,
};

/** Whose ⌘Z it is at `now`: the run's, which it undoes; else the
 *  launcher's (a row hidden is brought back, or the core says there is
 *  nothing to undo); else the search field's. And when that may next
 *  change as time passes alone, or null if it won't. */
export type WhoseUndo = {
  is: 'run' | 'launcher' | 'field';
  /** The run ⌘Z undoes, where it is the run's. */
  job: QuickJob | null;
  changesAt: number | null;
};

/**
 * ⌘Z undoes whatever happened last. A run that ended after the last
 * keystroke and after the last row hidden is undone by it, for its
 * UNDO_KEY_MS; typing or a hide after the run ended takes ⌘Z, as before
 * (undoKeyIsLaunchers). But the core brings back a row hidden before it
 * looks at runs, while that hide is still in its UNDO_KEY_MS: so long, a
 * run that ended after it isn't what ⌘Z undoes, and its card doesn't say
 * so. `jobs` are the core's cards, less those already undone.
 */
export function whoseUndo(
  jobs: readonly QuickJob[],
  { typed, editedAt, hiddenAt }: UndoMarks,
  now: number,
): WhoseUndo {
  const run = undoableRun(jobs, now);
  const hideUntil = hiddenAt === null ? null : hiddenAt + UNDO_KEY_MS;
  const hidePending = hideUntil !== null && now <= hideUntil;
  // A hide still the core's to bring back takes ⌘Z, whether it came
  // before the run ended or after; one gone by can't have come after a
  // run still in its time.
  const runs =
    run !== null && (run.job.endedAt ?? 0) > editedAt && !hidePending;
  // The moments the answer may turn, by time alone.
  const after = [
    run?.until,
    hidePending ? hideUntil : undefined,
    editedAt + UNDO_KEY_MS,
  ]
    .filter((at): at is number => at !== undefined && at >= now)
    .map((at) => at + 1);
  const changesAt = after.length > 0 ? Math.min(...after) : null;
  if (runs) return { is: 'run', job: run.job, changesAt };
  const launchers = undoKeyIsLaunchers({
    typed,
    sinceEditMs: now - editedAt,
    sinceHideMs: hiddenAt === null ? null : now - hiddenAt,
  });
  return { is: launchers ? 'launcher' : 'field', job: null, changesAt };
}

/** The core's own words for what Undo did to a run: "Moved 2 files to the
 *  Trash", with "Left 1 file changed since" where some were kept. */
const MOVED =
  /^Moved (\d+) files? to the Trash(?:\. Left (\d+) files? changed since)?$/;

/** What an undone run's card says, from the line the core answered ⌘Z
 *  with: "Undone: moved to the Trash", as a capture's card says it. Null
 *  for any other answer: nothing undone, a row brought back, or something
 *  else Undo did. */
export function undoneLine(said: string): string | null {
  const found = MOVED.exec(said.trim());
  if (!found) return null;
  const moved = Number(found[1]);
  const left = found[2] === undefined ? 0 : Number(found[2]);
  return moved > 0 ? CARD_WORDS.undone(moved, left) : null;
}

/** A run's card once ⌘Z has undone it: its title, and what Undo did in
 *  place of what it saved. It made nothing now, so it offers only
 *  Dismiss. */
export function undoneCard(job: QuickJob, line: string): QuickJob {
  return {
    id: job.id,
    toolId: job.toolId,
    label: job.label,
    title: job.title,
    detail: line,
    state: 'done',
    progress: null,
    made: 0,
    ...(job.endedAt !== undefined && { endedAt: job.endedAt }),
  };
}

/** How many undone runs' cards are kept: enough to see what a few ⌘Z in
 *  a row did, few enough not to push the runs under way out of sight. */
export const UNDONE_KEPT = 3;

/** The undone runs' cards once another is undone: it first, any older card
 *  of the same run's gone, and the oldest past UNDONE_KEPT let go. */
export function keptUndone(
  undone: readonly QuickJob[],
  card: QuickJob,
): QuickJob[] {
  return [card, ...undone.filter(({ id }) => id !== card.id)].slice(
    0,
    UNDONE_KEPT,
  );
}

/** The undone runs' cards once ⌘Z has answered: the run it was pressed
 *  for keeps its card where the answer says Undo moved what it saved. A
 *  panel that hid while Undo was at work has forgotten its cards, so
 *  nothing is added then: the card would otherwise wait, out of date, for
 *  the next time the panel shows. */
export function undoneAfter(
  undone: readonly QuickJob[],
  run: QuickJob | undefined,
  said: string,
  sameShow: boolean,
): readonly QuickJob[] {
  const line = run && sameShow ? undoneLine(said) : null;
  return run && line ? keptUndone(undone, undoneCard(run, line)) : undone;
}

/** The core's cards without those of runs already undone, which the page
 *  draws itself: ⌘Z then undoes the run before them, as the core does. */
export function notUndone(
  jobs: readonly QuickJob[],
  undone: readonly string[],
): QuickJob[] {
  return jobs.filter(({ id }) => !undone.includes(id));
}

/** The cards to draw: the core's, with the undone runs' on top, newest
 *  first, in place of any card of the core's for the same runs. */
export function withUndone(
  jobs: readonly QuickJob[],
  undone: readonly QuickJob[],
): QuickJob[] {
  return [
    ...undone,
    ...notUndone(
      jobs,
      undone.map(({ id }) => id),
    ),
  ];
}
