// SPDX-License-Identifier: GPL-3.0-or-later
// Recipes, for the main window's page: the core keeps, checks and runs them
// (`recipes.*`), and each channel here asks it as the page. What reaches
// the page holds no path. The folder a recipe saves in is named to the page
// by a token this page was given for it, with words to show; a file to read
// a recipe from is chosen in the system's own dialog, shown here; what a run
// saved is told by name, and shown in Finder from here.
//
// A run's topic carries where its results are, so the page is never handed
// it: main follows it and tells the page each run without paths. What a
// recipe does with its results once they are saved (copy them, show them in
// Finder, put them on the Top-Edge Tray) is a face's to do, and this one
// does it only for the runs its own page started.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';

import type { RecipeRunView } from 'offlane-core/shared/recipes/run';
import type { Recipe, RecipeProblem } from 'offlane-core/shared/recipes/types';
import {
  answerForPage,
  askedParams,
  finderParams,
  idParams,
  MAX_PAGE_FILES,
  nameOfPath,
  type PageAnswer,
  type PageFolder,
  type PageImport,
  RECIPES_IPC,
  recipeForPage,
  recipeFromPage,
  type RecipeRunPage,
  runForPage,
  runParams,
} from '../shared/recipes/ipc';
import { savesToAnswerHere } from './savesToPlace';
import { folderLabel } from './connectedApps';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

/** Folders one page may hold tokens for at once; the oldest go first. */
export const MOST_FOLDERS = 64;

/**
 * The folders each page may name, by token: one the person chose in the
 * dialog, or one a recipe it was given saves in. A folder keeps its token
 * while it is held, so a page's recipe goes on naming it however often it
 * is checked; a token is good only for the page it was given to.
 */
export class PageFolders {
  readonly #pages = new Map<number, Map<string, string>>();
  readonly #token: () => string;

  constructor(token: () => string) {
    this.#token = token;
  }

  /** The token `page` names `folder` by, made if it has none. */
  tokenOf(page: number, folder: string): string {
    const held = this.#pages.get(page) ?? new Map<string, string>();
    this.#pages.set(page, held);
    for (const [token, one] of held) {
      if (one !== folder) continue;
      // Held again, so it is the newest.
      held.delete(token);
      held.set(token, folder);
      return token;
    }
    const token = this.#token();
    held.set(token, folder);
    while (held.size > MOST_FOLDERS) {
      held.delete(held.keys().next().value as string);
    }
    return token;
  }

  /** The folder `token` names for `page`, or null. */
  folderOf(page: number, token: unknown): string | null {
    if (typeof token !== 'string') return null;
    return this.#pages.get(page)?.get(token) ?? null;
  }

  forget(page: number): void {
    this.#pages.delete(page);
  }
}

/** A file a page names for a run: a path only the preload sees, for one
 *  the person dropped or picked, or a saved file's token. */
export function runFiles(files: unknown) {
  if (
    !Array.isArray(files) ||
    files.length === 0 ||
    files.length > MAX_PAGE_FILES
  ) {
    throw new Error('Invalid request');
  }
  return files.map((file) => {
    if (typeof file === 'string' && file.startsWith('/')) {
      return { picked: file };
    }
    const token = (file as { token?: unknown } | null)?.token;
    if (typeof token === 'string' && token.length <= 64) return { token };
    throw new Error('Invalid request');
  });
}

/** How many ended runs are kept, to act on one whose end was told before
 *  its start was answered. */
const ENDED_KEPT = 32;

/**
 * Carries out what a recipe does with its results, for the runs the page
 * started: once, as each ends with something saved. Told every run the
 * core tells of; the others are the faces' that started them.
 */
export class RunEnds {
  readonly #own = new Set<string>();
  readonly #ended = new Map<string, RecipeRunView>();
  readonly #act: (view: RecipeRunView) => void;

  constructor(act: (view: RecipeRunView) => void) {
    this.#act = act;
  }

  /** A run the page started. */
  started(run: string): void {
    const ended = this.#ended.get(run);
    if (ended) {
      this.#ended.delete(run);
      this.#finish(ended);
    } else this.#own.add(run);
  }

  /** A run moved on, whoever started it. */
  told(view: RecipeRunView): void {
    if (view.state === 'running') return;
    if (this.#own.delete(view.id)) {
      this.#finish(view);
      return;
    }
    this.#ended.set(view.id, view);
    while (this.#ended.size > ENDED_KEPT) {
      this.#ended.delete(this.#ended.keys().next().value as string);
    }
  }

  #finish(view: RecipeRunView): void {
    // One stopped on purpose leaves the clipboard and Finder alone.
    if (view.state === 'cancelled') return;
    if (view.results.length > 0 && view.then.length > 0) this.#act(view);
  }
}

export type RecipesIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** The person's home folder, which folders are shown from as "~". */
  home: string;
  /** A token no one can guess. */
  token: () => string;
  /** The system's folder dialog over the page's window; null for none. */
  chooseFolder: (page: WebContents) => Promise<string | null>;
  /** The system's open dialog for a recipe's file; null for none. */
  chooseFile: (page: WebContents) => Promise<string | null>;
  /** Shows a file in Finder. */
  reveal: (file: string) => void;
  /** Copies files, as Finder's Copy does. */
  copy: (files: readonly string[]) => Promise<unknown>;
  /** Puts files on the Top-Edge Tray. */
  tray: (files: readonly string[]) => Promise<unknown>;
  /** Tells the main window's page a run, as it may see it. */
  send: (run: RecipeRunPage) => void;
  /** Follows the core's runs, as it tells them. */
  onRun: (listener: (view: RecipeRunView) => void) => void;
  log?: (line: string) => void;
};

export function registerRecipesIpc(deps: RecipesIpcDeps) {
  const { registry, ipcHandle, home } = deps;
  const log = deps.log ?? ((line: string) => console.warn(`[recipes] ${line}`));
  const { handleFrom } = screenHandlers(deps);
  const folders = new PageFolders(deps.token);
  const forPage = (page: WebContents) => (recipe: Recipe) =>
    recipeForPage(
      recipe,
      (folder) => folders.tokenOf(page.id, folder),
      (folder) => folderLabel(folder, home),
    );
  const fromPage = (page: WebContents, raw: unknown) =>
    recipeFromPage(raw, (token) => folders.folderOf(page.id, token));
  const call = <T>(page: WebContents, method: string, params?: unknown) =>
    callForPage<T>(registry, page, method, params);

  const ends = new RunEnds((view) => {
    const then = new Set(view.then);
    const failed = (what: string) => (error: unknown) =>
      log(`A recipe’s results couldn’t be ${what}: ${String(error)}`);
    if (then.has('reveal')) {
      try {
        deps.reveal(view.results[0]);
      } catch (error) {
        failed('shown')(error);
      }
    }
    if (then.has('copy')) {
      deps.copy(view.results).catch(failed('copied'));
    }
    if (then.has('tray')) {
      deps.tray(view.results).catch(failed('put on the tray'));
    }
  });
  deps.onRun((view) => {
    ends.told(view);
    deps.send(runForPage(view));
  });

  ipcHandle(RECIPES_IPC.list, 'recipes.list');
  handleFrom(RECIPES_IPC.get, async (page, id: unknown) => {
    const got = await call<{ recipe: Recipe; problem: RecipeProblem | null }>(
      page,
      'recipes.get',
      idParams(id),
    );
    return { recipe: forPage(page)(got.recipe), problem: got.problem };
  });
  handleFrom(
    RECIPES_IPC.check,
    async (page, raw: unknown): Promise<PageAnswer> =>
      answerForPage(
        await call(page, 'recipes.check', { recipe: fromPage(page, raw) }),
        forPage(page),
      ),
  );
  handleFrom(
    RECIPES_IPC.save,
    async (page, raw: unknown): Promise<PageAnswer> =>
      answerForPage(
        await call(page, 'recipes.save', { recipe: fromPage(page, raw) }),
        forPage(page),
      ),
  );
  ipcHandle(RECIPES_IPC.remove, 'recipes.remove', idParams);
  // The file comes from the dialog alone; the core reads it as untrusted,
  // drops any folder it names, and keeps nothing until the page saves it.
  handleFrom(
    RECIPES_IPC.importFile,
    async (page): Promise<PageImport | null> => {
      const file = await deps.chooseFile(page);
      if (file === null) return null;
      const read = await call<
        | { ok: true; recipe: Recipe; dropped: boolean }
        | { ok: false; problem: RecipeProblem }
      >(page, 'recipes.import', { file: { picked: file } });
      return read.ok
        ? {
            ok: true,
            recipe: forPage(page)(read.recipe),
            dropped: read.dropped,
          }
        : read;
    },
  );
  // Written to a new file in the save folder, shown in Finder: the page is
  // told only its name.
  handleFrom(RECIPES_IPC.exportFile, async (page, id: unknown) => {
    const { path } = await call<{ path: string }>(
      page,
      'recipes.export',
      idParams(id),
    );
    deps.reveal(path);
    return { name: nameOfPath(path) };
  });
  handleFrom(
    RECIPES_IPC.chooseFolder,
    async (page): Promise<PageFolder | null> => {
      const folder = await deps.chooseFolder(page);
      if (folder === null) return null;
      return {
        folder: folders.tokenOf(page.id, folder),
        label: folderLabel(folder, home),
      };
    },
  );
  handleFrom(
    RECIPES_IPC.run,
    async (
      page,
      id: unknown,
      files: unknown,
      asked: unknown,
    ): Promise<RecipeRunPage> => {
      const view = await call<RecipeRunView>(page, 'recipes.run', {
        ...idParams(id),
        files: runFiles(files),
        asked: askedParams(asked),
      });
      ends.started(view.id);
      return runForPage(view);
    },
  );
  // Where a run would save its results, said before it starts: the core
  // answers by the recipe's own Results choice and the rules a run uses.
  // Its answer names each file again, by its path for one dropped or
  // picked, so the page is given only where each goes and why.
  ipcHandle(
    RECIPES_IPC.saveTargets,
    'recipes.saveTargets',
    (id, files) => ({ ...idParams(id), files: runFiles(files) }),
    savesToAnswerHere,
  );
  handleFrom(RECIPES_IPC.runs, async (page) => {
    const { runs } = await call<{ runs: RecipeRunView[] }>(
      page,
      'recipes.runs',
    );
    return { runs: runs.map(runForPage) };
  });
  ipcHandle(RECIPES_IPC.finder, 'recipes.finder');
  ipcHandle(RECIPES_IPC.setFinder, 'recipes.setFinder', finderParams);
  ipcHandle(RECIPES_IPC.cancelRun, 'recipes.cancelRun', runParams);
  ipcHandle(RECIPES_IPC.undoRun, 'recipes.undoRun', runParams);
  // Where a run saved is looked up afresh, so only a run the core still
  // keeps, and what it saved, can be shown.
  handleFrom(RECIPES_IPC.revealRun, async (page, run: unknown) => {
    const { run: id } = runParams(run);
    const { runs } = await call<{ runs: RecipeRunView[] }>(
      page,
      'recipes.runs',
    );
    const found = runs.find((one) => one.id === id);
    if (!found || found.results.length === 0) {
      throw new Error('That run’s results aren’t there any more');
    }
    deps.reveal(found.results[0]);
  });

  return {
    /** Lets go of the folders a page was given, as it goes. */
    forgetPage: (page: number) => folders.forget(page),
  };
}
