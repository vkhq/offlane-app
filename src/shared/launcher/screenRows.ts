// The rows the launcher never selects by itself with nothing typed: commands
// that take a picture of the screen, record it, or act on it at once. ↵ runs
// the selected row, so a stray ↵ on an empty launcher, or a second one after
// a run ends, would otherwise make a capture nobody asked for. Typed for,
// they are selected as any other row is. No Electron, Node or React
// imports, so the launcher page and the unit tests load it.
import { RECORD_COMMANDS } from 'offlane-core/shared/capture/recording';
import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import {
  BRIGHTER_DISPLAY_COMMAND,
  DIMMER_DISPLAY_COMMAND,
} from 'offlane-core/shared/launcher/brightness';
import { PICK_COLOUR_COMMAND } from 'offlane-core/shared/launcher/colourSampler';
import { firstSelected } from 'offlane-core/shared/launcher/finished';
import { SCREEN_TEXT_COMMAND } from 'offlane-core/shared/launcher/screenText';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { WIPE_LOCK_COMMAND } from 'offlane-core/shared/launcher/wipeLock';

/** The commands that capture, record or act on the screen, by id. */
export const SCREEN_COMMAND_IDS: ReadonlySet<string> = new Set([
  ...CAPTURE_COMMANDS.map(({ id }) => id),
  ...RECORD_COMMANDS.map(({ id }) => id),
  SCREEN_TEXT_COMMAND.id,
  PICK_COLOUR_COMMAND.id,
  WIPE_LOCK_COMMAND.id,
  BRIGHTER_DISPLAY_COMMAND.id,
  DIMMER_DISPLAY_COMMAND.id,
]);

/** Whether ↵ on `item` would capture, record or act on the screen. */
export function actsOnScreen(item: Pick<LauncherItem, 'id'>): boolean {
  return SCREEN_COMMAND_IDS.has(item.id);
}

/**
 * The row selected when none has been chosen, by its place in `items`, or
 * -1 for none. With something typed, the core's choice (firstSelected): what
 * was typed for comes first. With nothing typed, the same rows are passed
 * over as there (an ended run already seen), and so is every command that
 * acts on the screen: the first row left only opens or shows something.
 * Where every row is one of those commands, none is selected, so ↵ does
 * nothing until a row is chosen.
 */
export function startingRow(
  items: readonly LauncherItem[],
  typed: boolean,
): number {
  if (typed) return firstSelected(items);
  const first = items.findIndex(
    (item) => (item.source !== 'run' || item.fresh) && !actsOnScreen(item),
  );
  if (first !== -1) return first;
  // Only ended runs already seen, and commands on the screen: a run's row
  // opens what it made, so it is the one selected, as the core would.
  return items.findIndex((item) => !actsOnScreen(item));
}
