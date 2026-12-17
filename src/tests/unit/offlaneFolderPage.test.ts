// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder as it renders: the question asked before the
// folder is moved can't be answered while something else is under way,
// and can always be put away.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import type { ComponentProps, FunctionComponent } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type ConfirmProps = ComponentProps<
  typeof import('../../renderer/settings/folder/OfflaneFolder').Confirm
>;
let Confirm: FunctionComponent<ConfirmProps>;

before(async () => {
  // The page's modules read `window` as they load, so a bare one is in
  // place first.
  Object.assign(globalThis, { window: { usage: {} } });
  ({ Confirm } = await import('../../renderer/settings/folder/OfflaneFolder'));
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
