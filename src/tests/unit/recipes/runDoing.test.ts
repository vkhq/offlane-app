// SPDX-License-Identifier: GPL-3.0-or-later
// What the Recipes page says while a tried recipe's step can't move, as
// when text recognition gets ready the first time: the core's words, under
// the bar for as long as the run has them. Each view of the run takes the
// place of the one before, so words left out of the next are gone. They are
// said once: the same element stays while only the percent changes.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { addStep, blankRecipe } from '../../../shared/recipes/editor';
import type { PageRecipe, RecipeRunPage } from '../../../shared/recipes/ipc';
import { recipeToolsOf } from '../../../shared/recipes/tools';
import { WandSparkles } from '../../../renderer/components/icons';
import { FakeDocument, FakeElement } from '../fakePage';

const WORDS = 'Getting text recognition ready…';
const tools = recipeToolsOf(catalog);
const kept: PageRecipe = {
  ...addStep(blankRecipe('Read a Scan'), tools, 'extract-text'),
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
};

const view = (patch: Partial<RecipeRunPage> = {}): RecipeRunPage => ({
  id: '01234567-89ab-cdef-0123-456789abcdef',
  recipeId: kept.id,
  name: kept.name,
  state: 'running',
  progress: 0,
  step: 1,
  steps: 1,
  files: 1,
  results: [],
  failed: [],
  // oxlint-disable-next-line unicorn/no-thenable
  then: [],
  startedAt: 0,
  ...patch,
});

let page: FakeDocument;
/** Tells the page of a run, as main does. */
let tell: (run: RecipeRunPage) => void = () => {};
/** What the start of a run is answered with. */
let answer: Promise<RecipeRunPage>;
let draw: () => Promise<() => Promise<void>>;

const settle = async () => {
  for (let at = 0; at < 3; at += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
};

/** What React gave an element, to act on it as a person would. */
const propsOf = (element: FakeElement | undefined) => {
  assert.ok(element, 'it is on the page');
  return Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as Record<string, (event?: unknown) => void>;
};

const press = async (words: string) => {
  const button = page.body
    .querySelectorAll('button')
    .find((one) => one.textContent.startsWith(words));
  const { onClick } = propsOf(button);
  await act(async () => onClick());
  await settle();
};

/** The elements that say the words themselves. */
const said = (words = WORDS) =>
  page.body.querySelectorAll('p').filter((one) => one.textContent === words);

/** Tells the page how the run stands now, and lets it draw. */
const now = async (patch: Partial<RecipeRunPage>) => {
  await act(async () => tell(view(patch)));
};

/** Opens the kept recipe and tries it on a scan. */
const tryIt = async () => {
  await press(kept.name);
  const picker = page.body
    .querySelectorAll('input')
    .find((one) => one.getAttribute('aria-hidden') === 'true');
  const { onChange } = propsOf(picker);
  const files = [new File(['scan'], 'scan.png')];
  await act(async () => onChange({ target: { files, value: '' } }));
  await press('Try on 1 File');
};

before(async () => {
  page = new FakeDocument();
  // React reads a menu's choices from the element itself.
  Object.defineProperty(FakeElement.prototype, 'options', {
    get(this: FakeElement) {
      return this.querySelectorAll('option');
    },
  });
  const windowLike = {
    document: page,
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
    recipes: {
      list: async () => ({
        recipes: [
          {
            id: kept.id,
            name: kept.name,
            accepts: kept.accepts,
            tools: ['extract-text'],
            used: 0,
            updated: 0,
            problem: null,
          },
        ],
      }),
      finder: async () => ({ ids: [] }),
      get: async () => ({ recipe: kept, problem: null }),
      saveTargets: () => new Promise(() => {}),
      run: () => answer,
      runs: async () => ({ runs: [] }),
      onRun: (listener: typeof tell) => {
        tell = listener;
        return () => {};
      },
    },
  };
  page.defaultView = windowLike;
  Object.assign(globalThis, {
    window: windowLike,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { RecipesPage } = await import('../../../renderer/recipes/RecipesPage');
  const { TabContext } = await import('../../../renderer/tabState');
  let tabs = 0;
  // In a tab of its own each time, as a tab keeps the recipe being made.
  draw = async () => {
    tabs += 1;
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(
        createElement(
          TabContext.Provider,
          { value: `tab-${tabs}` },
          createElement(
            MemoryRouter,
            null,
            createElement(RecipesPage, {
              tools,
              look: (toolId: string) => ({
                name: tools(toolId)?.name ?? toolId,
                icon: WandSparkles,
              }),
              choices: [],
              Bar: () => null,
            }),
          ),
        ),
      ),
    );
    await settle();
    return async () => {
      await act(async () => root.unmount());
      page.body.removeChild(box);
    };
  };
});

test('the words show, go, come back, and are gone at the end', async () => {
  answer = Promise.resolve(view());
  const close = await draw();
  try {
    await tryIt();
    assert.equal(said('0%').length, 1, 'the run is shown');
    assert.equal(said().length, 0, 'nothing in their place without them');

    await now({ doing: WORDS });
    const [shown] = said();
    assert.ok(shown, 'the words show');
    // In the part of the page that is read out as it changes, and with no
    // role of their own, which would have them read twice.
    assert.equal(shown.hasAttribute('role'), false);
    let region = shown.parentNode;
    while (
      region instanceof FakeElement &&
      region.getAttribute('aria-live') !== 'polite'
    ) {
      region = region.parentNode;
    }
    assert.ok(region instanceof FakeElement, 'they are read out');
    // Only what changes in it is read, never the whole of it.
    assert.equal(region.hasAttribute('aria-atomic'), false);

    await now({ doing: WORDS, progress: 5 });
    assert.equal(said('5%').length, 1);
    // Compared as yes or no: a failing comparison of two elements would
    // print the whole page.
    assert.ok(said()[0] === shown, 'not drawn afresh, so not read again');

    await now({ progress: 20 });
    assert.equal(said().length, 0, 'gone once the bar moves');

    await now({ progress: 50, doing: WORDS });
    assert.equal(said().length, 1, 'back in the middle of the run');

    await now({ progress: 100, state: 'done', results: ['scan.txt'] });
    assert.equal(said('Done').length, 1);
    assert.equal(said().length, 0, 'gone at the end');
  } finally {
    await close();
  }
});

test('words that went before the start was answered don’t come back with it', async () => {
  let start: (run: RecipeRunPage) => void = () => {};
  answer = new Promise((resolve) => {
    start = resolve;
  });
  const close = await draw();
  try {
    await tryIt();
    await now({ doing: WORDS });
    await now({ progress: 30 });
    await act(async () => start(view({ doing: WORDS })));
    assert.equal(said('30%').length, 1, 'shown as it now stands');
    assert.equal(said().length, 0);
  } finally {
    await close();
  }
});

test('an ended run shows none, whatever its last view holds', async () => {
  answer = Promise.resolve(view({ doing: WORDS }));
  const close = await draw();
  try {
    await tryIt();
    assert.equal(said().length, 1, 'shown from the start’s own answer');
    await now({ state: 'cancelled', doing: WORDS });
    assert.equal(said('Cancelled').length, 1);
    assert.equal(said().length, 0);
  } finally {
    await close();
  }
});
