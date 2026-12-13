// SPDX-License-Identifier: GPL-3.0-or-later
// Save as Recipe: what a tool page did, or a session History kept, made into
// a recipe to keep. The line taken is the page's own tool, then each step
// down to the newest one that has run; a step removed is gone from the page,
// and one added but never run has made nothing to save. Each step keeps
// the settings it ran with that differ from its tool's defaults; what only
// its page sets (a password, a box drawn on one file) is never kept, and a
// time in one file (where a trim starts and ends) is asked for at each run
// rather than kept. A step that can't be in a recipe is shown crossed out,
// with why, and left out.
//
// No Electron, Node or React here.
import {
  checkRecipe,
  type RecipeTools,
} from 'offlane-core/shared/recipes/check';
import { recipeValues } from 'offlane-core/shared/recipes/run';
import { recipeUseOf } from 'offlane-core/shared/recipes/tools';
import {
  MAX_RECIPE_NAME,
  type Recipe,
  RECIPE_VERSION,
  type RecipeProblem,
  type RecipeStep,
  type Values,
} from 'offlane-core/shared/recipes/types';
import type { SettingValue } from 'offlane-core/shared/tools';
import { perFileKeys, setAway } from './tools';

/** One step a page added below its own tool, as its tab keeps it. */
export type WorkStep = {
  id: string;
  /** The step whose results it worked on; null for the page's own. */
  parent: string | null;
  toolId: string;
  values: Values;
  /** It has run at least once. */
  ran: boolean;
};

/** What a tool page did: its own tool and settings, and its steps. */
export type Work = {
  toolId: string;
  values: Values;
  /** The page's own tool has run. */
  ran: boolean;
  steps: WorkStep[];
};

/** One tool of the line, with the settings it ran with. */
export type LineStep = { toolId: string; values: Values };

/**
 * The line of tools a recipe is made from: the page's own tool, then each
 * step from it down to the newest step that has run. Empty when the page's
 * own tool hasn't run; the page's tool alone when no step has, or when the
 * newest one's line can't be followed back to the page.
 */
export function workLine(work: Work): LineStep[] {
  if (!work.ran) return [];
  const page: LineStep = { toolId: work.toolId, values: work.values };
  const newest = work.steps.findLast((step) => step.ran);
  if (!newest) return [page];
  const byId = new Map(work.steps.map((step) => [step.id, step]));
  const chain: LineStep[] = [];
  let at: WorkStep | undefined = newest;
  // Never longer than the steps there are, however the parents point.
  for (let left = work.steps.length; at && left > 0; left -= 1) {
    chain.unshift({ toolId: at.toolId, values: at.values });
    if (at.parent === null) return [page, ...chain];
    at = byId.get(at.parent);
  }
  return [page];
}

/** A step as Save as Recipe shows it. */
export type DraftStep = {
  toolId: string;
  /** The settings kept, as the tool's options hold them. */
  values: Values;
  /** Options asked for at each run: those set on the one file it ran on. */
  ask?: string[];
  /** Why it is left out, when it can't be a step: it is shown crossed out. */
  left?: string;
};

/** A recipe made from a page's work, before it is kept. */
export type Draft = {
  name: string;
  /** Every step of the line, those left out among them. */
  steps: DraftStep[];
  /** The steps kept, as a recipe; null when none can be kept. */
  recipe: Recipe | null;
  /** Why nothing can be kept, if nothing can. */
  problem: RecipeProblem | null;
};

/** A recipe of `steps`, ending where Settings says, before it has a name. */
const lineRecipe = (steps: RecipeStep[], name = 'Recipe'): Recipe => ({
  v: RECIPE_VERSION,
  id: '',
  name,
  accepts: [],
  steps,
  end: { save: 'settings' },
});

/**
 * Save as Recipe's draft of a line: each step's settings, those set on one
 * file asked for at each run instead, and each step that can't be one left
 * out with why, so the others still make a recipe. A step that can't take
 * what the one kept before it makes is left out too, as the core would
 * refuse the recipe for it.
 */
export function recipeDraft(
  line: readonly LineStep[],
  tools: RecipeTools,
  nameOf: (toolId: string) => string = (toolId) =>
    tools(toolId)?.name ?? toolId,
): Draft {
  const kept: RecipeStep[] = [];
  const shown: DraftStep[] = [];
  for (const { toolId, values } of line) {
    const tool = tools(toolId);
    if (!tool) {
      shown.push({
        toolId,
        values: {},
        left: 'It can’t be used in a recipe yet',
      });
      continue;
    }
    const use = recipeUseOf(tool.id);
    if ('refused' in use) {
      shown.push({ toolId, values: {}, left: use.refused });
      continue;
    }
    const oneFile = perFileKeys(tool.options);
    const own = recipeValues(tool.options, values);
    for (const key of oneFile) delete own[key];
    const ask = setAway(tool.options, values, oneFile);
    const step: RecipeStep = {
      toolId: tool.id,
      values: own,
      ...(ask.length > 0 && { ask }),
    };
    const checked = checkRecipe(lineRecipe([...kept, step]), tools);
    if (!checked.ok) {
      shown.push({ toolId, values: own, left: checked.problem.message });
      continue;
    }
    const sound = checked.recipe.steps.at(-1) ?? step;
    kept.push(sound);
    shown.push({
      toolId,
      values: sound.values,
      ...(sound.ask && { ask: sound.ask }),
    });
  }
  const name = suggestedName(kept.map((step) => nameOf(step.toolId)));
  if (kept.length === 0) {
    return {
      name,
      steps: shown,
      recipe: null,
      problem: {
        step: null,
        message: 'None of these steps can be in a recipe',
      },
    };
  }
  const checked = checkRecipe(lineRecipe(kept, name), tools);
  return checked.ok
    ? { name, steps: shown, recipe: checked.recipe, problem: null }
    : { name, steps: shown, recipe: null, problem: checked.problem };
}

/**
 * A name for a recipe of these tools: "Resize Images, then Compress
 * Images"; with more than fit, the first and how many more.
 */
export function suggestedName(names: readonly string[]): string {
  if (names.length === 0) return 'New Recipe';
  const whole =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')}, then ${names.at(-1)}`;
  if ([...whole].length <= MAX_RECIPE_NAME) return whole;
  const short = `${names[0]}, then ${names.length - 1} more`;
  return [...short].length <= MAX_RECIPE_NAME
    ? short
    : [...names[0]].slice(0, MAX_RECIPE_NAME).join('');
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isValue = (value: unknown): value is SettingValue =>
  typeof value === 'boolean' ||
  typeof value === 'string' ||
  (typeof value === 'number' && Number.isFinite(value));

/** Of a saved object, its values: only those of a value's shape. */
function valuesOf(raw: unknown): Values {
  if (!isObject(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter((entry): entry is [string, SettingValue] =>
      isValue(entry[1]),
    ),
  );
}

/**
 * What a session History kept says the page did, read as untrusted: a
 * session is the page's tab state written down (its `values`, its `jobs`
 * and its `steps`). A step saved before steps had parents had none: it is
 * under the step that made its first input, or the page.
 */
export function workFromState(toolId: string, state: unknown): Work {
  const saved = isObject(state) ? state : {};
  const raw = Array.isArray(saved.steps) ? saved.steps : [];
  const found = raw.flatMap((entry) => {
    if (!isObject(entry)) return [];
    const { id, parent, toolId: stepTool, jobIds, inputs } = entry;
    if (typeof id !== 'string' || typeof stepTool !== 'string') return [];
    const jobs = Array.isArray(jobIds)
      ? jobIds.filter((job): job is string => typeof job === 'string')
      : [];
    const first =
      Array.isArray(inputs) && isObject(inputs[0]) ? inputs[0].jobId : null;
    return [
      {
        id,
        parent: typeof parent === 'string' || parent === null ? parent : null,
        given: parent !== undefined,
        firstJob: typeof first === 'string' ? first : null,
        toolId: stepTool,
        values: valuesOf(entry.values),
        jobs,
      },
    ];
  });
  const steps = found.map((step): WorkStep => {
    const parent = step.given
      ? step.parent
      : (found.find(
          (other) => step.firstJob && other.jobs.includes(step.firstJob),
        )?.id ?? null);
    return {
      id: step.id,
      parent,
      toolId: step.toolId,
      values: step.values,
      ran: step.jobs.length > 0,
    };
  });
  return {
    toolId,
    values: valuesOf(saved.values),
    ran: Array.isArray(saved.jobs) && saved.jobs.length > 0,
    steps,
  };
}
