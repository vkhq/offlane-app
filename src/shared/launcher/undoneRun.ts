// SPDX-License-Identifier: GPL-3.0-or-later
// A run undone with ⌘Z, as the launcher's cards show it. The core moves
// what the run saved to the Trash and drops its card, and answers what it
// did in a line ("Moved 1 file to the Trash"); the card would just vanish,
// and an older one show in its place. So the page keeps the run's card,
// saying what Undo did in the words a capture's card uses for the same
// thing ("Undone: moved to the Trash"), with the file's name where the run
// saved one, until it is dismissed or the panel hides. A few are kept, so a
// second ⌘Z doesn't take the first one's card away.
//
// Pure: no Electron, Node or React here.
import { CARD_WORDS } from 'offlane-core/shared/capture/card';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { UNDO_KEY_MS, type UndoNext } from 'offlane-core/shared/launcher/undo';
import { savedName } from './cardDetail';
import type { FooterNote } from './footerNote';
import { NOTHING_TO_UNDO } from './undoNext';

/** A run's card as the launcher draws it: the core's, or the one the page
 *  keeps for a run ⌘Z undid, which says so (`undone`). */
export type RunCard = QuickJob & { undone?: true };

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

/** The core's own words for what Undo did to a run: "Moved 2 files to the
 *  Trash", with "Left 1 file changed since" where some were kept. */
const MOVED =
  /^Moved (\d+) files? to the Trash(?:\. Left (\d+) files? changed since)?$/;

/** The core's own words for Undo refusing a run: nothing to undo, or
 *  every file left as it changed since or wasn't the run's. */
const REFUSED = /^(?:Nothing to undo|Left \d+ files?: .+)$/;

/**
 * The footer's note of what ⌘Z answered. Where Undo refused, or didn't do
 * all it was asked, as "Nothing to undo", "Left 1 file: changed since, or
 * not the run’s" or "Moved 1 file to the Trash. Left 1 file changed
 * since", the note says why, and takes reading: the core answers ⌘Z with
 * words alone, so the page marks it so, and it stays as long as See Why's
 * reason. Anything done whole is a short note: files moved to the Trash,
 * a row brought back ("Shown again"), or what Quick Add added taken back.
 */
export function undoNoteOf(said: string): FooterNote {
  const text = said.trim();
  const refused = REFUSED.test(text) || MOVED.exec(text)?.[2] !== undefined;
  return refused ? { text: said, slow: true } : { text: said };
}

/**
 * What an undone run's card says, from the line the core answered ⌘Z
 * with: "Undone: moved to the Trash", as a capture's card says it. Where
 * the run saved one file and its note names it, the name is said too, as
 * several cards of one tool's runs would otherwise read alike: "Undone:
 * clip muted.mov moved to the Trash". Null for any other answer: nothing
 * undone, a row brought back, or something else Undo did.
 */
export function undoneLine(said: string, run?: QuickJob): string | null {
  const found = MOVED.exec(said.trim());
  if (!found) return null;
  const moved = Number(found[1]);
  const left = found[2] === undefined ? 0 : Number(found[2]);
  if (moved === 0) return null;
  const name =
    moved === 1 && left === 0 && run?.made === 1 ? savedName(run.detail) : null;
  return name === null
    ? CARD_WORDS.undone(moved, left)
    : `Undone: ${name} moved to the Trash`;
}

/** A run's card once ⌘Z has undone it: its title, and what Undo did in
 *  place of what it saved. It made nothing now, so it offers only
 *  Dismiss. */
export function undoneCard(job: QuickJob, line: string): RunCard {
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
    undone: true,
  };
}

/** How many undone runs' cards are kept: enough to see what a few ⌘Z in
 *  a row did, few enough not to push the runs under way out of sight. */
export const UNDONE_KEPT = 3;

/** The undone runs' cards once another is undone: it first, any older card
 *  of the same run's gone, and the oldest past UNDONE_KEPT let go. */
export function keptUndone(
  undone: readonly RunCard[],
  card: RunCard,
): RunCard[] {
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
  undone: readonly RunCard[],
  run: QuickJob | undefined,
  said: string,
  sameShow: boolean,
): readonly RunCard[] {
  const line = run && sameShow ? undoneLine(said, run) : null;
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

/** The run a press of ⌘Z is for, as the core will pick it, leaving out
 *  the runs ⌘Z was pressed for already. The core drops an undone run's
 *  card before Undo answers, and the page lists it until it hears so: a
 *  second ⌘Z in between is for the run before it, as the core takes it,
 *  and not for the one just undone. */
export function runToUndo(
  jobs: readonly QuickJob[],
  pressedFor: readonly string[],
  now: number,
  next: UndoNext = NOTHING_TO_UNDO,
): QuickJob | undefined {
  // The core takes back a hide or a Quick Add before any run, so a press
  // while it says one of those is for that, not for the run: taken for the
  // run, the run would no longer be offered once the core names it.
  if (next.what !== null && next.what !== 'run' && now <= next.until) {
    return undefined;
  }
  return undoableRun(notUndone(jobs, pressedFor), now)?.job;
}

/** The runs ⌘Z was pressed for, once Undo for `runId` failed: it undid
 *  nothing, so the run is no longer taken as pressed for, and its card may
 *  say ⌘Z undoes it again while the core still says so. */
export function pressFailed(
  pressedFor: readonly string[],
  runId: string,
): string[] {
  return pressedFor.filter((id) => id !== runId);
}

/** The cards to draw: the core's, with the undone runs' on top, newest
 *  first, in place of any card of the core's for the same runs. */
export function withUndone(
  jobs: readonly QuickJob[],
  undone: readonly RunCard[],
): RunCard[] {
  return [
    ...undone,
    ...notUndone(
      jobs,
      undone.map(({ id }) => id),
    ),
  ];
}
