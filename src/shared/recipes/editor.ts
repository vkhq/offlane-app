// SPDX-License-Identifier: GPL-3.0-or-later
// The Recipes page's editor, as plain logic: which tools can be added after
// the last step, moving and removing steps, setting a step's options and
// what it asks each time, how a recipe ends, and the ready-made recipes to
// start from. The page checks a recipe here as it is made, so a step that
// doesn't fit is said at once beside it; the core checks it again when it
// is kept, and its word is the last.
//
// No Electron, Node or React here.
import {
  checkRecipe,
  type Checked,
  type RecipeTools,
} from 'offlane-core/shared/recipes/check';
import { recipeUseOf } from 'offlane-core/shared/recipes/tools';
import {
  MAX_STEPS,
  RECIPE_VERSION,
  type RecipeStep,
  type RecipeThen,
} from 'offlane-core/shared/recipes/types';
import type { SettingValue } from 'offlane-core/shared/tools';
import type { PageEnd, PageRecipe } from './ipc';

/** A recipe being made, with no steps yet. */
export const blankRecipe = (name = ''): PageRecipe => ({
  v: RECIPE_VERSION,
  id: '',
  name,
  accepts: [],
  steps: [],
  end: { save: 'settings' },
});

/**
 * A recipe's steps checked against the tools as they are, as the editor
 * checks them: how it ends is the core's to check, as only main knows the
 * folder a page's token names.
 */
export function checkSteps(recipe: PageRecipe, tools: RecipeTools): Checked {
  return checkRecipe(
    { ...recipe, name: recipe.name || 'Recipe', end: { save: 'settings' } },
    tools,
  );
}

/**
 * The tools that can be added after the last step, of `ids`: those that
 * can be in a recipe and take what the steps before make. None once the
 * recipe has as many steps as one can.
 */
export function addableTools(
  recipe: PageRecipe,
  tools: RecipeTools,
  ids: readonly string[],
): string[] {
  if (recipe.steps.length >= MAX_STEPS) return [];
  const at = recipe.steps.length + 1;
  return ids.filter((toolId) => {
    if (!tools(toolId) || 'refused' in recipeUseOf(toolId)) return false;
    const checked = checkSteps(
      { ...recipe, steps: [...recipe.steps, { toolId, values: {} }] },
      tools,
    );
    return checked.ok || checked.problem.step !== at;
  });
}

/**
 * Adds a step at the end, set as its tool's defaults; refused, as it is
 * unchanged, where the tool can't take what the steps before make.
 */
export function addStep(
  recipe: PageRecipe,
  tools: RecipeTools,
  toolId: string,
): PageRecipe {
  if (!addableTools(recipe, tools, [toolId]).includes(toolId)) return recipe;
  return { ...recipe, steps: [...recipe.steps, { toolId, values: {} }] };
}

/** The steps with the one at `from` moved to `to`; as they were where
 *  either is out of range. */
export function moveStep(
  recipe: PageRecipe,
  from: number,
  to: number,
): PageRecipe {
  const { steps } = recipe;
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= steps.length ||
    to >= steps.length
  ) {
    return recipe;
  }
  const next = [...steps];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return { ...recipe, steps: next };
}

export function removeStep(recipe: PageRecipe, at: number): PageRecipe {
  return { ...recipe, steps: recipe.steps.filter((_, index) => index !== at) };
}

/** One step changed by `change`. */
const changeStep = (
  recipe: PageRecipe,
  at: number,
  change: (step: RecipeStep) => RecipeStep,
): PageRecipe => ({
  ...recipe,
  steps: recipe.steps.map((step, index) =>
    index === at ? change(step) : step,
  ),
});

/** Sets one of a step's options. */
export const setStepValue = (
  recipe: PageRecipe,
  at: number,
  key: string,
  value: SettingValue,
): PageRecipe =>
  changeStep(recipe, at, (step) => ({
    ...step,
    values: { ...step.values, [key]: value },
  }));

/** Kinds of option that can be asked at each run: those set in the bar. */
const ASKABLE = new Set([
  'select',
  'toggle',
  'number',
  'slider',
  'text',
  'macChoice',
  'colour',
]);

/**
 * Kinds of option a recipe never holds, as the core says: what is typed or
 * drawn on one file's page belongs to that file, and a password is never
 * kept or asked for. The editor doesn't show them.
 */
const NEVER_KEPT = new Set([
  'password',
  'file',
  'plan',
  'editor',
  'editorList',
  'info',
]);

/** Whether a recipe can set an option of this kind. */
export const keptKind = (kind: string) => !NEVER_KEPT.has(kind);

/** The options of a step's tool that can be asked for at each run. */
export function askableKeys(tools: RecipeTools, step: RecipeStep): string[] {
  const tool = tools(step.toolId);
  if (!tool) return [];
  return Object.entries(tool.options)
    .filter(([, setting]) => ASKABLE.has(setting.kind) && !setting.inList)
    .map(([key]) => key);
}

/** Asks for an option at each run, or stops asking; an option asked for
 *  isn't kept, as the run gives it. */
export const setAsked = (
  recipe: PageRecipe,
  at: number,
  key: string,
  asked: boolean,
): PageRecipe =>
  changeStep(recipe, at, (step) => {
    const rest = (step.ask ?? []).filter((one) => one !== key);
    const ask = asked ? [...rest, key] : rest;
    const values = { ...step.values };
    if (asked) delete values[key];
    return {
      toolId: step.toolId,
      values,
      ...(ask.length > 0 && { ask }),
    };
  });

/** Sets how the recipe ends. */
export const setEnd = (recipe: PageRecipe, end: Partial<PageEnd>) => ({
  ...recipe,
  end: { ...recipe.end, ...end },
});

/** Does `one` with the results once saved, or stops doing it. */
export function setThen(
  recipe: PageRecipe,
  one: RecipeThen,
  on: boolean,
): PageRecipe {
  const rest = (recipe.end.then ?? []).filter((then) => then !== one);
  const then = on ? [...rest, one] : rest;
  const { then: _old, ...end } = recipe.end;
  // oxlint-disable-next-line unicorn/no-thenable
  return { ...recipe, end: then.length > 0 ? { ...end, then } : end };
}

/** A ready-made recipe to start from: kept only once the person saves it. */
export type ReadyRecipe = { key: string; about: string; recipe: PageRecipe };

const ready = (
  key: string,
  name: string,
  about: string,
  steps: RecipeStep[],
): ReadyRecipe => ({ key, about, recipe: { ...blankRecipe(name), steps } });

/** The recipes offered to start from. None holds or asks for a password. */
export const READY_RECIPES: readonly ReadyRecipe[] = [
  ready('video-email', 'Video for Email', 'Compress a video under 25 MB', [
    { toolId: 'compress-video', values: { fit: '25 MB' } },
  ]),
  ready(
    'web-pictures',
    'Pictures for the Web',
    'Resize, compress and remove the location',
    [
      { toolId: 'resize-images', values: { width: '1920 px' } },
      { toolId: 'compress-images', values: { quality: 75 } },
      {
        toolId: 'remove-metadata',
        values: { location: true, cameraDetails: false, dateTime: false },
      },
    ],
  ),
  ready('scan-pdf', 'Scan to PDF', 'Pictures of pages to one A4 PDF', [
    {
      toolId: 'images-to-pdf',
      values: { pageSize: 'A4', margins: 'Small' },
    },
  ]),
  ready(
    'voice-note',
    'Clean Voice Note',
    'Clean up the sound, then transcribe',
    [
      { toolId: 'clean-up-audio', values: {} },
      { toolId: 'transcribe', values: {} },
    ],
  ),
  ready('clip-gif', 'Clip to GIF', 'Resize a clip, then make a GIF', [
    { toolId: 'resize-video', values: { size: '1280 × 720' } },
    {
      toolId: 'video-to-gif',
      values: { width: '480 px' },
      ask: ['start', 'end'],
    },
  ]),
  ready('pdf-send', 'PDF to Send', 'Compress a PDF to send', [
    { toolId: 'compress-pdf', values: { preset: 'Smaller' } },
  ]),
];

/** Whether two recipes being made are the same, to tell if one changed. */
export const sameRecipe = (a: PageRecipe, b: PageRecipe) =>
  JSON.stringify(a) === JSON.stringify(b);
