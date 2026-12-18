// SPDX-License-Identifier: GPL-3.0-or-later
// How the launcher's list shows a held row the core refuses for the files
// (a scan offered to a tool that needs text): it says why in its row,
// offers nothing to run, and doesn't keep the selection when it becomes so.
//
// Pure: no Electron, Node or React here.
import {
  heldRefused,
  heldRefusedItem,
  type HeldRow,
  type HeldState,
} from 'offlane-core/shared/launcher/held';
import type {
  ActionDescriptor,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';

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

/**
 * A held row as the list offers it: one refused for the files, with no fix,
 * offers only ↵, which says why, and the ⌘K panel. Opening its tool to
 * adjust it (⌘↵) would only lead to the same refusal there, so it isn't
 * offered, in the footer or by the key. Any other row is as it was.
 */
export function heldOffered(item: LauncherItem): LauncherItem {
  if (!heldRefusedItem(item) || !item.actions.includes('adjust')) return item;
  return {
    ...item,
    actions: item.actions.filter((action) => action !== 'adjust'),
  };
}

/** The ⌘K panel's actions for a row: a held row refused for the files
 *  offers no Adjust there either (see heldOffered). */
export function heldPanelActions<T extends Pick<ActionDescriptor, 'id'>>(
  item: Pick<LauncherItem, 'source' | 'dimmed' | 'does'>,
  actions: readonly T[],
): T[] {
  return heldRefusedItem(item)
    ? actions.filter(({ id }) => id !== 'adjust')
    : [...actions];
}

/** A row ↵ runs as it is: one that runs rather than opens its tool, not
 *  refused, not waiting for its toolkit or its page, not one of the File
 *  section's, and shown before anything is typed. */
const runsAsIs = (row: HeldRow) =>
  row.does === 'run' && !row.blocked && !row.file && !row.typed;

/**
 * Where the selection goes when what is held is pushed again, with the same
 * rows, and the row selected has become refused for the files since: to
 * what was done last to a file of this kind, as when it is held anew and
 * if it is offered as it was, or else the first row that
 * runs as it is (null when there is none, so the list's first is). A row
 * the person moved to while it was already refused keeps the selection:
 * undefined leaves it as it is.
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
    incoming.rows.find((row) => row.last && !row.blocked && !row.typed) ??
    incoming.rows.find(runsAsIs);
  return to?.id ?? null;
}
