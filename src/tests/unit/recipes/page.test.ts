// The Recipes page as it renders: its list with the six to start from, the
// editor with each step in its tool's own options bar, and Try on Files.
// Each in the theme's colours, usable by keyboard and VoiceOver, at 940 px.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import type { RecipeSummary } from 'offlane-core/shared/recipes/types';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  addStep,
  blankRecipe,
  READY_RECIPES,
  setAsked,
  setThen,
} from '../../../shared/recipes/editor';
import type { RecipeRunPage } from '../../../shared/recipes/ipc';
import { recipeToolsOf } from '../../../shared/recipes/tools';
import { WandSparkles } from '../../../renderer/components/icons';
import {
  type FinderSwitch,
  RecipeEditor,
  type StepBar,
} from '../../../renderer/recipes/RecipeEditor';
import { RecipeList } from '../../../renderer/recipes/RecipeList';
import { TryRecipe } from '../../../renderer/recipes/TryRecipe';
import { fitsNarrowest, keyboardReady, themeOnly } from './markup';
import { describedBy } from '../describedBy';

const tools = recipeToolsOf(catalog);
const look = (toolId: string) => ({
  name: tools(toolId)?.name ?? toolId,
  icon: WandSparkles,
});
const choices = [
  {
    group: 'all',
    name: 'Tools',
    ids: catalog.map((entry) => entry.manifest.id),
  },
];
const nothing = () => {};

/**
 * The options bar as the page is handed it, standing in for the app's own,
 * which needs the app's tool list: a field for each option it is given, so
 * what the editor offers can be read from the markup.
 */
const Bar: StepBar = ({ options }) =>
  createElement(
    'div',
    { className: 'flex gap-2' },
    Object.entries(options).map(([key, setting]) =>
      createElement('input', {
        key,
        'aria-label': setting.label ?? key,
        type: setting.kind === 'password' ? 'password' : 'text',
        className: 'h-8 rounded-lg bg-field',
      }),
    ),
  );

const summary: RecipeSummary = {
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  name: 'Smaller PDFs',
  accepts: ['pdf'],
  tools: ['compress-pdf'],
  used: 3,
  updated: 0,
  problem: null,
};

const list = (recipes: RecipeSummary[] | null) =>
  renderToStaticMarkup(
    createElement(RecipeList, {
      recipes,
      look,
      note: null,
      onNew: nothing,
      onImport: nothing,
      onEdit: nothing,
      onExport: nothing,
      onDelete: nothing,
      onReady: nothing,
    }),
  );

const pdfs = ['compress-pdf', 'remove-pdf-metadata'].reduce(
  (recipe, toolId) => addStep(recipe, tools, toolId),
  blankRecipe('Smaller PDFs'),
);
const gif = setThen(
  setAsked(
    ['resize-video', 'video-to-gif'].reduce(
      (recipe, toolId) => addStep(recipe, tools, toolId),
      blankRecipe('Clip to GIF'),
    ),
    1,
    'width',
    true,
  ),
  'reveal',
  true,
);

const editor = (
  recipe = pdfs,
  finder: FinderSwitch | null = null,
  settingsSave: 'folder' | 'beside' | null = null,
) =>
  renderToStaticMarkup(
    createElement(RecipeEditor, {
      recipe,
      finder,
      settingsSave,
      changed: true,
      saving: false,
      problem: null,
      tools,
      look,
      choices,
      onChange: nothing,
      onSave: nothing,
      onBack: nothing,
      onDelete: nothing,
      onChooseFolder: nothing,
      trial: null,
      Bar,
    }),
  );

const run: RecipeRunPage = {
  id: 'run-1',
  name: 'Clip to GIF',
  state: 'done',
  progress: 100,
  step: 2,
  steps: 2,
  files: 2,
  results: ['Holiday.gif'],
  failed: [{ file: 'Broken.mov', step: 1, error: 'It can’t be read.' }],
  // oxlint-disable-next-line unicorn/no-thenable
  then: [],
  startedAt: 0,
  endedAt: 1,
};

const trial = (
  shown: RecipeRunPage | null,
  chosen: File[] | null = null,
  savesTo: string | null = null,
) =>
  renderToStaticMarkup(
    createElement(TryRecipe, {
      recipe: gif,
      changed: false,
      tools,
      look,
      run: shown,
      asked: [null, { width: '480 px' }],
      note: null,
      onAsk: nothing,
      chosen,
      savesTo,
      onChoose: nothing,
      onTry: nothing,
      onCancel: nothing,
      onUndo: nothing,
      onReveal: nothing,
      Bar,
    }),
  );

describe('the list of recipes', () => {
  const kept = list([summary]);
  const empty = list([]);

  test('shows each recipe with its tools, and what can be done to it', () => {
    assert.match(kept, /Smaller PDFs/);
    assert.match(kept, /Compress PDF/);
    assert.match(kept, /aria-label="Export Smaller PDFs…"|Export…/);
    assert.match(kept, /Delete/);
    assert.match(kept, /New Recipe/);
    assert.match(kept, /Import…/);
  });

  test('offers the six ready-made recipes to start from', () => {
    for (const { recipe } of READY_RECIPES) {
      assert.ok(empty.includes(recipe.name), recipe.name);
    }
  });

  for (const [name, html] of [
    ['kept', kept],
    ['empty', empty],
    ['loading', list(null)],
  ] as const) {
    test(`${name}: light and dark, keyboard and 940 px`, () => {
      themeOnly(html);
      keyboardReady(html);
      fitsNarrowest(html);
    });
  }
});

describe('the editor', () => {
  const html = editor();

  test('shows each step in its tool’s own options bar', () => {
    assert.match(html, /Compress PDF/);
    assert.match(html, /Remove PDF Metadata|Remove Metadata/);
    assert.match(html, /aria-label="Move Compress PDF Up"/);
    assert.match(html, /aria-label="Move Compress PDF Down"/);
    assert.match(html, /aria-label="Remove Compress PDF"/);
    assert.match(html, /aria-keyshortcuts="Alt\+ArrowUp"/);
    assert.match(html, /aria-label="Quality"/);
  });

  test('never offers a PDF tool’s Password field', () => {
    assert.doesNotMatch(html, /type="password"/);
    assert.doesNotMatch(html, /aria-label="Password"/);
  });

  test('offers to add only tools that take what the last step makes', () => {
    const select = /<select[^>]*aria-label="Add a Step"[\s\S]*?<\/select>/.exec(
      html,
    )?.[0];
    assert.ok(select);
    assert.match(select, /Split PDF|Merge PDFs|Compress PDF/);
    assert.doesNotMatch(select, />Compress Video</);
    assert.doesNotMatch(select, />Add Password</);
  });

  test('says where its results go, and what it then does', () => {
    assert.match(html, /Where Settings Says/);
    assert.match(html, /Beside Each Original/);
    assert.match(html, /In a Folder/);
    assert.match(html, /Show in Finder/);
    assert.match(html, /Save Recipe/);
  });

  test('names the Download Folder where that is where Settings saves', () => {
    const inFolder = editor(pdfs, null, 'folder');
    assert.match(inFolder, /In the Download Folder/);
    assert.doesNotMatch(inFolder, /Where Settings Says/);
    // Beside each original, or not known: Settings decides.
    for (const save of ['beside', null] as const) {
      const other = editor(pdfs, null, save);
      assert.match(other, /Where Settings Says/);
      assert.doesNotMatch(other, /In the Download Folder/);
    }
  });

  test('says beside a step why it doesn’t fit', () => {
    const wrong = {
      ...pdfs,
      steps: [...pdfs.steps, { toolId: 'compress-video', values: {} }],
    };
    assert.match(editor(wrong), /role="alert"/);
  });

  test('a kept recipe has a switch for Finder’s menu; one not kept, none to use', () => {
    const kept = editor(pdfs, { on: true, note: null, onChange: nothing });
    assert.match(
      kept,
      /role="switch" aria-checked="true" aria-label="Show in Finder’s Menu"/,
    );
    assert.doesNotMatch(kept, /Menu" disabled=""/);
    const fresh = editor(pdfs);
    assert.match(fresh, /aria-label="Show in Finder’s Menu" disabled=""/);
    assert.match(fresh, /Save the recipe first/);
    // Not known yet, it can't be pressed.
    assert.match(
      editor(pdfs, { on: null, note: null, onChange: nothing }),
      /aria-label="Show in Finder’s Menu" disabled=""/,
    );
    // Why it couldn't be changed is said.
    assert.match(
      editor(pdfs, {
        on: false,
        note: 'Recipes can’t be shown in Finder here',
        onChange: nothing,
      }),
      /role="alert"[^>]*>Recipes can’t be shown in Finder here/,
    );
  });

  for (const [name, shown] of [
    ['two PDF steps', html],
    [
      'a kept recipe, in Finder’s menu',
      editor(pdfs, { on: true, note: null, onChange: nothing }),
    ],
    ['a step that asks each time', editor(gif)],
    ['no steps yet', editor(blankRecipe())],
  ] as const) {
    test(`${name}: light and dark, keyboard and 940 px`, () => {
      themeOnly(shown);
      keyboardReady(shown);
      fitsNarrowest(shown);
    });
  }
});

describe('Try on Files', () => {
  test('asks for what a step asks each time, before it runs', () => {
    const html = trial(null);
    assert.match(html, /Choose Files…/);
    assert.match(html, /Width/);
    // Nothing chosen: nothing to try, and nothing to say of where.
    assert.doesNotMatch(html, />Try on/);
    assert.doesNotMatch(html, /Saves/);
  });

  test('says where the results will go before Try, as its description', () => {
    // Window has no launcher here: plain words, not a link.
    const page = globalThis as { window?: unknown };
    page.window = {};
    try {
      const files = [new File(['x'], 'a.mov'), new File(['y'], 'b.mov')];
      const html = trial(null, files, 'Saves to the recipe’s folder');
      assert.match(html, />Try on 2 Files</);
      assert.match(html, /a\.mov, b\.mov/);
      assert.match(html, /Choose Other Files…/);
      const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];
      assert.ok(id);
      assert.match(
        html,
        new RegExp(`id="${id}"[^>]*>Saves to the recipe’s folder<`),
      );
      themeOnly(html);
      keyboardReady(html);
      fitsNarrowest(html);
      // Not known yet: the button, but no line.
      const unknown = trial(null, files, null);
      assert.match(unknown, />Try on 2 Files</);
      assert.doesNotMatch(unknown, /aria-describedby/);
    } finally {
      delete page.window;
    }
  });

  test('says what a run saved and what failed, with why', () => {
    const html = trial(run);
    assert.match(html, /Holiday\.gif/);
    assert.match(html, /Broken\.mov/);
    assert.match(html, /It can’t be read\./);
    assert.match(html, /Show in Finder/);
    assert.match(html, /Undo/);
    assert.doesNotMatch(html, /\/Users\//);
  });

  test('says under a result why it was saved away from its original', () => {
    const line =
      'Saved in your Download Folder: the original is in a temporary folder.';
    const pasted = { savedTo: 'download-folder', savedWhy: 'pasted' } as const;
    const one = trial({ ...run, saved: [pasted] });
    // In the result's own item, so it is read with it, and never cut short.
    assert.match(
      one,
      new RegExp(`<li[^>]*><span[^>]*>Holiday\\.gif</span><p>${line}</p></li>`),
    );
    assert.doesNotMatch(one, /<li class="truncate"/);
    // The same for every result: said once, describing the list.
    const both = trial({
      ...run,
      results: ['Holiday.gif', 'Beach.gif'],
      saved: [pasted, pasted],
    });
    assert.equal(both.split(line).length - 1, 1);
    assert.equal(describedBy(both, /<ul aria-label="Saved"[^>]*>/), line);
    // Different for each: each under its own.
    const mixed = trial({
      ...run,
      results: ['Holiday.gif', 'Beach.gif'],
      saved: [pasted, { savedTo: 'beside' }],
    });
    assert.match(mixed, new RegExp(`Holiday\\.gif</span><p>${line}</p>`));
    assert.match(mixed, /Beach\.gif<\/span><\/li>/);
  });

  test('adds nothing beside the original, by the setting, or in its folder', () => {
    for (const place of [
      { savedTo: 'beside' },
      { savedTo: 'download-folder', savedWhy: 'setting' },
      { savedTo: 'recipe-folder' },
    ] as const) {
      const html = trial({ ...run, saved: [place] });
      assert.doesNotMatch(html, /Saved in your/);
      assert.doesNotMatch(html, /aria-describedby/);
    }
    assert.doesNotMatch(trial(run), /Saved in your/);
  });

  for (const [name, shown] of [
    ['before a run', trial(null)],
    ['after a run', trial(run)],
    [
      'after a run saved away',
      trial({
        ...run,
        saved: [{ savedTo: 'download-folder', savedWhy: 'link' }],
      }),
    ],
    ['while running', trial({ ...run, state: 'running', progress: 40 })],
    [
      'while a step gets ready',
      trial({
        ...run,
        state: 'running',
        progress: 0,
        doing: 'Getting text recognition ready…',
      }),
    ],
  ] as const) {
    test(`${name}: light and dark, keyboard and 940 px`, () => {
      themeOnly(shown);
      keyboardReady(shown);
      fitsNarrowest(shown);
    });
  }
});
