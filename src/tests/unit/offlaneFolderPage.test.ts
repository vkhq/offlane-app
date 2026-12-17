// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder as it renders: the question asked before the
// folder is moved can't be answered while something else is under way,
// and can always be put away; with no folder, the page says none is in use;
// and what is saved is drawn under headings, each list one sentence.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import type { ComponentProps, FunctionComponent } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';

import {
  listSentence,
  LOCKED_PARTS,
  NO_FOLDER_WORDS,
  NOT_SAVED_UNLESS_ON,
  PART_WORDS,
  PRIVACY_WORDS,
  READABLE_PARTS,
} from '../../shared/offlaneFolder';

type ConfirmProps = ComponentProps<
  typeof import('../../renderer/settings/folder/OfflaneFolder').Confirm
>;
type Page = typeof import('../../renderer/settings/folder/OfflaneFolder');
let Confirm: FunctionComponent<ConfirmProps>;
let NoFolder: Page['NoFolder'];
let WhatIsSaved: Page['WhatIsSaved'];

before(async () => {
  // The page's modules read `window` as they load, so a bare one is in
  // place first.
  Object.assign(globalThis, { window: { usage: {} } });
  ({ Confirm, NoFolder, WhatIsSaved } =
    await import('../../renderer/settings/folder/OfflaneFolder'));
});

describe('a question on the page', () => {
  const markup = (disabled: boolean) =>
    renderToStaticMarkup(
      createElement(Confirm, {
        action: 'Move Here',
        disabled,
        onConfirm: () => {},
        onCancel: () => {},
        children: 'That folder has other things in it.',
      }),
    );
  /** The buttons as drawn, by their words. */
  const buttons = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(
        ([, attributes, words]) => [words, / disabled=""/.test(attributes)],
      ),
    );

  test('can’t be answered while something else is under way, but can be put away', () => {
    assert.deepEqual(buttons(markup(true)), {
      Cancel: false,
      'Move Here': true,
    });
  });

  test('can be answered otherwise', () => {
    assert.deepEqual(buttons(markup(false)), {
      Cancel: false,
      'Move Here': false,
    });
  });
});

describe('the page with no folder in use', () => {
  const page = () =>
    renderToStaticMarkup(
      createElement(NoFolder, {
        suggested: '~/Offlane',
        disabled: false,
        onChoose: () => {},
      }),
    );

  test('says no folder is in use, and that results stay where they go now', () => {
    const html = page();
    assert.match(html, />Not in use</);
    assert.ok(html.includes(NO_FOLDER_WORDS.intro));
    assert.match(NO_FOLDER_WORDS.intro, /^No folder chosen yet\./);
    assert.match(NO_FOLDER_WORDS.intro, /Download Folder/);
    // Nothing is said to be saved to a folder that isn't there.
    assert.doesNotMatch(html, /saved here/);
  });

  test('offers the folder suggested, and Choose Folder…', () => {
    const html = page();
    assert.match(html, /~\/Offlane/);
    assert.match(html, />Choose Folder…<\/button>/);
  });
});

describe('what is saved, as the page draws it', () => {
  // As the page first draws it, which marks where one piece of text ends
  // and the next begins.
  const page = () =>
    renderToString(
      createElement(WhatIsSaved, {
        view: { where: null, private: 'no-password' } as never,
        size: undefined,
      }),
    );

  test('each kind is a heading under the section’s own', () => {
    const headings = [...page().matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map(
      ([, words]) => words,
    );
    assert.deepEqual(headings, [
      'Readable',
      'Locked',
      'Not Saved Unless Turned On',
      'Never Saved',
    ]);
  });

  test('each list ends with its full stop, in its own text', () => {
    const html = page();
    for (const list of [
      READABLE_PARTS.map((part) => PART_WORDS[part]),
      LOCKED_PARTS.map((part) => PART_WORDS[part]),
      NOT_SAVED_UNLESS_ON,
    ]) {
      const sentence = listSentence(list);
      assert.match(sentence, /[^.]\.$/);
      assert.ok(
        html.includes(`>${escape(sentence)}</span>`),
        `one piece of text: ${sentence}`,
      );
    }
    // React marks a break between text pieces this way: a full stop of its
    // own would follow one.
    assert.doesNotMatch(html, /<!-- -->\./);
    assert.equal(listSentence([]), '');
  });

  test('the folder staying on this Mac is said in the secondary text colour', () => {
    assert.match(
      page(),
      new RegExp(
        `class="text-xs text-ink-soft">${escape(PRIVACY_WORDS.stays)}<`,
      ),
    );
  });
});

/** Text as React writes it in markup. */
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
