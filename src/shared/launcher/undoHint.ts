// SPDX-License-Identifier: GPL-3.0-or-later
// Which run's card says "⌘Z to Undo": the run the core says ⌘Z would undo
// now, and only while a press of ⌘Z on the page would reach the core at all.
// The search field's own ⌘Z, which takes back what was typed, comes first
// while something is typed and for a while after typing, so a card that
// said so then would promise what ⌘Z doesn't do. Pure: no Electron, Node or
// React imports, so the launcher page and the unit tests load it.
import { UNDO_KEY_MS, type UndoNext } from 'offlane-core/shared/launcher/undo';
import { runIdOf } from 'offlane-core/shared/launcher/finished';
import { undoKeyIsLaunchers } from './undoKey';

/** What a card's line says while ⌘Z would undo its run. Undo is named as
 *  the command it is, as the core names it. */
export const UNDO_HINT = '⌘Z to Undo';

export interface UndoHintFacts {
  /** What the core last said ⌘Z with nothing typed would undo. */
  next: UndoNext;
  /** The time now, in milliseconds since 1970. */
  now: number;
  /** Whether anything is typed in the search field. */
  typed: boolean;
  /** When the field's text was last changed by typing; 0 if it wasn't
   *  this show. */
  lastEdit: number;
  /** When a row was last hidden or disabled from the ⌘K menu this show,
   *  or null if none was. */
  lastHide: number | null;
  /** Where the keys are: the search field; a card, where ⌘Z is the
   *  launcher's whatever is typed, as the cards hold no text of their own;
   *  or elsewhere, such as the ⌘K menu's own field, where ⌘Z is that
   *  field's and never reaches the core. */
  keys: 'search' | 'cards' | 'elsewhere';
  /** Runs ⌘Z was pressed for already, whose Undo the page waits for or
   *  has heard: their cards never say it again. */
  pressed: readonly string[];
  /** The runs whose cards are drawn. */
  shown: readonly string[];
}

/** The runs drawn as rows of the list, by their own ids: a run that ended
 *  as the panel was hidden has a row under Just Finished, and no card. */
export const drawnRuns = (rows: readonly { id: string }[]): string[] =>
  rows.flatMap(({ id }) => {
    const run = runIdOf(id);
    return run === null ? [] : [run];
  });

/** Where the keys are, for whose ⌘Z it is: a card while a card's button
 *  has them, the search field while it has them, or else another field. */
export const keysAt = (
  cardButton: string | null,
  keysInSearch: boolean,
  cardsShown: boolean,
): UndoHintFacts['keys'] =>
  cardButton !== null && cardsShown
    ? 'cards'
    : keysInSearch
      ? 'search'
      : 'elsewhere';

/** Which card says "⌘Z to Undo", and when that may next change by time
 *  alone, so the page looks again then. */
export interface UndoHint {
  /** The run whose card says it, or null for none. */
  runId: string | null;
  /** The time the answer may next change without anything said or done,
   *  or null if only something said or done can change it. */
  recheckAt: number | null;
}

/** Whether ⌘Z pressed now would reach the core rather than the field. */
const keyIsLaunchers = (facts: UndoHintFacts): boolean =>
  facts.keys === 'cards' ||
  (facts.keys === 'search' &&
    undoKeyIsLaunchers({
      typed: facts.typed,
      sinceEditMs: facts.now - facts.lastEdit,
      sinceHideMs: facts.lastHide === null ? null : facts.now - facts.lastHide,
      typedThisShow: facts.lastEdit !== 0,
    }));

/**
 * The card that says "⌘Z to Undo" now: the one of the run the core named,
 * while its time is not up, its card is drawn, ⌘Z wasn't pressed for it
 * already, and ⌘Z would reach the core rather than the field. With it, the
 * soonest time this could change by itself: the field letting go of ⌘Z ten
 * seconds after typing, a hidden row's time to come back running out, or
 * the core's own time for the run running out.
 */
export function undoHint(facts: UndoHintFacts): UndoHint {
  const { next, now } = facts;
  if (
    next.what !== 'run' ||
    now > next.until ||
    !facts.shown.includes(next.runId) ||
    facts.pressed.includes(next.runId)
  ) {
    return { runId: null, recheckAt: null };
  }
  const times = [next.until + 1, facts.lastEdit + UNDO_KEY_MS + 1];
  if (facts.lastHide !== null) times.push(facts.lastHide + UNDO_KEY_MS + 1);
  const later = times.filter((time) => time > now);
  return {
    runId: keyIsLaunchers(facts) ? next.runId : null,
    recheckAt: later.length > 0 ? Math.min(...later) : null,
  };
}
