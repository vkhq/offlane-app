// The rows the launcher may select by itself with nothing typed, and after
// a run: only those that open or show something. ↵ runs the selected row,
// so a stray ↵ on an empty launcher, or a second one after a run ends,
// must never take a capture, move a window, put the Mac to sleep or change
// a setting nobody asked for. A row is let through only when it is known
// to open or show something; anything else, a command added later among
// them, is passed over until it is looked at. Typed for, every row is
// selected as any other is. No Electron, Node or React imports, so the
// launcher page and the unit tests load it.
import { RECORD_COMMANDS } from 'offlane-core/shared/capture/recording';
import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import { firstSelected } from 'offlane-core/shared/launcher/finished';
import { SYSTEM_COMMANDS } from 'offlane-core/shared/launcher/systemCommands';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  WINDOW_COMMANDS,
  WINDOW_MORE_COMMANDS,
} from 'offlane-core/shared/windows/commands';
import { CAPTURES_COMMAND } from '../capture/keptList';

/** The commands that only open or show something: a window of Offlane's,
 *  a folder, or a view, list or form in the panel, where nothing is done
 *  until the person does it there. */
export const OPENS_COMMAND_IDS: ReadonlySet<string> = new Set([
  'command:open-offlane',
  'command:history',
  'command:settings',
  'command:launcher-settings',
  'command:account',
  'command:offlane-folder-settings',
  'command:show-save-folder',
  'command:show-offlane-folder',
  'command:about-launcher',
  'command:calc-history',
  'command:create-quicklink',
  'command:edit-quicklinks',
  'command:quicklink-library',
  'command:start-timer',
  'command:timers',
  'command:clipboard-history',
  'command:translate',
  'command:character-finder',
  'command:screenshot-finder',
  'command:search-menus',
  'command:recent-colours',
  'command:search-recordings',
  'command:quick-add',
  'command:agenda',
  'command:today',
  'command:idle-app-closer',
  'command:work-session',
  'command:shelf',
  'command:projects',
  'command:edge-tray',
  'command:sound-outputs',
  'command:search-windows',
  'command:permission-check-results',
  'command:search-snippets',
  'command:create-snippet',
  'command:automatic-backups',
  'command:choose-file',
  'command:search-file-contents',
  'command:more-file-contents',
  'command:system-activity-board',
  'command:system-disk-tidy',
  CAPTURES_COMMAND.id,
]);

/** The commands that do something as soon as ↵ runs them: to the screen,
 *  a window, the Mac, a setting, the clipboard or Offlane's data. Never a
 *  starting row. Listed, though anything not in OPENS_COMMAND_IDS is
 *  treated so, so that a test can find a command in neither list. */
export const ACTS_COMMAND_IDS: ReadonlySet<string> = new Set([
  ...CAPTURE_COMMANDS.map(({ id }) => id),
  ...RECORD_COMMANDS.map(({ id }) => id),
  ...WINDOW_COMMANDS.map(({ id }) => id),
  ...WINDOW_MORE_COMMANDS.map(({ id }) => id),
  ...SYSTEM_COMMANDS.map(({ id }) => id).filter(
    (id) => !OPENS_COMMAND_IDS.has(id),
  ),
  'command:copy-screen-text',
  'command:pick-colour',
  'command:wipe-down-lock',
  'command:brighter-display',
  'command:dimmer-display',
  'command:show-qr-code',
  'command:wifi-qr-code',
  'command:reshape-text',
  'command:paste-plain-text',
  'command:paste-next-in-order',
  'command:collect-copies',
  'command:stop-paste-in-order',
  'command:save-offlane-folder',
  'command:pause-downloads',
  'command:resume-downloads',
  'command:create-quicklink-from-tab',
  'command:export-quicklinks',
  'command:import-quicklinks',
  'command:pomodoro',
  'command:clear-out-screenshots',
  'command:save-display-arrangement',
  'command:forget-display-arrangement',
  'command:read-aloud',
  'command:pause-reading',
  'command:stop-reading',
  'command:read-faster',
  'command:read-slower',
  'command:start-work-session',
  'command:work-session-break',
  'command:work-session-resume',
  'command:end-work-session',
  'command:new-work-list',
  'command:clear-work-history',
  'command:shelve-everything',
  'command:restore-shelf',
  'command:forget-shelf',
  'command:save-as-project',
  'command:new-project',
  'command:close-project',
  'command:clear-edge-tray',
  'command:next-output',
  'command:mute-microphones',
  'command:unmute-microphones',
  'command:dismiss-notifications',
  'command:permission-check',
  'command:new-script',
  'command:import-snippets',
  'command:export-snippets',
  'command:export-everything',
  'command:import-backup',
  'command:restore-backup',
  'command:keep-open',
]);

/** Whether ↵ on `item` only opens or shows something: an app, a file or a
 *  folder, a recent output, a tool's page, a command that opens a view, or
 *  an ended run that opens or shows what it made. */
export function onlyOpens(item: LauncherItem): boolean {
  switch (item.source) {
    case 'app':
    case 'file':
    case 'output':
      return true;
    // A tool offered for held files runs at once with ↵.
    case 'tool':
      return item.does !== 'run';
    case 'command':
      return OPENS_COMMAND_IDS.has(item.id);
    // A run that failed tries again with ↵.
    case 'run':
      return item.actions[0] === 'open' || item.actions[0] === 'reveal';
    default:
      return false;
  }
}

/**
 * The row selected when none has been chosen, by its place in `items`, or
 * -1 for none. With something typed (`query`), the core's choice
 * (firstSelected), which is given the text so that what was typed for
 * comes first. With nothing typed, the first row that only opens or shows
 * something, an ended run already seen passed over as there; failing that,
 * such a run; failing that, none, so ↵ does nothing until a row is chosen.
 */
export function startingRow(
  items: readonly LauncherItem[],
  query: string,
): number {
  if (query.trim() !== '') return firstSelected(items, query);
  const first = items.findIndex(
    (item) => (item.source !== 'run' || item.fresh) && onlyOpens(item),
  );
  return first !== -1 ? first : items.findIndex(onlyOpens);
}

/**
 * The row selected now, and so the one ↵ runs, by its place in `rows`, or
 * -1 for none. A row the person chose (`chosen`: with the arrows, a click,
 * or a place kept after a re-rank) is run whatever it does, a capture as
 * any other. With none chosen, the starting row for `query`: with
 * something typed, the first row found for it, a capture as any other;
 * with nothing typed, only a row that opens or shows something. Until a
 * key is pressed in this show (`pressed`), an ended run not yet seen may
 * be that row, so ↵ just after a run opens what it made; after a key, it
 * is passed over as one already seen.
 */
export function selectedRow({
  rows,
  query,
  chosen,
  pressed,
}: {
  rows: readonly LauncherItem[];
  query: string;
  chosen: number;
  pressed: boolean;
}): number {
  if (chosen !== -1) return chosen;
  return startingRow(
    pressed
      ? rows.map((item) =>
          item.source === 'run' ? { ...item, fresh: undefined } : item,
        )
      : rows,
    query,
  );
}

/** What ↵ in the search field does: runs the row selected for the text
 *  the rows were drawn for, or first lists the rows for the text the field
 *  holds, where that differs, and runs the row selected among them. */
export type EnterStep = 'run' | 'list-first';

/**
 * What ↵ does, given the text in the search field as it is pressed
 * (`field`) and the text the rows were drawn for (`listed`). They differ
 * only where text reached the field without the page being told, as text
 * put in through accessibility can be: ↵ on the rows drawn for an empty
 * field would then run the empty launcher's starting row, not what the
 * person typed for. So the rows for the field's text are listed first.
 */
export const enterStep = (field: string, listed: string): EnterStep =>
  field === listed ? 'run' : 'list-first';

/**
 * Whether ↑ leaves the list from `selected`, for the search recalled or the
 * cards above it: from the first row; and with nothing typed, also from the
 * starting row (`start`) or from no row, as the rows above a starting row
 * further down are ones the launcher passed over.
 */
export function atListTop(
  selected: number,
  start: number,
  typed: boolean,
): boolean {
  if (selected === 0) return true;
  return !typed && (selected === -1 || selected === start);
}
