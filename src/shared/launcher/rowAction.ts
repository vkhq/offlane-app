// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher's bottom bar calls a row's action, apart from the page,
// so the unit tests can check the words without it.
//
// Pure: no Electron, Node or React here.
import { actionTitle } from 'offlane-core/shared/launcher/commands';
import { heldRefusedItem, SEE_WHY } from 'offlane-core/shared/launcher/held';
import type {
  ActionId,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';

/** An action's words for a row: what the row says its ↵ does, where it
 *  says ("Restart Finder"), or else the action's own words for its kind.
 *  ↵ on a held row refused for the files only says why, so it says so. */
export function rowActionTitle(
  action: ActionId,
  item: Pick<
    LauncherItem,
    'id' | 'source' | 'actions' | 'enter' | 'dimmed' | 'does'
  >,
): string {
  if (action === 'do' && heldRefusedItem(item)) return SEE_WHY;
  if (item.enter && action === item.actions[0]) return item.enter;
  return actionTitle(action, item.source, item.id);
}
