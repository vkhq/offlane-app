// SPDX-License-Identifier: GPL-3.0-or-later
// A recipe's steps in words, as Save as Recipe and the Recipes page show
// them: what each step's settings come to, and what it asks for each time.
//
// No Electron, Node or React here.
import type { RecipeTools } from 'offlane-core/shared/recipes/check';
import type { RecipeStep } from 'offlane-core/shared/recipes/types';
import {
  defaultValues,
  type OptionValues,
  type Options,
  summarizeOptions,
} from 'offlane-core/shared/tools';
import type { UndoneRun } from './ipc';

/** Names joined as a sentence says them: "Start and End". */
export function andList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What a step's settings come to, as History says a run's: "Under 25 MB ·
 *  MP4 · H.264". Its own where it sets them, its tool's defaults where not. */
export function stepSettings(options: Options, step: RecipeStep): string {
  const values = { ...defaultValues(options), ...step.values };
  const asked = new Set(step.ask ?? []);
  // What is asked each time isn't set yet, so isn't said.
  const shown = Object.fromEntries(
    Object.entries(options).filter(([key]) => !asked.has(key)),
  ) as Options;
  return summarizeOptions(shown, values as OptionValues<Options>).join(' · ');
}

/** What a step asks for at each run, in words: "Asks for Start and End
 *  each time"; null when it asks for nothing. */
export function stepAsks(options: Options, step: RecipeStep): string | null {
  const labels = (step.ask ?? []).flatMap((key) =>
    Object.hasOwn(options, key) ? [options[key].label] : [],
  );
  return labels.length > 0 ? `Asks for ${andList(labels)} each time` : null;
}

/** A step's line in words: its settings and what it asks, as one. */
export function stepWords(tools: RecipeTools, step: RecipeStep): string {
  const tool = tools(step.toolId);
  if (!tool) return '';
  return [stepSettings(tool.options, step), stepAsks(tool.options, step)]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Why Undo left files, a sentence for each reason: those changed since,
 * and those (`theirs` of the `left`) another run also made or was run on,
 * which haven't changed and are never said to have. The second is in the
 * words the launcher's Undo has for it. `count` says how many, as the page
 * names them: "2 results", or the number alone.
 */
export function leftWords(
  { left, theirs = 0 }: Pick<UndoneRun, 'left' | 'theirs'>,
  count: (files: number) => string,
): string[] {
  const shared = Math.min(Math.max(theirs, 0), left);
  const changed = left - shared;
  return [
    ...(changed > 0
      ? [`${count(changed)} changed since, so left as they are.`]
      : []),
    ...(shared > 0
      ? [
          `${count(shared)} ${shared === 1 ? 'is' : 'are'} also another run’s, so ${shared === 1 ? 'it was' : 'they were'} left.`,
        ]
      : []),
  ];
}

/** What Undo of a recipe's run did, in words. */
export function runUndoWords({ moved, ...kept }: UndoneRun): string {
  const why = leftWords(kept, String);
  return why.length > 0
    ? [`${moved} moved to the Trash.`, ...why].join(' ')
    : 'Moved to the Trash.';
}
