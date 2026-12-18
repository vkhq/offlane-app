import {
  APP_COMMANDS,
  ITEM_ACTIONS,
} from 'offlane-core/shared/launcher/commands';
import { isSystemCommand } from 'offlane-core/shared/launcher/systemCommands';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { GO_TO_CARDS } from '../../../shared/capture/cardScreen';
import { CAPTURES_COMMAND } from '../../../shared/capture/keptList';

// Offlane's app commands, as launcher items. The list itself is shared
// (offlane-core/shared/launcher/commands.ts), so main knows exactly which ids it may run.
// How each looks is in rowArt.ts.

/** The command ⌘, runs, which isn't listed. */
export const launcherSettingsItem: LauncherItem = {
  id: 'command:launcher-settings',
  source: 'command',
  title: 'Launcher Settings',
  actions: [...ITEM_ACTIONS.command],
};

/** The app's own commands, which main answers rather than the core: only
 *  this panel lists them, and they can only be run. */
const appCommandItems: LauncherItem[] = [
  {
    id: CAPTURES_COMMAND.id,
    source: 'command',
    title: CAPTURES_COMMAND.title,
    subtitle: 'Offlane',
    keywords: [...CAPTURES_COMMAND.keywords],
    actions: ['run'],
  },
  {
    id: GO_TO_CARDS.id,
    source: 'command',
    title: GO_TO_CARDS.title,
    subtitle: 'Offlane',
    keywords: [...GO_TO_CARDS.keywords],
    actions: ['run'],
  },
];

/** The app commands, ranked alongside the tools. */
export const commandItems: LauncherItem[] = [
  ...APP_COMMANDS.filter((command) => !('unlisted' in command)).map(
    (command): LauncherItem => ({
      id: command.id,
      source: 'command',
      title: command.title,
      subtitle: isSystemCommand(command.id) ? 'System' : 'Offlane',
      keywords: [...command.keywords],
      actions: [...ITEM_ACTIONS.command],
      ...('confirm' in command && { confirm: command.confirm }),
    }),
  ),
  ...appCommandItems,
];

/** The commands listed now: Clipboard History only while the clipboard is
 *  kept, and Go to Capture Cards only while there are cards to go to. */
export const listedCommands = (
  items: readonly LauncherItem[],
  now: { clipboard: boolean; captureCards: boolean },
): LauncherItem[] =>
  items.filter(
    ({ id }) =>
      (now.clipboard || id !== 'command:clipboard-history') &&
      (now.captureCards || id !== GO_TO_CARDS.id),
  );

/** The search Go to Capture Cards was last listed for, after a change:
 *  the search now while cards are on screen; once they are gone, the same
 *  for as long as the search is unchanged, and then none. */
export const cardsRowFor = (
  captureCards: boolean,
  query: string,
  listedFor: string | null,
): string | null => (captureCards || listedFor === query ? query : null);

/** Whether Go to Capture Cards is listed: while cards are on screen, and,
 *  once listed for a search, until that search changes, so it never goes
 *  from under a ↵ that would then run another row. Run with no cards, it
 *  says so. */
export const cardsRowListed = (
  captureCards: boolean,
  query: string,
  listedFor: string | null,
): boolean => captureCards || listedFor === query;
