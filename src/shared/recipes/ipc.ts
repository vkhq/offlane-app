// SPDX-License-Identifier: GPL-3.0-or-later
// Recipes, as the main window's page and the app's main speak of them. The
// core keeps, checks and runs recipes (`recipes.*`); main asks it as the
// page and hands the page only what it may hold. A page never gets a path:
// the folder a recipe saves in reaches it as a token main gave it and words
// to show ("~/Movies/Out"), and what a run saved as the files' names alone.
// A recipe never holds or asks for a password, so nothing here carries one.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import type { RecipeRunView } from 'offlane-core/shared/recipes/run';
import {
  isRecipeId,
  MAX_RECIPE_BYTES,
  MAX_STEPS,
  type Recipe,
  type RecipeEnd,
  type RecipeProblem,
  type RecipeSummary,
  type Values,
} from 'offlane-core/shared/recipes/types';
import type { SavedFile } from 'offlane-core/shared/types';
import type { PageSaveTargets } from '../savesTo';

export const RECIPES_IPC = {
  list: 'recipes:list',
  get: 'recipes:get',
  check: 'recipes:check',
  save: 'recipes:save',
  remove: 'recipes:remove',
  /** The system's open dialog, then the file it chose read as a recipe. */
  importFile: 'recipes:import-file',
  /** Writes a recipe to a file in the save folder and shows it in Finder. */
  exportFile: 'recipes:export-file',
  /** The system's folder dialog, for where a recipe saves its results. */
  chooseFolder: 'recipes:choose-folder',
  run: 'recipes:run',
  /** Where a run on the files given would save its results, before it. */
  saveTargets: 'recipes:save-targets',
  runs: 'recipes:runs',
  cancelRun: 'recipes:cancel-run',
  undoRun: 'recipes:undo-run',
  /** Shows what a run saved in Finder. */
  revealRun: 'recipes:reveal-run',
  /** The recipes shown in Finder's right-click menu, by id. */
  finder: 'recipes:finder',
  /** Shows a kept recipe in Finder's right-click menu, or takes it out. */
  setFinder: 'recipes:set-finder',
  /** main → page: a run moved on, as RecipeRunPage. */
  runChanged: 'recipes:run-changed',
} as const;

/** A folder as the page holds it: a token main gave this page for it, and
 *  how it reads. */
export type PageFolder = { folder: string; label: string };

/** A recipe's end as the page holds it: its folder by token. */
export type PageEnd = Omit<RecipeEnd, 'save'> & {
  save: 'settings' | 'beside' | PageFolder;
};

/** A recipe as the page holds it. */
export type PageRecipe = Omit<Recipe, 'end'> & { end: PageEnd };

/** A recipe checked or kept, or why it isn't sound. */
export type PageAnswer =
  | { ok: true; recipe: PageRecipe }
  | { ok: false; problem: RecipeProblem };

/** A recipe read from a file, shown before it is kept: its folder, if it
 *  named one, was dropped, and its results go where Settings says. */
export type PageImport =
  | { ok: true; recipe: PageRecipe; dropped: boolean }
  | { ok: false; problem: RecipeProblem };

/** A run as the page sees it: what it saved by name only. */
export type RecipeRunPage = Omit<RecipeRunView, 'results'> & {
  results: string[];
};

/** What Undo of a run did: how many files went to the Trash, and how many
 *  were left. `theirs` of those left are unchanged, left only because
 *  another run made them too or was run on them; not there when none are. */
export interface UndoneRun {
  moved: number;
  left: number;
  theirs?: number;
}

/** `window.recipes`: the Recipes page and Save as Recipe. */
export interface RecipesApi {
  list(): Promise<{ recipes: RecipeSummary[] }>;
  get(
    id: string,
  ): Promise<{ recipe: PageRecipe; problem: RecipeProblem | null }>;
  check(recipe: PageRecipe): Promise<PageAnswer>;
  save(recipe: PageRecipe): Promise<PageAnswer>;
  remove(id: string): Promise<void>;
  /** Null when the person chose no file. */
  importFile(): Promise<PageImport | null>;
  /** The name of the file written; it is shown in Finder. */
  exportFile(id: string): Promise<{ name: string }>;
  /** Null when the person chose no folder. */
  chooseFolder(): Promise<PageFolder | null>;
  /** Runs a kept recipe on files dropped or picked here, or saved ones. */
  run(
    id: string,
    files: readonly (File | SavedFile)[],
    asked?: readonly (Values | null)[],
  ): Promise<RecipeRunPage>;
  /** Where a run of a kept recipe on these files would save its results,
   *  as its own Results choice says: never a folder. */
  saveTargets(
    id: string,
    files: readonly (File | SavedFile)[],
  ): Promise<PageSaveTargets>;
  runs(): Promise<{ runs: RecipeRunPage[] }>;
  cancelRun(run: string): Promise<void>;
  undoRun(run: string): Promise<UndoneRun>;
  revealRun(run: string): Promise<void>;
  /** The ids of the recipes in Finder's right-click menu. */
  finder(): Promise<{ ids: string[] }>;
  /** Shows a kept recipe in Finder's right-click menu, or takes it out. */
  setFinder(id: string, on: boolean): Promise<void>;
  onRun(listener: (run: RecipeRunPage) => void): () => void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A recipe's id from the page, or refused. */
export function idParams(id: unknown): { id: string } {
  if (!isRecipeId(id)) throw new Error('Invalid request');
  return { id };
}

/** A recipe's id and whether it shows in Finder, from the page. */
export function finderParams(
  id: unknown,
  on: unknown,
): { id: string; on: boolean } {
  if (typeof on !== 'boolean') throw new Error('Invalid request');
  return { ...idParams(id), on };
}

/** A run's id as the core gives it. */
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A run's id from the page, or refused. */
export function runParams(run: unknown): { run: string } {
  if (typeof run !== 'string' || !RUN_ID.test(run)) {
    throw new Error('Invalid request');
  }
  return { run };
}

/** The most files one run from the page names. */
export const MAX_PAGE_FILES = 500;

/** Values asked for at a run, by step, from the page: only their shape is
 *  looked at here, as the core checks each against its tool. */
export function askedParams(asked: unknown): (Values | null)[] {
  if (asked === undefined || asked === null) return [];
  if (!Array.isArray(asked) || asked.length > MAX_STEPS) {
    throw new Error('Invalid request');
  }
  return asked.map((values) => {
    if (values === null || values === undefined) return null;
    if (!isObject(values) || Object.keys(values).length > 64) {
      throw new Error('Invalid request');
    }
    return Object.fromEntries(Object.entries(values)) as Values;
  });
}

/**
 * A recipe as the page sent it, with its folder's token swapped for the
 * folder main gave the page that token for: only its size and the folder
 * are looked at here, as the core reads the rest as untrusted. A token
 * this page wasn't given is refused in words the page shows.
 */
export function recipeFromPage(
  raw: unknown,
  folderOf: (token: unknown) => string | null,
): unknown {
  if (!isObject(raw)) throw new Error('Invalid request');
  let size: number;
  try {
    size = JSON.stringify(raw).length;
  } catch {
    throw new Error('Invalid request');
  }
  if (size > MAX_RECIPE_BYTES) throw new Error('That recipe is too large');
  const end = raw.end;
  if (!isObject(end) || !isObject(end.save)) return raw;
  const folder = folderOf(end.save.folder);
  if (folder === null) throw new Error('Choose the folder again');
  return { ...raw, end: { ...end, save: { folder } } };
}

/** A recipe as the page may hold it: its folder, if it has one, given to
 *  the page as a token (`tokenOf`) and words to show (`labelOf`). */
export function recipeForPage(
  recipe: Recipe,
  tokenOf: (folder: string) => string,
  labelOf: (folder: string) => string,
): PageRecipe {
  const { save } = recipe.end;
  if (typeof save === 'string') return recipe as PageRecipe;
  return {
    ...recipe,
    end: {
      ...recipe.end,
      save: { folder: tokenOf(save.folder), label: labelOf(save.folder) },
    },
  };
}

/** A checked or kept recipe's answer, for the page. */
export function answerForPage(
  answer: { ok: true; recipe: Recipe } | { ok: false; problem: RecipeProblem },
  forPage: (recipe: Recipe) => PageRecipe,
): PageAnswer {
  return answer.ok ? { ok: true, recipe: forPage(answer.recipe) } : answer;
}

/** A file's name from its path, as the page may be told it. */
export const nameOfPath = (file: string): string =>
  file.slice(file.lastIndexOf('/') + 1);

/** A run, as the page may see it: what it saved by name, and each file
 *  that failed by its name, never where it is. */
export function runForPage(view: RecipeRunView): RecipeRunPage {
  return {
    ...view,
    results: view.results.map(nameOfPath),
    failed: view.failed.map((one) => ({ ...one, file: nameOfPath(one.file) })),
  };
}
