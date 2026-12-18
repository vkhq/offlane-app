// What the launcher says of a script shown from the list of what this Mac
// still needs, and of a quicklink's form opened from it to find its folder:
// a row's kind isn't said twice, and the form says why the folder chooser
// opened by itself. The parts are drawn to markup, as the page draws them
// before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  FOLDER_ELSEWHERE_WORDS,
  pressedWords,
} from '../../../shared/launcher/formRules';
import { SCRIPT_DETAIL, stillNeededPageOf } from '../../../shared/stillNeeded';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// none of these parts needs a tool: they are drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { headingId, ResultList, resultNameId } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
const { FormView } =
  require('../../../renderer/launcher/views/FormView') as typeof import('../../../renderer/launcher/views/FormView');

/** The words of some markup, its tags left out. */
const wordsOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('a script’s row in the launcher', () => {
  const draw = (subtitle: string | undefined) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections: [
          {
            heading: 'Results',
            items: [
              {
                id: 'script:abc',
                title: 'Tidy Downloads',
                subtitle,
                source: 'script',
                actions: ['run-script'],
              } as never,
            ],
          },
        ],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );
  const times = (html: string, word: string) =>
    wordsOf(html)
      .split(' ')
      .filter((one) => one === word).length;

  test('says “Script” once, not as its note and its kind', () => {
    assert.equal(times(draw('Script'), 'Script'), 1);
    assert.equal(times(draw('script'), 'Script'), 1);
  });

  test('is named by what it shows, not its heading, and says its kind once', () => {
    // The first row of a section is named by what the row shows alone,
    // which is inside the button it holds: "Script" once there too. The
    // heading is drawn above it, outside its name.
    const html = draw('Script');
    const named = /role="option"[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    assert.equal(named, resultNameId(0));
    assert.match(html, new RegExp(`id="${headingId(0)}"[^>]*>Results<`));
    const shown = new RegExp(
      `<button[^>]*><span id="${resultNameId(0)}"[^>]*>([\\s\\S]*?)</button>`,
    ).exec(html)?.[1];
    assert.ok(shown);
    assert.equal(times(shown, 'Script'), 1);
    assert.match(wordsOf(shown), /Tidy Downloads/);
  });

  test('still shows a note that says more than its kind', () => {
    const html = draw('Runs in Terminal');
    assert.match(wordsOf(html), /Runs in Terminal/);
    assert.equal(times(html, 'Script'), 1);
  });
});

describe('a script in the list of what this Mac still needs', () => {
  test('promises nothing the launcher doesn’t do', () => {
    const page = stillNeededPageOf({
      items: [
        {
          key: 'script:script:abc',
          kind: 'script',
          title: 'Tidy Downloads',
          detail: 'It runs on this Mac once you’ve looked at it.',
          label: 'Review',
          press: { do: 'review-script', itemId: 'script:abc' },
        },
      ],
      total: 1,
      more: false,
    });
    const [thing] = page!.page.items;
    assert.equal(thing.detail, SCRIPT_DETAIL);
    assert.doesNotMatch(thing.detail, /look/);
    assert.equal(thing.label, 'Show in Launcher');
  });
});

describe('a quicklink’s form opened to find its folder', () => {
  const fields = [
    { kind: 'text', id: 'name', label: 'Name', value: 'Projects' },
    { kind: 'text', id: 'link', label: 'Link', value: '', link: true },
  ];
  const draw = (press: string | undefined) =>
    renderToStaticMarkup(
      createElement(FormView, {
        viewId: 'view',
        view: {
          type: 'form',
          title: 'Edit Quicklink',
          submit: 'Save Quicklink',
          fields,
        } as never,
        kept: undefined,
        combo: null,
        toast: null,
        press,
        onKeep: () => {},
        onSubmit: async () => ({ errors: {} }),
        onTool: async () => null,
        onBack: () => {},
      }),
    );

  test('says why the folder chooser is open', () => {
    const html = draw('file');
    assert.ok(wordsOf(html).includes(FOLDER_ELSEWHERE_WORDS));
    // Read with the form, as its description.
    const described = /<form[^>]*aria-describedby="([^"]+)"/.exec(html)?.[1];
    assert.ok(described);
    assert.match(html, new RegExp(`<p id="${described}"`));
  });

  test('says nothing so when opened by hand', () => {
    const html = draw(undefined);
    assert.ok(!wordsOf(html).includes(FOLDER_ELSEWHERE_WORDS));
    assert.doesNotMatch(html, /<form[^>]*aria-describedby/);
  });

  test('is said only where the press fills in a folder', () => {
    assert.equal(pressedWords(fields as never, 'file'), FOLDER_ELSEWHERE_WORDS);
    assert.equal(pressedWords(fields as never, 'aside'), null);
    assert.equal(pressedWords(fields.slice(0, 1) as never, 'file'), null);
  });
});
