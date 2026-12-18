// SPDX-License-Identifier: GPL-3.0-or-later
// Where Settings › Launcher › Script Commands' Choose… opens, and the
// folder its row says Offlane suggests. With an Offlane folder in use, the
// scripts belong in its own scripts folder, which comes along when the
// folder is copied to another Mac; without one, the chooser opens at the
// scripts folder in use, if any, rather than wherever macOS last was.
//
// Pure: no Electron, Node or React here, so main, the page and the unit
// tests load it.
import { SCRIPTS, SUPPORT } from 'offlane-core/shared/folder/layout';

/** The scripts folder inside an Offlane folder, from the Offlane folder,
 *  as the layout names it. */
export const SCRIPTS_IN_FOLDER = `${SUPPORT}/${SCRIPTS}`;

/** A folder as main may open a dialog at: a whole path on this Mac. */
const isWhole = (folder: unknown): folder is string =>
  typeof folder === 'string' &&
  folder.startsWith('/') &&
  folder.length <= 4096 &&
  !/[\p{Cc}]/u.test(folder);

/**
 * The folder Choose… opens at: the Offlane folder's own scripts folder
 * where an Offlane folder is in use (`offlaneFolder`, its path), or else
 * the scripts folder in use (`scriptsFolder`); none, for macOS to choose,
 * where neither is a whole path.
 */
export function scriptsChooserStart(
  offlaneFolder: unknown,
  scriptsFolder: unknown,
): string | undefined {
  if (isWhole(offlaneFolder)) {
    return `${offlaneFolder.replace(/\/+$/, '')}/${SCRIPTS_IN_FOLDER}`;
  }
  return isWhole(scriptsFolder) ? scriptsFolder : undefined;
}

/**
 * Whether the scripts folder in use (`scriptsFolder`) is the Offlane
 * folder's own (`offlaneFolder`'s support/scripts), both as whole paths,
 * compared whole: a folder of the same names on another disk, or anywhere
 * else, is not it. For main, which has both paths.
 */
export function scriptsInFolder(
  offlaneFolder: unknown,
  scriptsFolder: unknown,
): boolean {
  const own = scriptsChooserStart(offlaneFolder, null);
  return (
    own !== undefined &&
    isWhole(scriptsFolder) &&
    scriptsFolder.replace(/\/+$/, '') === own
  );
}

/**
 * What the Scripts Folder row says of the folder Offlane suggests, from
 * the Offlane folder in use as words from the home folder ("~/Offlane"):
 * empty where none is in use, or where its own scripts folder is the one
 * in use already (`inFolder`, as main says: see scriptsInFolder).
 */
export function scriptsSuggestedWords(
  where: string | null,
  inFolder = false,
): string {
  if (where === null || where === '' || inFolder) return '';
  return `Offlane suggests ${where.replace(/\/+$/, '')}/${SCRIPTS_IN_FOLDER}, in your Offlane folder, so your scripts come along when you copy it.`;
}
