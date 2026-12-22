// SPDX-License-Identifier: GPL-3.0-or-later
// The Offlane folder, for the main window's page: choosing it on a new
// install's first start, from Home for an install set up before, and from
// Settings › Offlane Folder, which also moves, checks and stops it. The
// core owns the folder (`folder.*`); each channel here asks it as the page.
//
// The page never names a folder. Offlane suggests one, or the person
// chooses one in macOS's own dialog, shown here; the core judges it, and
// main keeps it for that page, telling the page only words. Use This Folder
// then uses the one main kept, so a page can't make the core use any other.
// A place to move the folder to is kept the same way, for Move Here.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, OpenDialogOptions, WebContents } from 'electron';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import {
  FOLDER_REFUSALS,
  type FolderPick,
  OLD_NOTES,
} from 'offlane-core/shared/folder/api';
import { showFolderStep } from 'offlane-core/shared/folder/launcherCommands';
import { DEFAULT_CLASH } from 'offlane-core/shared/folder/opening';
import { DATA, FOLDER_NAME } from 'offlane-core/shared/folder/layout';
import { within } from 'offlane-core/shared/folder/pick';
import type { StorageReport } from 'offlane-core/shared/storage';
import {
  checkedWords,
  chosenViewOf,
  type FolderDetailsView,
  folderDetailsView,
  type FolderDone,
  folderPageView,
  folderPathOf,
  type FolderSize,
  movedWords,
  notAnOfflaneFolder,
  NOTHING_TO_MOVE,
  NOTHING_TO_USE,
  OFFLANE_FOLDER_IPC,
  oldNote,
  passwordChangeParam,
  passwordParam,
  pickOf,
  pickView,
  resultsBackWords,
  resultsHereRefusal,
  resultsNotBackWords,
  type SaveResults,
  saveResultsOf,
  severalOfflaneFolders,
  viewIn,
} from '../shared/offlaneFolder';
import { openChoiceParam } from '../shared/folderOpening';
import { folderWords } from '../shared/recordings';
import { scriptsInFolder } from '../shared/launcher/scriptsFolder';
import { DEV_DATA_NAME } from './core';
import { setDownloadDir } from './downloadDir';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

/** What the dialog is for: a new folder, one made before, or a place to
 *  move the folder to. */
export type FolderDialog = 'new' | 'existing' | 'move';

/** Where the folder dialog opens, and what it says. */
export type FolderDialogPlace = {
  /** The folder it opens at, for a move. */
  from?: string;
  /** Whether results stay where they are now, as they do for an install
   *  set up before: the dialog for a new folder then doesn't promise them
   *  to it. */
  keepsResults?: boolean;
};

/**
 * What the folder dialog shows for `kind`, opened at `place.from` or the
 * home folder. The dialog for a new folder says what is saved in it, which
 * leaves results out where they stay where they are now.
 */
export function folderDialogOptions(
  kind: FolderDialog,
  place: FolderDialogPlace,
  home: string,
): OpenDialogOptions {
  if (kind === 'move') {
    return {
      title: 'Move Your Offlane Folder',
      message:
        'Your Offlane folder is copied here and checked before it’s used.',
      buttonLabel: 'Move Here',
      defaultPath: place.from ?? home,
      properties: ['openDirectory', 'createDirectory'],
    };
  }
  if (kind === 'new') {
    return {
      title: 'Choose a Folder for Offlane',
      message: place.keepsResults
        ? 'Your settings and everything you make are saved here.'
        : 'Your results, settings and everything you make are saved here.',
      buttonLabel: 'Choose',
      defaultPath: home,
      properties: ['openDirectory', 'createDirectory'],
    };
  }
  return {
    title: 'Choose Your Offlane Folder',
    message: 'Choose the Offlane folder you copied to this Mac.',
    buttonLabel: 'Choose',
    defaultPath: home,
    properties: ['openDirectory'],
  };
}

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
  /** Shows the folder dialog over the page's window, as
   *  `folderDialogOptions` says for `kind` and `place`; null when the
   *  person chose nothing. */
  chooseFolder: (
    page: WebContents,
    kind: FolderDialog,
    place: FolderDialogPlace,
  ) => Promise<string | null>;
  /** Opens a folder in Finder; answers why it couldn't, or ''. */
  reveal: (folder: string) => Promise<string>;
  /** The names of the folders right inside `folder`, as `subfoldersOf`
   *  reads them; given by tests. */
  subfolders?: (folder: string) => Promise<string[]>;
  /** Writes down what went wrong where nobody is waiting for it. */
  log?: (line: string) => void;
  /** Tells the main window's page the save folder now in use, as words,
   *  when it is changed here: Preferences shows it too. */
  saveFolderChanged?: (words: string) => void;
};

/**
 * The folder Offlane suggests: `Offlane` in the home folder, or for a
 * development run that keeps its data apart, a folder of its own beside
 * it, so the two never share one.
 */
export const suggestedFolder = (home: string, development: boolean): string =>
  path.join(home, development ? DEV_DATA_NAME : FOLDER_NAME);

/** The most folders inside a folder picked to open that are judged, to
 *  find the Offlane folder the person copied into it. */
export const MAX_LOOKED_IN = 64;

/**
 * The names of the folders right inside `folder`, by name: only folders,
 * never a link to one, and none the Finder hides, as the person can't have
 * meant one they can't see.
 */
export async function subfoldersOf(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'en-GB'));
}

export interface OfflaneFolderIpc {
  /** Forgets what was kept for a page that went. */
  forgetPage(page: number): void;
}

/**
 * A place kept for a page: a folder to use, or one to move the folder to.
 * `picked` is the folder the core judged, which is sent back with `use`:
 * where it holds other things, `pick.path` is the folder the core will
 * make inside it, which judged alone is somewhere else.
 */
type Kept = { for: 'use' | 'move'; pick: FolderPick; picked: string };

export function registerOfflaneFolderIpc(
  deps: OfflaneFolderIpcDeps,
): OfflaneFolderIpc {
  const { ipcHandle, registry, home } = deps;
  const log = deps.log ?? (() => {});
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  const view = (answer: unknown) => folderPageView(answer, home);

  /** The folder Stop Using just let go of, for as long as no other is
   *  used: it is the one suggested then, rather than the folder Offlane
   *  suggests on a new install, as it is the one the person most likely
   *  wants back. Kept here alone, and forgotten as a folder is used. */
  let left: string | null = null;
  /** The folder suggested now, as it is. */
  const suggested = () => left ?? deps.suggested;

  /** The place each page was last shown, by its window's number. Only the
   *  last is kept: a page uses, or moves to, the place it is showing. */
  const shown = new Map<number, Kept>();
  const call = <T = unknown>(
    page: WebContents,
    method: string,
    params?: unknown,
  ) => callForPage<T>(registry, page, method, params);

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
  /** Keeps `pick` for the page, and tells it the pick. `chosen` is the
   *  folder the person chose, where the pick was found inside it. */
  const keep = (
    page: WebContents,
    pick: FolderPick,
    use: Kept['for'],
    picked: string,
    chosen?: string,
  ) => {
    shown.set(page.id, { for: use, pick, picked });
    return pickView(pick, home, chosen);
  };
  /** The place kept for this page for `use`, or null. */
  const kept = (page: WebContents, use: Kept['for']) => {
    const place = shown.get(page.id);
    return place?.for === use ? place : null;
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

  // With whether the launcher's scripts folder is the folder's own, for
  // Settings › Launcher, which is told neither path. Not knowing is no.
  ipcHandle(
    OFFLANE_FOLDER_IPC.state,
    'folder.state',
    () => ({}),
    async (answer, more) => {
      const page = view(answer);
      const folder = folderPathOf(answer);
      if (folder === null) return page;
      const settings = (await more('launcher.settings.get').catch(
        () => null,
      )) as { scriptsFolder?: unknown } | null;
      return scriptsInFolder(folder, settings?.scriptsFolder)
        ? { ...page, scriptsInFolder: true as const }
        : page;
    },
  );

  // The folder just let go of, as the core judges it now. One it can't
  // judge, as it was moved or deleted since, is suggested no more, and the
  // usual one is suggested in its place.
  handleFrom(OFFLANE_FOLDER_IPC.suggest, async (page) => {
    const folder = suggested();
    if (folder !== deps.suggested) {
      const pick = await judge(page, folder).catch(() => null);
      if (pick !== null) return keep(page, pick, 'use', folder);
      left = null;
    }
    return keep(page, await judge(page, deps.suggested), 'use', deps.suggested);
  });

  // A closed dialog keeps the folder shown before, which the page still
  // shows.
  // Its words leave results out where they stay where they are, as Use
  // This Folder will leave them.
  handleFrom(OFFLANE_FOLDER_IPC.change, async (page) => {
    const keepsResults = !(await firstStart(page));
    const folder = await deps.chooseFolder(page, 'new', { keepsResults });
    if (folder === null) return null;
    return keep(page, await judge(page, folder), 'use', folder);
  });

  /**
   * The Offlane folders among the folders right inside `folder`, each as
   * the core judges it, for a folder picked that isn't one itself: the
   * person may have chosen the folder they copied it into. Only folders the
   * Finder shows are looked at, never a link, and only the first
   * `MAX_LOOKED_IN` by name, so a folder full of others answers soon. One
   * the core refuses, or can't judge, isn't one.
   */
  const offlaneInside = async (page: WebContents, folder: string) => {
    const names = await (deps.subfolders ?? subfoldersOf)(folder).catch(
      () => [] as string[],
    );
    const found: { pick: FolderPick; picked: string }[] = [];
    for (const name of names.slice(0, MAX_LOOKED_IN)) {
      const picked = path.join(folder, name);
      const pick = await judge(page, picked).catch(() => null);
      if (pick?.use === 'open') found.push({ pick, picked });
    }
    return found;
  };

  // A folder copied from another Mac. One picked that holds an Offlane
  // folder stands for it, whether the core found it by its name or it is
  // the only one inside; anything else isn't one, and is named as it is
  // said so.
  handleFrom(OFFLANE_FOLDER_IPC.open, async (page) => {
    const folder = await deps.chooseFolder(page, 'existing', {});
    if (folder === null) return null;
    const pick = await judge(page, folder);
    if (pick.use === 'open') return keep(page, pick, 'use', folder);
    if (pick.use === 'inside' && pick.found !== undefined) {
      const inside = await judge(page, pick.found);
      if (inside.use === 'open') {
        return keep(page, inside, 'use', pick.found, folder);
      }
    }
    const where = folderWords(folder, home);
    const found = pick.use === 'make' ? [] : await offlaneInside(page, folder);
    if (found.length > 1) throw new Error(severalOfflaneFolders(where));
    if (found.length === 0) throw new Error(notAnOfflaneFolder(where));
    return keep(page, found[0].pick, 'use', found[0].picked, folder);
  });

  // Uses the folder the page was shown, as it was judged: the core refuses
  // it if it has changed since. It is kept until it is used, so a refusal
  // that passes (the folder busy a moment, a password mistyped) can be tried
  // again.
  //
  // An Offlane folder already is opened as the page chose: what is done
  // where this Mac and the folder both have the same thing (Keep Both
  // unless it said otherwise), whether this Mac is set up like the one that
  // used it, where that Mac's own settings are in the folder, and the
  // folder's password, where it has one. The password goes straight to the
  // core, which keeps only the key it opens, in this Mac's Keychain; it is
  // never kept here or answered back.
  handleFrom(OFFLANE_FOLDER_IPC.use, async (page, raw: unknown) => {
    const choice = openChoiceParam(raw, passwordParam);
    const place = kept(page, 'use');
    if (place === null) throw new Error(NOTHING_TO_USE);
    const { pick, picked } = place;
    if (choice !== null && pick.use !== 'open') {
      throw new Error(FOLDER_REFUSALS.notOpen);
    }
    const inside = pick.use === 'open' ? pick.inside : undefined;
    const opening =
      pick.use === 'open'
        ? {
            clash: choice?.clash ?? DEFAULT_CLASH,
            ...(choice?.setUpLike &&
              inside?.setUpLike === true && { setUpLike: true }),
            ...(choice?.password !== undefined &&
              inside?.locked !== false && { password: choice.password }),
          }
        : {};
    const newInstall = await firstStart(page);
    const chosen = chosenViewOf(
      // The folder picked, which the core judges again as it was: the
      // core makes its own folder inside it where it holds other things.
      await callForPage(registry, page, 'folder.choose', {
        path: picked,
        use: pick.use,
        ...opening,
      }),
    );
    const folder = folderPathOf(chosen);
    if (chosen === null || folder === null) {
      throw new Error('The Offlane folder couldn’t be used.');
    }
    shown.delete(page.id);
    left = null;
    if (newInstall) {
      // The core has made `data` in it. Should the save folder not change,
      // results still go where they went, and Settings says where.
      await setDownloadDir(
        {
          call: (method, params) => callForPage(registry, page, method, params),
          home,
          changed: deps.saveFolderChanged,
        },
        path.join(folder, DATA),
      ).catch(() => log('Results still go to the save folder they had.'));
    }
    return view(chosen);
  });

  /** Sets the folder's password, and answers with the note the core says
   *  once it is made. Both passwords go straight to the core, and neither
   *  is kept here or answered back. */
  const setPassword = async (
    page: WebContents,
    params: { password: string; current?: string },
  ) => {
    const answer = await callForPage<{ view?: unknown; note?: unknown }>(
      registry,
      page,
      'folder.setPassword',
      params,
    );
    return {
      view: view(answer?.view),
      note: typeof answer?.note === 'string' ? answer.note : '',
    };
  };

  handleFrom(OFFLANE_FOLDER_IPC.setPassword, async (page, raw: unknown) =>
    setPassword(page, { password: passwordParam(raw) }),
  );

  // A new password for a folder that has one. The core checks the current
  // one whenever it is given; without it, only a Mac that keeps the
  // folder's key can set a new one, which is how a forgotten password is
  // put right.
  handleFrom(OFFLANE_FOLDER_IPC.changePassword, async (page, raw: unknown) =>
    setPassword(page, passwordChangeParam(raw)),
  );

  ipcHandle(
    OFFLANE_FOLDER_IPC.unlock,
    'folder.unlock',
    (raw: unknown) => ({ password: passwordParam(raw) }),
    view,
  );

  // ---- Settings › Offlane Folder

  /** Where results are saved, as it is; null if it can't be read. */
  const saveFolder = async (page: WebContents): Promise<string | null> => {
    try {
      const settings = await call<{ downloadDir?: unknown }>(
        page,
        'settings.get',
      );
      const dir = settings?.downloadDir;
      return typeof dir === 'string' && path.isAbsolute(dir) ? dir : null;
    } catch {
      return null;
    }
  };

  /** Where Settings › Launcher › Save Results puts results, as it is; not
   *  known where it can't be read, or there is no launcher to say. */
  const saveResults = async (page: WebContents): Promise<SaveResults> =>
    saveResultsOf(await call(page, 'launcher.settings.get').catch(() => null));

  /** What Settings is told of a folder view from the core. With Save
   *  Results, read each time, so what the page says of where results go
   *  follows it, with a folder in use and without one. */
  const details = async (
    page: WebContents,
    answer: unknown,
  ): Promise<FolderDetailsView> => {
    // Asked together, so the page waits for the slower of the two only.
    const [folder, results] = await Promise.all([
      folderPathOf(answer) === null ? null : saveFolder(page),
      saveResults(page),
    ]);
    return folderDetailsView(answer, {
      home,
      suggested: suggested(),
      suggestedLeft: left !== null,
      saveFolder: folder,
      saveResults: results,
    });
  };

  /** What an action answers. What is said may be worked out from Save
   *  Results as the view has it, so the two never say different things. */
  const done = async (
    page: WebContents,
    answer: unknown,
    said: string | null | ((saveResults: SaveResults) => string) = null,
  ): Promise<FolderDone> => {
    const view = await details(page, viewIn(answer));
    return {
      view,
      said: typeof said === 'function' ? said(view.saveResults) : said,
    };
  };

  /** The folder in use, as it is; refused when there is none. */
  const folderNow = async (page: WebContents) => {
    const answer = await call(page, 'folder.state');
    const folder = folderPathOf(answer);
    if (folder === null) throw new Error(FOLDER_REFUSALS.none);
    return { answer, folder };
  };

  handleFrom(OFFLANE_FOLDER_IPC.details, async (page) =>
    details(page, await call(page, 'folder.state')),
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

  // The dialog opens beside the folder in use, where a new place for it is
  // most likely to be. The core judges the place without moving anything,
  // and main keeps it until the person says Move Here. A closed dialog
  // forgets the place shown before, as the page stops asking about it.
  handleFrom(OFFLANE_FOLDER_IPC.move, async (page) => {
    if (kept(page, 'move') !== null) shown.delete(page.id);
    const { folder } = await folderNow(page);
    const picked = await deps.chooseFolder(page, 'move', {
      from: path.dirname(folder),
    });
    if (picked === null) return null;
    const pick = pickOf(await call(page, 'folder.move', { path: picked }));
    if (pick === null) throw new Error('The folder can’t be moved there.');
    return keep(page, pick, 'move', picked);
  });

  // Moves the folder to the place kept, as it was judged: the core refuses
  // it if it has changed since. It is kept until the move is done, so a
  // refusal that passes can be tried again.
  handleFrom(OFFLANE_FOLDER_IPC.confirmMove, async (page) => {
    const place = kept(page, 'move');
    if (place === null) throw new Error(NOTHING_TO_MOVE);
    const answer = await call(page, 'folder.move', {
      path: place.picked,
      use: place.pick.use,
    });
    shown.delete(page.id);
    return done(page, answer, movedWords(answer));
  });

  handleFrom(OFFLANE_FOLDER_IPC.useHere, async (page) =>
    done(page, await call(page, 'folder.useHere')),
  );
  handleFrom(OFFLANE_FOLDER_IPC.check, async (page) => {
    const answer = await call(page, 'folder.check');
    return done(page, answer, checkedWords(answer));
  });
  // Results saved inside the folder would go on being saved there once it
  // is no longer used, which the person would expect to stop with it. The
  // core gives them their place back as it lets the folder go: where they
  // were saved before the folder was used, or else the Download Folder
  // Offlane starts with. Main changes nothing of it, so the core alone
  // decides where results go, and only says where that is now. Results
  // saved anywhere else stay where they are.
  handleFrom(OFFLANE_FOLDER_IPC.stop, async (page) => {
    shown.delete(page.id);
    // A folder whose state can't be read is still let go of: only where
    // results go is then left as it was.
    const folder = folderPathOf(
      await call(page, 'folder.state').catch(() => null),
    );
    const saved = folder === null ? null : await saveFolder(page);
    const answer = await call(page, 'folder.stop');
    if (folder !== null) left = folder;
    if (folder === null || saved === null || !within(saved, folder)) {
      return done(page, answer);
    }
    // Where they go now can't be read: nothing is said, rather than a
    // place that may be wrong.
    const now = await saveFolder(page);
    if (now === null) return done(page, answer);
    if (within(now, folder)) {
      log('Results still go to the stopped folder’s save folder.');
      return done(page, answer, (save) =>
        resultsNotBackWords(folderWords(now, home), save),
      );
    }
    return done(page, answer, (save) =>
      resultsBackWords(folderWords(now, home), save),
    );
  });

  // Shown as the launcher's Show Offlane Folder shows it: refused, in its
  // words, while the folder can't be found.
  handleFrom(OFFLANE_FOLDER_IPC.reveal, async (page) => {
    const step = showFolderStep(
      (await call(page, 'folder.state')) as Parameters<
        typeof showFolderStep
      >[0],
    );
    if (step.do === 'choose') throw new Error(FOLDER_REFUSALS.none);
    if (step.do === 'say') throw new Error(step.text);
    if (folderPathOf({ path: step.path }) === null) {
      throw new Error(FOLDER_REFUSALS.none);
    }
    const problem = await deps.reveal(step.path);
    if (problem !== '') throw new Error('The folder couldn’t be shown.');
  });

  // Results go in the folder's own part for them from now on, only while
  // the folder is there and written to: the page says why not otherwise,
  // and the same is refused here whatever the page sends. The core checks
  // the save folder as it checks any, and keeps every result that was
  // saved before where it is.
  handleFrom(OFFLANE_FOLDER_IPC.resultsHere, async (page) => {
    const { answer, folder } = await folderNow(page);
    const { state, moving } = answer as { state?: unknown; moving?: unknown };
    const refusal = resultsHereRefusal(
      state,
      moving !== null && moving !== undefined,
    );
    if (refusal !== null) throw new Error(refusal);
    await setDownloadDir(
      {
        call: (method, params) => call(page, method, params),
        home,
        changed: deps.saveFolderChanged,
      },
      path.join(folder, DATA),
    );
    return done(page, await call(page, 'folder.state'));
  });

  // The old copy of a moved folder. The core keeps where it is, and puts
  // only that same folder in the Trash; the page names nothing, so it can't
  // have anything else put there. What is said is one of the core's known
  // notes, which name no place, or else what was asked for.
  const oldDone = async (
    page: WebContents,
    answer: unknown,
    fallback: string,
  ) => done(page, answer, oldNote(answer, fallback));
  handleFrom(OFFLANE_FOLDER_IPC.trashOld, async (page) =>
    oldDone(page, await call(page, 'folder.trashOld'), OLD_NOTES.trashed),
  );
  handleFrom(OFFLANE_FOLDER_IPC.keepOld, async (page) =>
    oldDone(page, await call(page, 'folder.keepOld'), OLD_NOTES.kept),
  );

  return { forgetPage: (page) => void shown.delete(page) };
}
