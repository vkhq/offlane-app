// SPDX-License-Identifier: GPL-3.0-or-later
// A recipe's step with an Engine option names the engine it would run on, in
// the editor and where Try It asks for it, as the tool's own page does. Left
// untold of the engines, the bar said "Checking…" for ever.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { catalog } from 'offlane-core/shared';
import { type EngineOffer, engineOffers } from 'offlane-core/shared/engines';

import { addStep, blankRecipe, setAsked } from '../../../shared/recipes/editor';
import { recipeToolsOf } from '../../../shared/recipes/tools';
import { knownMac } from '../../fixtures/engines';
import { FakeElement } from '../fakeEventPage';
import { page, quiet, settle, view } from '../toolPages';

const require = createRequire(import.meta.filename);

/** What Extract Text's engines are, on a Mac that reads text itself. */
const offers: EngineOffer[] = engineOffers('text', 'Extract Text', {
  mac: {
    ...knownMac,
    capabilities: {
      ...(knownMac as { capabilities: object }).capabilities,
      text: { available: true, languages: ['en-US'] },
    },
  } as typeof knownMac,
  part: () => null,
  installed: () => null,
  toolkit: () => ({ installed: null, offered: null }),
});
let told = (_view: unknown) => {};
view.engines = quiet({
  view: () => new Promise(() => {}),
  onChanged: (heard: typeof told) => {
    told = heard;
    return () => {};
  },
});
Object.assign(require('../../../renderer/tools') as object, {
  toolGroups: [],
  configOf: async () => null,
});

const { StepOptions } =
  require('../../../renderer/recipes/route') as typeof import('../../../renderer/recipes/route');
const { RecipeEditor } =
  require('../../../renderer/recipes/RecipeEditor') as typeof import('../../../renderer/recipes/RecipeEditor');
const { TryRecipe } =
  require('../../../renderer/recipes/TryRecipe') as typeof import('../../../renderer/recipes/TryRecipe');
const { WandSparkles } =
  require('../../../renderer/components/icons') as typeof import('../../../renderer/components/icons');
const { createRoot } =
  require('react-dom/client') as typeof import('react-dom/client');

// React reads a list's choices from the list itself, as a page allows.
Object.defineProperty(FakeElement.prototype, 'options', {
  get(this: FakeElement) {
    return this.querySelectorAll('option');
  },
});

const tools = recipeToolsOf(catalog);
const look = () => ({ name: 'Extract Text', icon: WandSparkles });
const nothing = () => {};
const recipe = addStep(blankRecipe('Read a Scan'), tools, 'extract-text');
const [engineKey] = Object.entries(tools('extract-text')!.options).find(
  ([, setting]) => setting.kind === 'engine',
)!;

const editor = createElement(RecipeEditor, {
  recipe,
  changed: true,
  saving: false,
  problem: null,
  tools,
  look,
  choices: [],
  onChange: nothing,
  onSave: nothing,
  onBack: nothing,
  onChooseFolder: nothing,
  trial: null,
  Bar: StepOptions,
});
/** Try It, with a step that asks for `key` at each run. */
const trial = (key: string) =>
  createElement(TryRecipe, {
    recipe: setAsked(recipe, 0, key, true),
    changed: false,
    tools,
    look,
    run: null,
    asked: [null],
    note: null,
    chosen: null,
    savesTo: null,
    onAsk: nothing,
    onChoose: nothing,
    onTry: nothing,
    onCancel: nothing,
    onUndo: nothing,
    onReveal: nothing,
    Bar: StepOptions,
  });

for (const [where, shown] of [
  ['the editor', editor],
  ['Try It', trial(engineKey)],
] as const) {
  test(`${where} names the engine once the engines are known`, async () => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(createElement(MemoryRouter, null, shown)),
    );
    await act(async () => told({ 'extract-text': offers }));
    await settle();
    const bar = box.querySelector('[role="menubar"]');
    assert.ok(bar);
    assert.ok(offers[0]!.name);
    assert.ok(bar.textContent.includes(offers[0]!.name), bar.textContent);
    assert.ok(!bar.textContent.includes('Checking…'));
    await act(async () => root.unmount());
    page.body.removeChild(box);
  });
}
