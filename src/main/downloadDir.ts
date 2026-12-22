// SPDX-License-Identifier: GPL-3.0-or-later
// The save folder, chosen in macOS's own dialog for the main window's page:
// Preferences' Download Folder and the Offlane folder's Keep Results
// Somewhere Else. The page never names the folder, and is told the one
// chosen only as words from the home folder, or by its name alone when it
// is elsewhere, never where it is.
//
// Electron values are passed in, so tests load this without it.
import type { OpenDialogOptions } from 'electron';
import path from 'node:path';

import { folderWords } from '../shared/recordings';

export type ChooseDownloadDirDeps = {
  /** Calls one of the core's methods for the page that asked. */
  call: (method: string, params?: unknown) => Promise<unknown>;
  /** Shows the folder dialog, opened at `from`; null when nothing was
   *  chosen. */
  choose: (from: string | undefined) => Promise<string | null>;
  /** The person's home folder, which the folder is told from as "~". */
  home: string;
  /** Tells the main window's page the save folder now in use, as words. */
  changed?: (words: string) => void;
};

/** What changing the save folder needs: the core, the home folder the
 *  words are told from, and the page to tell. */
export type SetDownloadDirDeps = Pick<
  ChooseDownloadDirDeps,
  'call' | 'home' | 'changed'
>;

/**
 * What the dialog shows, opened at `from`, the save folder in use. Left to
 * macOS it is a sheet with an Open button and no word of what is asked
 * for, so it says what the folder chosen is for, and its button says
 * Choose, as the Offlane folder's dialog does. The words fit both places
 * it is opened from, as results and downloads are saved in the one folder.
 */
export function downloadDirDialogOptions(
  from: string | undefined,
): OpenDialogOptions {
  return {
    title: 'Choose a Folder for Results',
    message: 'Your results and downloads are saved here.',
    buttonLabel: 'Choose',
    ...(from !== undefined && { defaultPath: from }),
    properties: ['openDirectory', 'createDirectory'],
  };
}

/**
 * Shows the dialog at the save folder in use, keeps the folder chosen, and
 * answers it as words, or null when the dialog was closed. A folder outside
 * the home folder is answered by its name, so no answer is a path. The
 * core checks it as it checks any change: it must be a folder of the
 * person's own.
 */
export async function chooseDownloadDir(
  deps: ChooseDownloadDirDeps,
): Promise<string | null> {
  const settings = (await deps.call('settings.get')) as {
    downloadDir?: unknown;
  } | null;
  const now = settings?.downloadDir;
  const dir = await deps.choose(typeof now === 'string' ? now : undefined);
  if (!dir) return null;
  return setDownloadDir(deps, dir);
}

/**
 * Changes the save folder to `dir`, and answers it as words. Every change
 * the app makes to it goes through here, whichever page asked: Preferences
 * shows the folder, so the main window's page is told the new one as soon
 * as the core has taken it, and never after a change the core refused. The
 * words are of the folder the core answers it kept, where it says.
 */
export async function setDownloadDir(
  deps: SetDownloadDirDeps,
  dir: string,
): Promise<string> {
  const settings = (await deps.call('settings.update', {
    downloadDir: dir,
  })) as { downloadDir?: unknown } | null;
  const kept = settings?.downloadDir;
  const words = dirWords(typeof kept === 'string' ? kept : dir, deps.home);
  deps.changed?.(words);
  return words;
}

/** The save folder as the page is told it: as words from the home folder
 *  ("~/Downloads"), as the Offlane Folder pane says it, or by its name
 *  alone when it is elsewhere, so it is never a path. */
export function dirWords(dir: string, home: string): string {
  const words = folderWords(dir, home);
  return words.startsWith('~') ? words : path.basename(dir) || 'the disk';
}

/**
 * The settings as the page is told them (`settings.get`, and the answer to
 * `settings.update`): the core's, with the save folder as words
 * (`dirWords`), never where it is. Preferences shows it, and changes it
 * only through the folder dialog. Anything else is passed on as it is.
 */
export function settingsForPage(settings: unknown, home: string): unknown {
  if (typeof settings !== 'object' || settings === null) return settings;
  const { downloadDir } = settings as { downloadDir?: unknown };
  if (typeof downloadDir !== 'string') return settings;
  return { ...settings, downloadDir: dirWords(downloadDir, home) };
}
