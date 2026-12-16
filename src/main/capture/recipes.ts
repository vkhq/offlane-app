// SPDX-License-Identifier: GPL-3.0-or-later
// The person's recipes that take a capture, as Run Recipe offers them: in a
// capture card's menu and in the launcher's list of captures alike. The
// core lists the recipes; which take the file is decided by its name, as
// for files held in the launcher (../../shared/launcher/edgeTray.ts).
//
// No Electron import: the core is passed in.
import {
  type TrayRecipe,
  trayRecipesFor,
  trayRecipesOf,
} from '../../shared/launcher/edgeTray';

/** The recipes that take a file named `name`, the most used first; none
 *  where the core's answer isn't a list of them. Rejects as the core does. */
export async function recipesForCapture(
  call: (method: string, params?: unknown) => Promise<unknown>,
  name: string,
): Promise<TrayRecipe[]> {
  const answer = await call('recipes.list');
  const listed =
    typeof answer === 'object' &&
    answer !== null &&
    Array.isArray((answer as { recipes?: unknown }).recipes)
      ? (answer as { recipes: unknown[] }).recipes
      : [];
  return trayRecipesFor(trayRecipesOf(listed), name);
}
