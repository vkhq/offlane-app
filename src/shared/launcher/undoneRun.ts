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
import {
  type QuickJob,
  quickJobTitles,
} from 'offlane-core/shared/launcher/quickJobs';
import { runIdOf, runItemId } from 'offlane-core/shared/launcher/finished';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  UNDO_KEY_MS,
  type UndoNext,
  undoNote,
} from 'offlane-core/shared/launcher/undo';
import { savedName } from './cardDetail';
import { type FooterNote, saidAfresh } from './footerNote';
import { NOTHING_TO_UNDO } from './undoNext';

/** A run's card as the launcher draws it: the core's, or the one the page
 *  keeps for a run ⌘Z undid, which says so (`undone`). Such a card knows
 *  the core's cards that were older than its run as ⌘Z was pressed
 *  (`below`), so a run that started since is drawn above it. */
export type RunCard = QuickJob & {
  undone?: true;
  below?: readonly string[];
};

/** The core's cards older than the run `id`, as it lists them now, newest
 *  first: those after it. */
export function olderThan(
  jobs: readonly { id: string }[],
  id: string,
): string[] {
  const at = jobs.findIndex((job) => job.id === id);
  return at === -1 ? [] : jobs.slice(at + 1).map((job) => job.id);
}

/** The run that ended last, whatever came of it; null where none has
 *  ended. */
function newestEnded(jobs: readonly QuickJob[]): QuickJob | null {
  let newest: QuickJob | null = null;
  for (const job of jobs) {
    if (job.state === 'running' || job.endedAt === undefined) continue;
    if (!newest || job.endedAt > (newest.endedAt ?? 0)) newest = job;
  }
  return newest;
}

/** The run ⌘Z undoes at `now`, as the core picks it: the one that ended
 *  last, while it ended no more than UNDO_KEY_MS before. Null where that
 *  run saved nothing, as there is then nothing to undo. */
export function undoableRun(
  jobs: readonly QuickJob[],
  now: number,
): { job: QuickJob; until: number } | null {
  const newest = newestEnded(jobs);
  if (!newest || newest.endedAt === undefined) return null;
  if (newest.state !== 'done' || newest.made === 0) return null;
  const until = newest.endedAt + UNDO_KEY_MS;
  return now <= until ? { job: newest, until } : null;
}

/**
 * Whether ⌘Z at `now` comes too late: there is something it would have
 * undone, the run that ended last, but its time has passed. That is told
 * apart from there never having been anything, as the person pressed ⌘Z
 * for that run and should hear why nothing came of it. The run is the
 * newest card's, where it saved something, or the one the core last named
 * (`next`) while its row is still listed (`rowListed`); never one ⌘Z was
 * pressed for already (`pressedFor`), which is undone or being undone.
 * While the core still offers anything to undo, it is not too late.
 *
 * The core says ⌘Z undoes nothing as a run's time ends, so a run whose
 * card has gone is by then no longer named. It is known by its row: with
 * no card that has ended, the run that ended last is the newest row under
 * Just Finished (`rows`, as the core lists them, newest first), and it had
 * something to undo while its row still offers Undo.
 *
 * A run dismissed, from its card or from its row, is nothing left: the
 * core lets go of it whole, so no card and no row is its, here or in the
 * next show of the panel. ⌘Z after that is not too late for it but has
 * nothing to undo, and says so: the person sent the run away, and "Use
 * Show in Finder on the result" would point to a result the launcher no
 * longer shows. It is too late only for a run still shown, such as an
 * older one whose card or row is left.
 */
export function tooLateToUndo(
  jobs: readonly QuickJob[],
  pressedFor: readonly string[],
  now: number,
  next: UndoNext = NOTHING_TO_UNDO,
  rowListed = false,
  rows: readonly LauncherItem[] = [],
): boolean {
  if (next.what !== null && now <= next.until) return false;
  if (next.what === 'run' && rowListed && !pressedFor.includes(next.runId)) {
    return true;
  }
  const newest = newestEnded(notUndone(jobs, pressedFor));
  if (!newest || newest.endedAt === undefined) {
    const row = rows.at(0);
    const run = runIdOf(row?.id);
    return (
      run !== null &&
      !pressedFor.includes(run) &&
      row?.actions.includes('undo') === true
    );
  }
  if (newest.state !== 'done' || newest.made === 0) return false;
  return now > newest.endedAt + UNDO_KEY_MS;
}

/** Said where ⌘Z comes too late for the run that ended last: that it is
 *  too late, and how the result is still reached, by the name its card and
 *  its row give that. */
export const TOO_LATE_TO_UNDO = `Too late to undo. Use ${quickJobTitles.reveal} on the result.`;

/** Said instead where the run's row still offers Undo in its ⌘K panel: it
 *  is only the key that is too late, and sending the person to Finder
 *  would send them the wrong way. */
export const TOO_LATE_FOR_KEY =
  'Too late for ⌘Z. Undo is still under ⌘K on the row.';

/**
 * Whether the run ⌘Z comes too late for (see tooLateToUndo, which picks it
 * the same way) has a row under Just Finished (`rows`) that still offers
 * Undo: the run the core last named, while its row is listed, or else the
 * newest card's, or with no card that has ended the newest row's. A run
 * shown as a card has no row, and a card has no Undo of its own, so it is
 * false for one.
 */
export function lateRowOffersUndo(
  jobs: readonly QuickJob[],
  pressedFor: readonly string[],
  next: UndoNext = NOTHING_TO_UNDO,
  rows: readonly LauncherItem[] = [],
): boolean {
  const rowOf = (run: string) => rows.find(({ id }) => id === runItemId(run));
  const named =
    next.what === 'run' && rowOf(next.runId) !== undefined ? next.runId : null;
  const run =
    named !== null && !pressedFor.includes(named)
      ? named
      : (newestEnded(notUndone(jobs, pressedFor))?.id ??
        runIdOf(rows.at(0)?.id));
  if (run === null || pressedFor.includes(run)) return false;
  return rowOf(run)?.actions.includes('undo') === true;
}

/** The files Undo left for one reason, as the core says them: a count, or
 *  the file by its name where only one was. */
const LEFT = '(?:\\d+ files?|“.+”)';

/** The core's two reasons for leaving files. One that is another run's too
 *  hasn't changed, and is told apart from those that have. */
const CHANGED = `${LEFT} (?:has|have) changed since the run`;
const ANOTHERS = `${LEFT} (?:is|are) also another run’s`;

/** The core's own words for what Undo did to a run: "Moved 2 files to the
 *  Trash", and, where some were kept, what was left and why: "1 file has
 *  changed since the run, so it was left.", "“a.mov” is also another run’s,
 *  so it was left.", or both reasons, joined by "and". */
const MOVED = new RegExp(
  `^Moved (\\d+) files? to the Trash(\\. (?:${CHANGED}(?:, and ${ANOTHERS})?|${ANOTHERS}), so (?:it was|they were) left\\.)?$`,
);

/** The core's own words for Undo refusing a run: nothing to undo, or
 *  nothing undone as what it made has changed since, or is another run's
 *  too ("Didn’t undo: …"). */
const REFUSED = /^(?:Nothing to undo|Didn’t undo: .+)$/;

/**
 * The footer's note of what ⌘Z answered. Where Undo refused, or didn't do
 * all it was asked, as "Nothing to undo", "Didn’t undo: 2 files have
 * changed since the run." or "Moved 1 file to the Trash. 1 file has
 * changed since the run, so it was left.", the note says why, and takes
 * reading: the core answers ⌘Z with words alone, so the page marks it so,
 * and it stays as long as See Why's reason. Its reason comes last, after
 * a file's name that may be long, so it is drawn whole, as See Why's is,
 * wrapping rather than cut short. Anything done whole is a short
 * note: files moved to the Trash, a row brought back ("Shown again"), or
 * what Quick Add added taken back.
 *
 * A ⌘Z is never left unanswered: where Undo answers nothing, or refuses
 * again in the very words still shown (`shown`, the note in the footer as
 * it answers), the footer would not change and VoiceOver would say
 * nothing, so it says "Nothing to undo", in the core's own words for it.
 *
 * Where there was nothing to undo only because the newest run's time has
 * passed (`late`, see tooLateToUndo), it says that instead, and how the
 * result is still reached: "Nothing to undo" would read as if the run had
 * never been. Where that run's row still offers Undo (`onRow`, see
 * lateRowOffersUndo), it says where Undo still is.
 *
 * Where there was nothing to undo while the footer still says what ⌘Z
 * just moved to the Trash, as when ⌘Z is pressed twice quickly, that note
 * is kept, the very one: "Nothing to undo" in its place, beside a card
 * that says the run was undone, would contradict it.
 */
export function undoNoteOf(
  said: string,
  shown: FooterNote | null = null,
  late = false,
  onRow = false,
): FooterNote {
  const text = said.trim();
  const refused = REFUSED.test(text) || MOVED.exec(text)?.[2] !== undefined;
  const nothing = text === '' || text === undoNote(0, 0);
  if (nothing && shown !== null && MOVED.test(shown.text.trim())) return shown;
  if (late && nothing) {
    return {
      text: onRow ? TOO_LATE_FOR_KEY : TOO_LATE_TO_UNDO,
      slow: true,
      whole: true,
    };
  }
  if (text === '' || (refused && shown?.text.trim() === text)) {
    return { text: undoNote(0, 0), slow: true, whole: true };
  }
  return refused ? { text: said, slow: true, whole: true } : { text: said };
}

/**
 * The footer's note once ⌘Z is answered (see undoNoteOf), after `shown`,
 * the note there now. Every answer is said afresh, so one in the same
 * words as the note shown is still drawn and read again; but the note of
 * what was just moved to the Trash, kept through a second ⌘Z that had
 * nothing to undo, stays as it is, the same note: said again, it would
 * read as if something more had been moved.
 */
export function undoAnswered(
  said: string,
  shown: FooterNote | null,
  late = false,
  onRow = false,
): FooterNote {
  const note = undoNoteOf(said, shown, late, onRow);
  return note === shown ? note : saidAfresh(note, shown);
}

/**
 * What an undone run's card says, from the line the core answered ⌘Z
 * with: "Undone: moved to the Trash", as a capture's card says it. Where
 * the run saved one file and its note names it, the name is said too, as
 * several cards of one tool's runs would otherwise read alike: "Undone:
 * clip muted.mov moved to the Trash". Where some were left, the core's own
 * words of what was left and why follow, as a capture's card has them,
 * and are never said another way here. Null for any other answer: nothing
 * undone, a row brought back, or something else Undo did.
 */
export function undoneLine(
  said: string,
  run?: Pick<QuickJob, 'made' | 'detail'>,
): string | null {
  const text = said.trim();
  const found = MOVED.exec(text);
  if (!found) return null;
  const moved = Number(found[1]);
  if (moved === 0) return null;
  // Some were left: the core's line, as a capture's card says it.
  if (found[2] !== undefined) {
    return `Undone: ${text.replace(/^Moved/, 'moved')}`;
  }
  const name = moved === 1 && run?.made === 1 ? savedName(run.detail) : null;
  return name === null
    ? CARD_WORDS.undone(moved, 0)
    : `Undone: ${name} moved to the Trash`;
}

/** A run's card once ⌘Z has undone it: its title, and what Undo did in
 *  place of what it saved. It made nothing now, so it offers only
 *  Dismiss. */
export function undoneCard(
  job: QuickJob,
  line: string,
  below?: readonly string[],
): RunCard {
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
    ...(below !== undefined && { below }),
  };
}

/** How many undone runs' cards are kept: enough to see what a few ⌘Z in
 *  a row did, few enough not to push the runs under way out of sight. */
export const UNDONE_KEPT = 3;

/** The undone runs' cards once another is undone: it first, any older card
 *  of the same run's gone, and the oldest past UNDONE_KEPT let go. */
export function keptUndone<T extends { id: string }>(
  undone: readonly T[],
  card: T,
): T[] {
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
  below?: readonly string[],
): readonly RunCard[] {
  const line = run && sameShow ? undoneLine(said, run) : null;
  return run && line
    ? keptUndone(undone, undoneCard(run, line, below))
    : undone;
}

/** The core's cards without those of runs already undone, which the page
 *  draws itself: ⌘Z then undoes the run before them, as the core does. */
export function notUndone<T extends { id: string }>(
  jobs: readonly T[],
  undone: readonly string[],
): T[] {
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

/**
 * The cards to draw: the core's, with the undone runs' in place of any card
 * of the core's for the same runs. The newest run's card stays on top: an
 * undone card goes just above the first of the core's cards that was older
 * than its run as ⌘Z was pressed, so a run started since is drawn above
 * it, and after the core's cards where none of those is left. The undone
 * cards keep their own order among themselves, the last undone first; one
 * that doesn't know what was older is drawn on top.
 */
export const withUndone = (
  jobs: readonly QuickJob[],
  undone: readonly RunCard[],
): RunCard[] => placeKept<RunCard>(jobs, undone);

/** The list `withUndone` draws, of cards or of Just Finished's rows: the
 *  core's, with those the page keeps in place of any of the core's with the
 *  same ids, each above the first of the core's it was newer than. */
export function placeKept<T extends { id: string; below?: readonly string[] }>(
  list: readonly T[],
  kept: readonly T[],
): T[] {
  const out: T[] = [];
  let left = [...kept];
  const take = (fits: (card: T) => boolean) => {
    out.push(...left.filter(fits));
    left = left.filter((card) => !fits(card));
  };
  take((card) => card.below === undefined);
  for (const one of notUndone(
    list,
    kept.map(({ id }) => id),
  )) {
    take((card) => card.below?.includes(one.id) === true);
    out.push(one);
  }
  return [...out, ...left];
}

/** What a run's row once undone says it is, at its right, in place of the
 *  "Result" of a run that saved what it made: it has nothing to show now. */
export const UNDONE_KIND = 'Undone';

/** Whether a row is one the page keeps for a run undone (see undoneRow).
 *  It has Dismiss alone, on ↵, and no ⌘K menu, so none is offered. */
export const isUndoneRow = (item: LauncherItem): boolean =>
  item.source === 'run' && item.label === UNDONE_KIND;

/** A run's row under Just Finished, kept by the page once Undo has moved
 *  what the run saved to the Trash, as an undone run's card is: the core
 *  drops the row, which would otherwise just vanish with a note in the
 *  footer. It knows the rows that were older than it as Undo was asked for
 *  (`below`), and is placed above them, as a card is. */
export type UndoneRow = LauncherItem & { below?: readonly string[] };

/**
 * The row kept for a run's row once Undo has answered: its title, and what
 * Undo did in place of what the run saved, in the words its card would say
 * ("Undone: clip muted.mov moved to the Trash"), and says it is undone
 * where a run's row says how it ended. It made nothing now, so it offers
 * only Dismiss, which the page does itself, as the core has no such row
 * any more. Null where Undo moved nothing, or for any row that isn't a
 * run's.
 */
export function undoneRow(
  row: LauncherItem,
  said: string,
  below?: readonly string[],
): UndoneRow | null {
  if (row.source !== 'run') return null;
  // A row doesn't say how many files its run made; the name is read from
  // its note only where the note names one file, and Undo moved one.
  const line = undoneLine(said, { made: 1, detail: row.subtitle ?? '' });
  if (line === null) return null;
  return {
    id: row.id,
    source: 'run',
    title: row.title,
    subtitle: line,
    label: UNDONE_KIND,
    actions: ['dismiss'],
    ...(below !== undefined && { below }),
  };
}
