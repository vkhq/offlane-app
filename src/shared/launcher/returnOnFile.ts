// SPDX-License-Identifier: GPL-3.0-or-later
// What ↵ does on a file found, as Settings › Launcher says: opens it, or
// shows what can be done with it, as ⇥ does. Only that: ⇥, ⌘↵ and every
// other row are as they were. And what ↵ does on a file found in Add
// Files: adds it to what is held. No Electron, Node or React imports, so the
// launcher page and the unit tests load it.
import type {
  LauncherItem,
  LauncherSettings,
} from 'offlane-core/shared/launcher/types';

/** What the footer calls ↵ on a file when it shows what can be done. */
export const SHOW_ACTIONS = 'Show What Can Be Done';

/** Whether ↵ on this row holds its file, to show what can be done with it,
 *  rather than opening it: a file found, or one Offlane made. Not a
 *  folder's, which isn't held so, nor a run's row. */
export const enterHolds = (
  item: LauncherItem | undefined,
  returnOnFile: LauncherSettings['returnOnFile'],
): boolean =>
  returnOnFile === 'actions' &&
  !!item &&
  (item.source === 'file' || item.source === 'output') &&
  !item.folder;

/** What the footer calls ↵ on a file in Add Files. */
export const ADD_FILE = 'Add';

/** Whether ↵ on this row adds its file to what is held, rather than opening
 *  it: in Add Files (`adding`), whose field asks for files to add, on a file
 *  found or one Offlane made. Whatever Settings › Launcher says ↵ does on a
 *  file elsewhere: here the files are searched for to be added. Not a
 *  folder's row, which isn't held so; ↵ opens it as before. */
export const enterAdds = (
  item: LauncherItem | undefined,
  adding: boolean,
): boolean =>
  adding &&
  !!item &&
  (item.source === 'file' || item.source === 'output') &&
  !item.folder;

/** Whether ↵ in Add Files adds the rows chosen (⇧↓, ⌘-click) rather than
 *  the selected row: whenever any are, as ⇥ adds them. One row chosen by
 *  ⌘-click need not be the selected one, and it is the chosen one that is
 *  marked and read as chosen, so adding the selected row instead would add
 *  a file the person didn't pick. */
export const returnAddsChosen = (
  chosen: readonly LauncherItem[],
  adding: boolean,
): boolean => adding && chosen.length > 0;
