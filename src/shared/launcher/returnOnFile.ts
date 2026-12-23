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

/**
 * The rows a press on `item` adds to what is held in Add Files: a click on
 * its row, or the press VoiceOver or another app makes on it. As ↵ does:
 * the rows chosen whenever any are (see returnAddsChosen), or else the row
 * pressed, where it is a file (see enterAdds). The footer there says ↵
 * adds, so a press that opened the file instead would do another thing
 * than the key. Null where the press does what it always did: outside Add
 * Files, or on a folder's own row, which is no file to add. A press there
 * opens the folder, as its button's name says and as ⌘1…⌘9 on that row
 * does, also while files are chosen: the press is on that row, and adding
 * other rows for it would do what nothing on the row says.
 */
export function pressAdds(
  item: LauncherItem,
  chosen: readonly LauncherItem[],
  adding: boolean,
): LauncherItem[] | null {
  if (item.folder) return null;
  if (returnAddsChosen(chosen, adding)) return [...chosen];
  return enterAdds(item, adding) ? [item] : null;
}

/**
 * Whether the footer speaks of the rows chosen, by their count, rather than
 * of the selected row. In Add Files (`adding`) whenever any is chosen, one
 * too: ↵ there adds the rows chosen whichever row is selected (see
 * returnAddsChosen), so with one file chosen and a folder selected, "Open
 * ↵" would name what ↵ will not do. Elsewhere only from two, as one row
 * chosen there leaves ↵ to the selected row.
 */
export const footerSaysChosen = (count: number, adding: boolean): boolean =>
  adding ? count > 0 : count > 1;

/** How many files are chosen, as the footer says it: "1 file", "3 files". */
export const chosenCount = (count: number): string =>
  count === 1 ? '1 file' : `${count} files`;

/** The key the footer offers for several rows chosen, and what it does
 *  with them: ↵ adds them in Add Files, ⇥ holds them elsewhere. Said where
 *  a key that is for one row alone, as ⌘C is, is pressed with several
 *  chosen. */
export const chosenFirst = (count: number, adding: boolean): string =>
  adding
    ? `Press ↵ to add the ${count} files first`
    : `Press ⇥ to hold the ${count} files first`;
