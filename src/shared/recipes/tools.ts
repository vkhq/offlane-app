// SPDX-License-Identifier: GPL-3.0-or-later
// Offlane's tools as a recipe knows them, from the core's catalogue: each
// one's name, the kinds of file it takes, and its options. The app checks a
// recipe being made against these as it is made, so a step that can't be
// one is shown at once; the core checks it again when it is kept and at
// each run, and its word is the last.
//
// No Electron, Node or React here.
import type { CatalogEntry } from 'offlane-core/shared';
import type {
  RecipeTool,
  RecipeTools,
} from 'offlane-core/shared/recipes/check';
import type { Options, SettingValue } from 'offlane-core/shared/tools';

/** The tools of `catalog` a recipe can name, by id. A tool with no
 *  options in the catalogue builds its own page, and can't be a step. */
export function recipeToolsOf(catalog: readonly CatalogEntry[]): RecipeTools {
  const byId = new Map<string, RecipeTool>();
  for (const { manifest, options } of catalog) {
    if (!options) continue;
    byId.set(manifest.id, {
      id: manifest.id,
      name: manifest.name,
      accepts: manifest.accepts ?? [],
      ...(manifest.readsText && { readsText: true }),
      options,
    });
  }
  return (toolId) => byId.get(toolId);
}

/**
 * The options that belong to the one file they were set on: a time in it
 * (where a trim starts and ends). A recipe never keeps what they were set
 * to; it asks for them at each run instead, where they were set.
 */
export function perFileKeys(options: Options): string[] {
  return Object.entries(options)
    .filter(([, setting]) => setting.kind === 'number' && setting.time)
    .map(([key]) => key);
}

/** Of `values`, those set to something other than their option's default,
 *  under the keys given. */
export function setAway(
  options: Options,
  values: Readonly<Record<string, SettingValue>>,
  keys: readonly string[],
): string[] {
  return keys.filter((key) => {
    const setting = options[key];
    return (
      setting !== undefined &&
      'value' in setting &&
      Object.hasOwn(values, key) &&
      values[key] !== setting.value
    );
  });
}
