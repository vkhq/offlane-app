// SPDX-License-Identifier: GPL-3.0-or-later
// Recipes, exposed to the main window's page as `window.recipes`. A file to
// run a recipe on goes by its path, which only the preload can see and only
// for one the person dropped or picked, or by a saved file's token; the page
// itself never learns where a file is.
import { ipcRenderer, webUtils } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import type { SavedFile } from 'offlane-core/shared/types';
import {
  RECIPES_IPC,
  type RecipeRunPage,
  type RecipesApi,
} from '../shared/recipes/ipc';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

const fileOf = (file: File | SavedFile) =>
  file instanceof File
    ? webUtils.getPathForFile(file)
    : { token: (file as SavedFile).token };

export const recipes: RecipesApi = {
  list: () => call(RECIPES_IPC.list),
  get: (id) => call(RECIPES_IPC.get, id),
  check: (recipe) => call(RECIPES_IPC.check, recipe),
  save: (recipe) => call(RECIPES_IPC.save, recipe),
  remove: (id) => call(RECIPES_IPC.remove, id),
  importFile: () => call(RECIPES_IPC.importFile),
  exportFile: (id) => call(RECIPES_IPC.exportFile, id),
  chooseFolder: () => call(RECIPES_IPC.chooseFolder),
  run: (id, files, asked = []) =>
    call(RECIPES_IPC.run, id, files.map(fileOf), asked),
  saveTargets: (id, files) =>
    call(RECIPES_IPC.saveTargets, id, files.map(fileOf)),
  runs: () => call(RECIPES_IPC.runs),
  cancelRun: (run) => call(RECIPES_IPC.cancelRun, run),
  undoRun: (run) => call(RECIPES_IPC.undoRun, run),
  revealRun: (run) => call(RECIPES_IPC.revealRun, run),
  finder: () => call(RECIPES_IPC.finder),
  setFinder: (id, on) => call(RECIPES_IPC.setFinder, id, on),
  onRun: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, run: RecipeRunPage) =>
      listener(run);
    ipcRenderer.on(RECIPES_IPC.runChanged, handler);
    return () =>
      void ipcRenderer.removeListener(RECIPES_IPC.runChanged, handler);
  },
};
