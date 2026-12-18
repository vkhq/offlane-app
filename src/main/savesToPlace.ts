// SPDX-License-Identifier: GPL-3.0-or-later
// Where results said to go "to the Download Folder" really are: the core
// answers where a run saves by its kind of place only, so a save folder
// inside the Offlane folder (its `data`, as a new install or Save in Offlane
// Folder sets it) would be named as the Download Folder. Main asks the core
// for the save folder and the folder in use, both as they are now, and the
// line by a Run button then names the Offlane folder instead.
//
// No Electron values here, so tests load it.
import { within } from 'offlane-core/shared/folder/pick';
import { folderPathOf } from '../shared/offlaneFolder';
import { savesToAnswer, savesToSaveFolder } from '../shared/savesTo';

/** Calls one of the core's methods for the page that asked. */
export type CoreCall = (method: string) => Promise<unknown>;

/**
 * Whether the save folder is inside the Offlane folder in use. Either not
 * known, or no folder in use, is no: the line then names the Download
 * Folder, as it always has.
 */
export async function saveFolderInOfflaneFolder(
  call: CoreCall,
): Promise<boolean> {
  try {
    const [settings, state] = await Promise.all([
      call('settings.get'),
      call('folder.state'),
    ]);
    const dir = (settings as { downloadDir?: unknown } | null)?.downloadDir;
    const folder = folderPathOf(state);
    return typeof dir === 'string' && folder !== null && within(dir, folder);
  } catch {
    return false;
  }
}

/**
 * The core's answer to where a run saves, as the page is given it, with
 * whether the save folder is inside the Offlane folder. That is asked only
 * where anything goes to the save folder, as nothing else is named by it.
 */
export async function savesToAnswerHere(
  answer: unknown,
  call: CoreCall,
): Promise<ReturnType<typeof savesToAnswer>> {
  const inFolder =
    savesToSaveFolder(answer) && (await saveFolderInOfflaneFolder(call));
  return savesToAnswer(answer, inFolder);
}
