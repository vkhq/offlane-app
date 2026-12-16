// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder, for the main window's page. The core owns the
// folder and answers its `folder.*` methods; each channel here asks one of
// them as the page.
//
// The page never names a folder, and is told none as a path. A folder is
// picked in macOS's own dialog, shown here, or is the one Offlane suggests
// in the home folder. When the core says the place picked needs the
// person's word (it holds other things, or is an Offlane folder already),
// main keeps it for that page alone, and only a confirmation from the same
// page uses it, once; the page's next choice, or the page going, forgets
// it. The core
// checks the place again as it is used, and refuses one that changed.
//
// Electron values are passed in, so tests load this without it.
import path from 'node:path';

import type { IpcMain, WebContents } from 'electron';

import { FOLDER_REFUSALS } from 'offlane-core/shared/folder/api';
import { showFolderStep } from 'offlane-core/shared/folder/launcherCommands';
import { DATA, FOLDER_NAME } from 'offlane-core/shared/folder/layout';
import type { StorageReport } from 'offlane-core/shared/storage';
import {
  checkedWords,
  type FolderChoice,
  type FolderDone,
  folderPathOf,
  type FolderSize,
  folderView,
  movedWords,
  NOTHING_ASKED,
  OFFLANE_FOLDER_IPC,
  type OfflaneFolderView,
  passwordParam,
  type Pending,
  pickOf,
  resultsHereRefusal,
  viewIn,
} from '../shared/offlaneFolder';
import { callForPage, type MethodTable, screenHandlers } from './ipc/adapter';

export type OfflaneFolderIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: MethodTable;
  appOrigin: string;
  /** The person's home folder: the suggested folder is made in it, and
   *  every folder is shown from it as "~". Always given: no folder is
   *  assumed. */
  home: string;
  /** Shows the folder dialog over the page's window, opened at `from`,
   *  for choosing a folder or moving it; null when nothing was chosen. */
  chooseFolder: (
    page: WebContents,
    purpose: 'choose' | 'move',
    from: string,
  ) => Promise<string | null>;
  /** Opens a folder in Finder; answers why it couldn't, or ''. */
  reveal: (folder: string) => Promise<string>;
};

/** Which method a kept place is for. */
type Asked = { method: 'folder.choose' | 'folder.move'; pending: Pending };

export interface OfflaneFolderIpc {
  /** Forgets what was kept for a page that went. */
  forgetPage(page: number): void;
}

export function registerOfflaneFolderIpc(
  deps: OfflaneFolderIpcDeps,
): OfflaneFolderIpc {
  const { registry, home } = deps;
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  const suggested = path.join(home, FOLDER_NAME);
  /** A place each page was asked to confirm, by its window's number. */
  const asked = new Map<number, Asked>();

  const call = <T = unknown>(
    page: WebContents,
    method: string,
    params?: unknown,
  ) => callForPage<T>(registry, page, method, params);

  /** Where results are saved, as it is; null if it can't be read. */
  const saveFolder = async (page: WebContents): Promise<string | null> => {
    try {
      const settings = await call<{ downloadDir?: unknown }>(
        page,
        'settings.get',
      );
      const dir = settings?.downloadDir;
      return typeof dir === 'string' && dir.startsWith('/') ? dir : null;
    } catch {
      return null;
    }
  };

  /** The page's view of a folder view from the core. */
  const viewOf = async (
    page: WebContents,
    answer: unknown,
  ): Promise<OfflaneFolderView> =>
    folderView(answer, {
      home,
      suggested,
      saveFolder: folderPathOf(answer) === null ? null : await saveFolder(page),
    });

  const done = async (
    page: WebContents,
    answer: unknown,
    said: string | null = null,
  ): Promise<FolderDone> => ({
    view: await viewOf(page, viewIn(answer)),
    said,
  });

  /**
   * Asks the core what can be done with a picked place, without doing it;
   * does it at once when it is the plain case (an empty folder, or one to
   * be made), and otherwise keeps it for the page to confirm.
   */
  const ask = async (
    page: WebContents,
    method: Asked['method'],
    picked: string,
  ): Promise<FolderChoice> => {
    asked.delete(page.id);
    const answer = await call(page, method, { path: picked });
    const pick = pickOf(answer, home);
    if (pick === null) {
      // Done already, or an answer this app doesn't know: either way the
      // folder is shown as it now stands.
      return {
        done: true,
        view: await viewOf(page, await call(page, 'folder.state')),
        said: null,
      };
    }
    if (pick.ask === null)
      return carryOut(page, { method, pending: pick.pending });
    asked.set(page.id, { method, pending: pick.pending });
    return { done: false, ask: pick.ask };
  };

  /** Uses or moves to a place the core said could be used. */
  const carryOut = async (
    page: WebContents,
    { method, pending }: Asked,
  ): Promise<FolderChoice> => {
    const answer = await call(page, method, {
      path: pending.path,
      use: pending.use,
    });
    return {
      done: true,
      view: await viewOf(page, viewIn(answer)),
      said: method === 'folder.move' ? movedWords(answer, home) : null,
    };
  };

  /** The place kept for this page, for `method`, taken so it is used once. */
  const takeAsked = (page: WebContents, method: Asked['method']): Asked => {
    const kept = asked.get(page.id);
    asked.delete(page.id);
    if (!kept || kept.method !== method) throw new Error(NOTHING_ASKED);
    return kept;
  };

  /** The folder in use, as it is; refused when there is none. */
  const folderNow = async (page: WebContents) => {
    const view = await call(page, 'folder.state');
    const folder = folderPathOf(view);
    if (folder === null) throw new Error(FOLDER_REFUSALS.none);
    return { view, folder };
  };

  handleFrom(OFFLANE_FOLDER_IPC.state, async (page) =>
    viewOf(page, await call(page, 'folder.state')),
  );

  // Storage measures the folder with everything else; only its line is
  // passed on, and never where it is.
  handleFrom(
    OFFLANE_FOLDER_IPC.size,
    async (page): Promise<FolderSize | null> => {
      const report = await call<StorageReport>(page, 'storage.report');
      const item = report?.items?.find(({ id }) => id === 'offlane-folder');
      if (!item || typeof item.size !== 'number') return null;
      return {
        bytes: item.size,
        files: typeof item.files === 'number' ? item.files : null,
      };
    },
  );

  handleFrom(OFFLANE_FOLDER_IPC.chooseSuggested, (page) =>
    ask(page, 'folder.choose', suggested),
  );
  handleFrom(OFFLANE_FOLDER_IPC.choose, async (page) => {
    asked.delete(page.id);
    const picked = await deps.chooseFolder(page, 'choose', home);
    return picked === null ? null : ask(page, 'folder.choose', picked);
  });
  handleFrom(OFFLANE_FOLDER_IPC.confirmChoose, (page) =>
    carryOut(page, takeAsked(page, 'folder.choose')),
  );
  // The dialog opens beside the folder in use, where a new place for it
  // is most likely to be.
  handleFrom(OFFLANE_FOLDER_IPC.move, async (page) => {
    asked.delete(page.id);
    const { folder } = await folderNow(page);
    const picked = await deps.chooseFolder(page, 'move', path.dirname(folder));
    return picked === null ? null : ask(page, 'folder.move', picked);
  });
  handleFrom(OFFLANE_FOLDER_IPC.confirmMove, (page) =>
    carryOut(page, takeAsked(page, 'folder.move')),
  );

  handleFrom(OFFLANE_FOLDER_IPC.useHere, async (page) =>
    done(page, await call(page, 'folder.useHere')),
  );
  // A password is passed to the core and forgotten: it is never kept,
  // logged or put in what the page is told.
  handleFrom(OFFLANE_FOLDER_IPC.setPassword, async (page, raw: unknown) => {
    const password = passwordParam(raw, true);
    const answer = await call<{ note?: unknown }>(page, 'folder.setPassword', {
      password,
    });
    const note = answer?.note;
    return done(page, answer, typeof note === 'string' ? note : null);
  });
  handleFrom(OFFLANE_FOLDER_IPC.unlock, async (page, raw: unknown) =>
    done(
      page,
      await call(page, 'folder.unlock', {
        password: passwordParam(raw, false),
      }),
    ),
  );
  handleFrom(OFFLANE_FOLDER_IPC.check, async (page) => {
    const answer = await call(page, 'folder.check');
    return done(page, answer, checkedWords(answer));
  });
  handleFrom(OFFLANE_FOLDER_IPC.stop, async (page) => {
    asked.delete(page.id);
    return done(page, await call(page, 'folder.stop'));
  });

  // Shown as the launcher's Show Offlane Folder shows it: refused, in its
  // words, while the folder can't be found.
  handleFrom(OFFLANE_FOLDER_IPC.reveal, async (page) => {
    const step = showFolderStep(
      (await call(page, 'folder.state')) as Parameters<
        typeof showFolderStep
      >[0],
    );
    if (step.do === 'settings') throw new Error(FOLDER_REFUSALS.none);
    if (step.do === 'say') throw new Error(step.text);
    if (folderPathOf({ path: step.path }) === null) {
      throw new Error(FOLDER_REFUSALS.none);
    }
    const problem = await deps.reveal(step.path);
    if (problem !== '') throw new Error('The folder couldn’t be shown.');
  });

  // Results go in the folder's own part for them from now on, only while
  // the folder is there and written to: the page says why not otherwise,
  // and the same is refused here whatever the page sends. The core
  // checks the save folder as it checks any, and keeps every result that
  // was saved before where it is.
  handleFrom(OFFLANE_FOLDER_IPC.resultsHere, async (page) => {
    const { view, folder } = await folderNow(page);
    const { state, moving } = view as { state?: unknown; moving?: unknown };
    const refusal = resultsHereRefusal(
      state,
      moving !== null && moving !== undefined,
    );
    if (refusal !== null) throw new Error(refusal);
    await call(page, 'settings.update', {
      downloadDir: path.join(folder, DATA),
    });
    return done(page, await call(page, 'folder.state'));
  });

  return { forgetPage: (page) => void asked.delete(page) };
}
