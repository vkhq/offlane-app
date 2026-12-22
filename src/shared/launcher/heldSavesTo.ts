// SPDX-License-Identifier: GPL-3.0-or-later
// The line in the launcher that says where a held row's run will save its
// results, before ↵ runs it. The core decides, by the same rules
// the run itself follows (`launcher.saveTargets`); this says which rows are
// asked about, and checks what the page asks as untrusted. The line is
// worded by `savesToLine` in ../savesTo.ts, as a tool's page words its own.
//
// Pure: no Electron, Node or React imports.
import {
  heldRecipeOf,
  heldToolOf,
  parseHeldRowId,
} from 'offlane-core/shared/launcher/held';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

/** The longest row id asked about; a held row's own are far shorter. */
export const MAX_ROW_ID = 200;

/** What the core is asked: the row, and whether ⌘K's Run and Save
 *  Elsewhere is the one chosen, which saves the other way once. */
export type HeldSavesAsk = { row: string; elsewhere?: true };

/** What the core said for a question: the footer's line, or null where it
 *  had nothing to say or couldn't be asked. */
export type HeldSavesAnswer = { ask: HeldSavesAsk; line: string | null };

/** Whether two questions are the same: the same row, run the same way. */
export const sameAsk = (one: HeldSavesAsk, other: HeldSavesAsk): boolean =>
  one.row === other.row &&
  (one.elsewhere === true) === (other.elsewhere === true);

/**
 * The line to show for the question asked now: the last answer, if it was
 * for this same question. Asking the same again (as the launcher shows, or
 * its settings change, which the file index does every second while it
 * looks) keeps the line until the new answer replaces it, so it doesn't
 * blink, nor its description come and go. An answer for another row, or
 * for the other way of running it, is never shown.
 */
export function shownLine(
  answered: HeldSavesAnswer | null,
  ask: HeldSavesAsk | null,
): string | null {
  if (!answered || !ask || !sameAsk(answered.ask, ask)) return null;
  return answered.line;
}

/**
 * Where the line is said, in one place and never two: on the selected row
 * itself, at its right, whatever the footer shows. It was in the footer
 * where the footer had room, so it moved from the row and back as notes
 * came and went, and was in another place for a kind with nothing for ⌘R
 * to repeat; in one place, it is found where it was last read.
 *
 * Only while the ⌘K panel is open (`panel`) is it in the footer, where it
 * takes the place of ⌘R's hint: the panel lies over the rows, and what is
 * selected in it may change where the run saves, which must be seen. A
 * note drawn whole (`whole`) keeps the footer's left part to itself, so the
 * line stays on the row then, panel or not: the footer has nowhere to put
 * it. Null with no line to say.
 */
export function savesLinePlace({
  line,
  whole = false,
  panel = false,
}: {
  /** The line, if one is known for the selected row. */
  line: string | null | undefined;
  /** A note is drawn whole at the footer's left, in a card of its own. */
  whole?: boolean;
  /** The ⌘K panel is open, over the rows. */
  panel?: boolean;
}): 'footer' | 'row' | null {
  if (!line) return null;
  return panel && !whole ? 'footer' : 'row';
}

/** Whether a row's id is one of a held row that runs a tool or a kept
 *  recipe: the rows whose runs save anything from the launcher. */
function runsToSave(itemId: string): boolean {
  if (itemId.length > MAX_ROW_ID || parseHeldRowId(itemId) === null) {
    return false;
  }
  return heldToolOf(itemId) !== null || heldRecipeOf(itemId) !== null;
}

/**
 * What to ask about the selected row: only a held row whose ↵ runs a tool
 * or a recipe. Null for any other, which saves nothing from the launcher
 * or opens a tool instead, so no line is shown.
 */
export function heldSavesAsk(
  item: LauncherItem | undefined,
  elsewhere: boolean,
): HeldSavesAsk | null {
  if (!item || item.source !== 'held' || item.does !== 'run') return null;
  if (!runsToSave(item.id)) return null;
  return elsewhere ? { row: item.id, elsewhere: true } : { row: item.id };
}

/** The page's question as `launcher.saveTargets` takes it, refused unless
 *  it names such a row and says plainly whether it is for ⌘K's choice. */
export function heldSavesParams(
  row: unknown,
  elsewhere: unknown,
): HeldSavesAsk {
  if (typeof row !== 'string' || !runsToSave(row)) {
    throw new Error('Invalid request');
  }
  if (elsewhere !== undefined && typeof elsewhere !== 'boolean') {
    throw new Error('Invalid request');
  }
  return elsewhere === true ? { row, elsewhere: true } : { row };
}
