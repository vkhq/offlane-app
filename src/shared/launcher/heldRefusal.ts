// SPDX-License-Identifier: GPL-3.0-or-later
// How the launcher's list shows a held row the core refuses for the files
// (a scan offered to a tool that needs text): it says why in its row,
// offers nothing to run, and doesn't keep the selection when it becomes so.
// And where the selection starts among held rows: the row the core starts
// them at (a scan's Extract Text), or what was done last.
//
// Pure: no Electron, Node or React here.
import {
  heldRefused,
  heldRefusedItem,
  type HeldRow,
  type HeldState,
} from 'offlane-core/shared/launcher/held';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

/**
 * What a held row of a tool, a recipe or two runs done again says at its
 * right, in words and not colour alone: what ↵ does with it. A refused row
 * says nothing there, as ↵ only says why and its row already does; any
 * other row is left to say what kind it is (undefined).
 */
export function heldRowLabel(
  item: Pick<LauncherItem, 'source' | 'dimmed' | 'does'>,
): string | undefined {
  if (item.source !== 'held') return undefined;
  if (item.does) return item.does === 'run' ? 'Run' : 'Opens';
  if (heldRefusedItem(item)) return '';
  return undefined;
}

/** A row ↵ runs as it is: one that runs rather than opens its tool, not
 *  refused, not waiting for its toolkit or its page, not one of the File
 *  section's, and shown before anything is typed. */
const runsAsIs = (row: HeldRow) =>
  row.does === 'run' && !row.blocked && !row.file && !row.typed;

/**
 * The row the core starts held rows at (`startAt`: the first one all the
 * files need before anything else, a scan's Extract Text), where it is
 * shown before anything is typed and offered as it is.
 */
const startAtRow = (state: HeldState): HeldRow | undefined =>
  state.startAt === undefined
    ? undefined
    : state.rows.find(
        (row) => row.id === state.startAt && !row.typed && !row.blocked,
      );

/** The row the selection starts on when held rows come: the core's start,
 *  or else what was done last to a file of this kind. */
const startOf = (state: HeldState): HeldRow | undefined =>
  startAtRow(state) ?? state.rows.find((row) => row.last && !row.typed);

/**
 * Where the selection goes as held rows come, by row id. Held anew: to the
 * row the core starts them at, or else what was done last, ready for ↵.
 * The core may name its start only once it has looked at the files, after
 * the rows are shown: the same rows pushed again with a new start move the
 * selection there, and with the start taken away, back to what was done
 * last, or to the first row (null). Not if the person has moved it from
 * where the rows started, or is typing. Undefined leaves the selection as
 * it is.
 */
export function heldStart(
  before: HeldState | null,
  incoming: HeldState | null,
  selected: string | null,
  typing = false,
): string | null | undefined {
  if (!incoming) return undefined;
  if (!before || before.id !== incoming.id) return startOf(incoming)?.id;
  if (typing || incoming.startAt === before.startAt) return undefined;
  // Where the rows started: their start, or the first of them shown.
  const started =
    startOf(before)?.id ?? before.rows.find((row) => !row.typed)?.id ?? null;
  if (selected !== null && selected !== started) return undefined;
  return startOf(incoming)?.id ?? null;
}

/**
 * Where the selection goes when what is held is pushed again, with the same
 * rows, and the row selected has become refused for the files since: to
 * the row the core starts them at, or what was done last to a file of this
 * kind, as when it is held anew and if it is offered as it was, or else the
 * first row that runs as it is (null when there is none, so the list's
 * first is). A row the person moved to while it was already refused keeps
 * the selection: undefined leaves it as it is.
 */
export function heldReselect(
  before: HeldState | null,
  incoming: HeldState | null,
  selected: string | null,
): string | null | undefined {
  if (!before || !incoming || selected === null) return undefined;
  // Held anew: its rows are new too, and `last` already chooses.
  if (before.id !== incoming.id) return undefined;
  const now = incoming.rows.find(({ id }) => id === selected);
  const was = before.rows.find(({ id }) => id === selected);
  if (!now || !was || !heldRefused(now) || heldRefused(was)) return undefined;
  // What was done last is taken as it is when held anew, one that opens
  // its tool too, so it is here, if it is offered as it was.
  const to =
    startAtRow(incoming) ??
    incoming.rows.find((row) => row.last && !row.blocked && !row.typed) ??
    incoming.rows.find(runsAsIs);
  return to?.id ?? null;
}
