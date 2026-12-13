// Save as Recipe's sheet as it renders: its steps filled in, those left out
// crossed out with why, Save held while there is nothing to keep, and the
// sheet in the theme's colours, usable by keyboard, at 940 px.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { recipeDraft } from '../../../shared/recipes/draft';
import { recipeToolsOf } from '../../../shared/recipes/tools';
import { WandSparkles } from '../../../renderer/components/icons';
import { SaveRecipeSheet } from '../../../renderer/recipes/SaveRecipeSheet';
import { fitsNarrowest, keyboardReady, themeOnly } from './markup';

const tools = recipeToolsOf(catalog);
const look = (toolId: string) => ({
  name: tools(toolId)?.name ?? toolId,
  icon: WandSparkles,
});

const render = (line: Parameters<typeof recipeDraft>[0]) =>
  renderToStaticMarkup(
    createElement(SaveRecipeSheet, {
      draft: recipeDraft(line, tools),
      tools,
      look,
      onClose: () => {},
    }),
  );

const kept = render([
  { toolId: 'resize-images', values: { width: '1280 px' } },
  { toolId: 'compress-images', values: { fit: '25 MB' } },
  { toolId: 'add-password', values: {} },
]);

describe('Save as Recipe’s sheet', () => {
  test('fills in the steps, their settings and a name', () => {
    assert.match(kept, /value="Resize Images, then Compress Images"/);
    assert.match(kept, /1280 px/);
    assert.match(kept, /Under 25 MB/);
  });

  test('crosses out a step that can’t be in a recipe, with why', () => {
    assert.match(kept, /<del[^>]*>Add Password<\/del>/);
    assert.match(
      kept,
      /Left out\. It needs a password, and a recipe never keeps one\./,
    );
  });

  test('holds Save while there is nothing to keep', () => {
    assert.doesNotMatch(kept, /<button type="submit" disabled/);
    const none = render([{ toolId: 'sign-pdf', values: {} }]);
    assert.match(none, /<button type="submit" disabled=""/);
    assert.match(
      none,
      /role="alert"[^>]*>None of these steps can be in a recipe/,
    );
  });

  test('says when a step asks each time', () => {
    const html = render([
      { toolId: 'trim-video', values: { start: 2, end: 9 } },
      { toolId: 'mute-video', values: {} },
    ]);
    assert.match(html, /Asks for Start and End each time/);
  });

  test('light and dark: only the theme’s colours', () => {
    themeOnly(kept);
  });

  test('by keyboard: a named dialog, a labelled field, real buttons', () => {
    keyboardReady(kept);
    assert.match(kept, /role="dialog"/);
    // Return in the name saves, as the form's button is its submit.
    assert.match(kept, /<form/);
    assert.match(kept, /type="submit"/);
  });

  test('fits the window at 940 px', () => {
    fitsNarrowest(kept);
  });
});
