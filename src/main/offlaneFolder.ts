// SPDX-License-Identifier: GPL-3.0-or-later
// Choosing the Offlane folder, for the main window's page: on a new
// install's first start, and from Home for an install set up before. The
// core owns the folder (`folder.*`); each channel here asks it as the page.
//
// The page never names a folder. Offlane suggests one, or the person
// chooses one in macOS's own dialog, shown here; the core judges it, and
// main keeps it for that page, telling the page only words. Use This Folder
// then uses the one main kept, so a page can't make the core use any other.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';
import path from 'node:path';

import type { FolderPick } from 'offlane-core/shared/folder/api';
import { DATA, FOLDER_NAME } from 'offlane-core/shared/folder/layout';
import {
  chosenViewOf,
  folderPageView,
  folderPathOf,
  NOT_AN_OFFLANE_FOLDER,
  NOTHING_TO_USE,
  OFFLANE_FOLDER_IPC,
  passwordParam,
  pickOf,
  pickView,
} from '../shared/offlaneFolder';
import { DEV_DATA_NAME } from './core';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

/** What the dialog is for: a new folder, or one made before. */
export type FolderDialog = 'new' | 'existing';

export type OfflaneFolderIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** The person's home folder, which a folder is shown from as "~". */
  home: string;
  /** The folder Offlane suggests. Always given: tests give a temporary
   *  folder, so none can reach a real one. */
  suggested: string;
  /** Shows the folder dialog over the page's window; null when the person
   *  chose nothing. */
  chooseFolder: (
    page: WebContents,
    kind: FolderDialog,
  ) => Promise<string | null>;
  /** Writes down what went wrong where nobody is waiting for it. */
  log?: (line: string) => void;
};

/**
 * The folder Offlane suggests: `Offlane` in the home folder, or for a
 * development run that keeps its data apart, a folder of its own beside
 * it, so the two never share one.
 */
export const suggestedFolder = (home: string, development: boolean): string =>
  path.join(home, development ? DEV_DATA_NAME : FOLDER_NAME);

export function registerOfflaneFolderIpc(deps: OfflaneFolderIpcDeps): void {
  const { ipcHandle, registry, home } = deps;
  const log = deps.log ?? (() => {});
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  const view = (answer: unknown) => folderPageView(answer, home);

  /** The folder each page was last shown, by its window's number. Only the
   *  last is kept: a page uses the folder it is showing. */
  const shown = new Map<number, FolderPick>();

  /** Asks the core what can be done with `folder`. A refusal is the
   *  core's, in its words, and leaves the folder the page shows as it was,
   *  to be used still. */
  const judge = async (page: WebContents, folder: string) => {
    const pick = pickOf(
      await callForPage(registry, page, 'folder.choose', { path: folder }),
    );
    if (pick === null) throw new Error('That folder can’t be used.');
    return pick;
  };
  const keep = (page: WebContents, pick: FolderPick) => {
    shown.set(page.id, pick);
    return pickView(pick, home);
  };

  /**
   * Whether this is a new install still on its first start: its results
   * then go to the folder's `data`. An install set up before keeps its save
   * folder, until the person changes it. Not knowing counts as set up.
   */
  const firstStart = async (page: WebContents) => {
    try {
      const settings = await callForPage<{ toolkitsOnboarded?: unknown }>(
        registry,
        page,
        'settings.get',
      );
      return settings?.toolkitsOnboarded === false;
    } catch {
      return false;
    }
  };

  ipcHandle(OFFLANE_FOLDER_IPC.state, 'folder.state', () => ({}), view);

  handleFrom(OFFLANE_FOLDER_IPC.suggest, async (page) =>
    keep(page, await judge(page, deps.suggested)),
  );

  // A closed dialog keeps the folder shown before, which the page still
  // shows.
  handleFrom(OFFLANE_FOLDER_IPC.change, async (page) => {
    const folder = await deps.chooseFolder(page, 'new');
    if (folder === null) return null;
    return keep(page, await judge(page, folder));
  });

  // A folder copied from another Mac. One picked that holds an Offlane
  // folder stands for it; anything else isn't one.
  handleFrom(OFFLANE_FOLDER_IPC.open, async (page) => {
    const folder = await deps.chooseFolder(page, 'existing');
    if (folder === null) return null;
    let pick = await judge(page, folder);
    if (pick.use === 'inside' && pick.found !== undefined) {
      pick = await judge(page, pick.found);
    }
    if (pick.use !== 'open') throw new Error(NOT_AN_OFFLANE_FOLDER);
    return keep(page, pick);
  });

  // Uses the folder the page was shown, as it was judged: the core refuses
  // it if it has changed since. It is kept until it is used, so a refusal
  // that passes (the folder busy a moment) can be tried again.
  handleFrom(OFFLANE_FOLDER_IPC.use, async (page) => {
    const pick = shown.get(page.id);
    if (pick === undefined) throw new Error(NOTHING_TO_USE);
    const newInstall = await firstStart(page);
    const chosen = chosenViewOf(
      await callForPage(registry, page, 'folder.choose', {
        path: pick.path,
        use: pick.use,
      }),
    );
    const folder = folderPathOf(chosen);
    if (chosen === null || folder === null) {
      throw new Error('The Offlane folder couldn’t be used.');
    }
    shown.delete(page.id);
    if (newInstall) {
      // The core has made `data` in it. Should the save folder not change,
      // results still go where they went, and Settings says where.
      await callForPage(registry, page, 'settings.update', {
        downloadDir: path.join(folder, DATA),
      }).catch(() => log('Results still go to the save folder they had.'));
    }
    return view(chosen);
  });

  handleFrom(OFFLANE_FOLDER_IPC.setPassword, async (page, raw: unknown) => {
    const password = passwordParam(raw);
    const answer = await callForPage<{ view?: unknown; note?: unknown }>(
      registry,
      page,
      'folder.setPassword',
      { password },
    );
    return {
      view: view(answer?.view),
      note: typeof answer?.note === 'string' ? answer.note : '',
    };
  });

  ipcHandle(
    OFFLANE_FOLDER_IPC.unlock,
    'folder.unlock',
    (raw: unknown) => ({ password: passwordParam(raw) }),
    view,
  );
}
