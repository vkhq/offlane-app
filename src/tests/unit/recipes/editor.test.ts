// The Recipes page's editor as plain logic: it offers and adds only a step
// that takes what the one before makes, moves and removes steps, asks for
// options at each run, sets how a recipe ends, and its ready-made recipes
// are sound with the tools of this version and never touch a password.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { checkRecipe } from 'offlane-core/shared/recipes/check';
import { recipeUseOf } from 'offlane-core/shared/recipes/tools';
import { MAX_STEPS } from 'offlane-core/shared/recipes/types';
import {
  addableTools,
  addStep,
  askableKeys,
  blankRecipe,
  checkSteps,
  keptKind,
  moveStep,
  READY_RECIPES,
  removeStep,
  sameRecipe,
  setAsked,
  setEnd,
  setStepValue,
  setThen,
} from '../../../shared/recipes/editor';
import { recipeToolsOf } from '../../../shared/recipes/tools';

const tools = recipeToolsOf(catalog);
const ids = catalog.map((entry) => entry.manifest.id);
const kindsOf = (toolId: string) => tools(toolId)?.accepts ?? [];

describe('adding a step', () => {
  test('offers any tool that can be in a recipe to start with', () => {
    const offered = addableTools(blankRecipe(), tools, ids);
    assert.ok(offered.includes('compress-video'));
    assert.ok(offered.includes('compress-pdf'));
    assert.ok(!offered.includes('add-password'));
    assert.ok(!offered.includes('remove-password'));
  });

  test('offers after a step only tools that take what it makes', () => {
    const video = addStep(blankRecipe(), tools, 'compress-video');
    const offered = addableTools(video, tools, ids);
    assert.ok(offered.includes('video-to-gif'));
    assert.ok(!offered.includes('compress-pdf'));
    assert.ok(!offered.includes('resize-images'));
  });

  test('refuses a step that doesn’t fit, leaving the recipe as it was', () => {
    const video = addStep(blankRecipe(), tools, 'compress-video');
    assert.equal(video.steps.length, 1);
    assert.equal(addStep(video, tools, 'compress-pdf'), video);
    assert.equal(addStep(video, tools, 'not-a-tool'), video);
  });

  test('refuses a step that needs a password', () => {
    const pdf = addStep(blankRecipe(), tools, 'compress-pdf');
    assert.ok('refused' in recipeUseOf('add-password'));
    assert.equal(addStep(pdf, tools, 'add-password'), pdf);
    assert.equal(addStep(blankRecipe(), tools, 'add-password').steps.length, 0);
  });

  test('offers nothing once the recipe is as long as one can be', () => {
    let recipe = blankRecipe('Long');
    for (let step = 0; step < MAX_STEPS; step += 1) {
      recipe = addStep(recipe, tools, 'compress-images');
    }
    assert.equal(recipe.steps.length, MAX_STEPS);
    assert.deepEqual(addableTools(recipe, tools, ids), []);
  });
});

describe('changing steps', () => {
  const three = ['resize-images', 'compress-images', 'remove-metadata'].reduce(
    (recipe, toolId) => addStep(recipe, tools, toolId),
    blankRecipe(),
  );

  test('moves a step, and does nothing out of range', () => {
    const moved = moveStep(three, 2, 0);
    assert.deepEqual(
      moved.steps.map((step) => step.toolId),
      ['remove-metadata', 'resize-images', 'compress-images'],
    );
    assert.equal(moveStep(three, 0, 3), three);
    assert.equal(moveStep(three, -1, 0), three);
  });

  test('removes a step', () => {
    assert.deepEqual(
      removeStep(three, 1).steps.map((step) => step.toolId),
      ['resize-images', 'remove-metadata'],
    );
  });

  test('says where a moved step no longer fits', () => {
    const line = ['resize-video', 'video-to-gif'].reduce(
      (recipe, toolId) => addStep(recipe, tools, toolId),
      blankRecipe(),
    );
    assert.ok(checkSteps(line, tools).ok);
    const checked = checkSteps(moveStep(line, 1, 0), tools);
    assert.equal(checked.ok, false);
    if (!checked.ok) assert.equal(checked.problem.step, 2);
  });

  test('asks for an option at each run, keeping no value for it', () => {
    const gif = addStep(blankRecipe(), tools, 'video-to-gif');
    assert.ok(askableKeys(tools, gif.steps[0]).includes('width'));
    const set = setStepValue(gif, 0, 'width', '480 px');
    const asked = setAsked(set, 0, 'width', true);
    assert.deepEqual(asked.steps[0].ask, ['width']);
    assert.equal(asked.steps[0].values.width, undefined);
    const back = setAsked(asked, 0, 'width', false);
    assert.equal(back.steps[0].ask, undefined);
  });

  test('sets how it ends and what is done with the results', () => {
    const recipe = setEnd(blankRecipe(), { save: 'beside', name: '{name}' });
    assert.equal(recipe.end.save, 'beside');
    const copied = setThen(recipe, 'copy', true);
    assert.deepEqual(copied.end.then, ['copy']);
    assert.equal(setThen(copied, 'copy', false).end.then, undefined);
    assert.ok(sameRecipe(setThen(copied, 'copy', false), recipe));
  });
});

describe('what a step offers', () => {
  test('never asks at each run for an option a recipe can’t keep', () => {
    for (const toolId of ids) {
      const options = tools(toolId)?.options ?? {};
      for (const key of askableKeys(tools, { toolId, values: {} })) {
        assert.ok(keptKind(options[key].kind), `${toolId}.${key}`);
      }
    }
    assert.equal(keptKind('password'), false);
    assert.equal(keptKind('select'), true);
  });
});

describe('ready-made recipes', () => {
  test('there are six, each with its own key and name', () => {
    assert.equal(READY_RECIPES.length, 6);
    assert.equal(new Set(READY_RECIPES.map((one) => one.key)).size, 6);
    assert.equal(new Set(READY_RECIPES.map((one) => one.recipe.name)).size, 6);
  });

  for (const { key, recipe } of READY_RECIPES) {
    test(`${key} is sound with the tools of this version`, () => {
      const checked = checkRecipe(recipe, tools);
      assert.ok(
        checked.ok,
        checked.ok ? '' : `${checked.problem.step}: ${checked.problem.message}`,
      );
      // Each value it sets is one its tool knows, so none is set by guess.
      for (const step of recipe.steps) {
        const options = tools(step.toolId)?.options ?? {};
        for (const name of [...Object.keys(step.values), ...(step.ask ?? [])]) {
          assert.ok(Object.hasOwn(options, name), `${step.toolId}.${name}`);
        }
      }
    });

    test(`${key} never holds or asks for a password`, () => {
      for (const step of recipe.steps) {
        assert.ok(!('refused' in recipeUseOf(step.toolId)), step.toolId);
        const options = tools(step.toolId)?.options ?? {};
        for (const name of [...Object.keys(step.values), ...(step.ask ?? [])]) {
          assert.notEqual(options[name]?.kind, 'password');
        }
      }
      assert.doesNotMatch(JSON.stringify(recipe), /password/i);
    });
  }

  test('each takes the kind of file it is for', () => {
    const first = (key: string) =>
      READY_RECIPES.find((one) => one.key === key)?.recipe.steps[0].toolId ??
      '';
    assert.ok(kindsOf(first('video-email')).includes('video'));
    assert.ok(kindsOf(first('web-pictures')).includes('image'));
    assert.ok(kindsOf(first('scan-pdf')).includes('image'));
    assert.ok(kindsOf(first('voice-note')).includes('audio'));
    assert.ok(kindsOf(first('pdf-send')).includes('pdf'));
  });
});
