// A choice in an option's menu (Convert PDF's Format) is an option to a
// screen reader, the one chosen said to be selected and one that can't be
// picked said to be dimmed, so it is heard which is chosen.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { MenuChoice } from '../../renderer/toolkit/SelectMenu';

const choice = (text: string, more: { chosen?: boolean; greyed?: boolean }) =>
  renderToStaticMarkup(
    createElement(MenuChoice, {
      id: 'format-0',
      text,
      chosen: false,
      greyed: false,
      lit: false,
      active: false,
      readOnly: false,
      ...more,
    }),
  );

describe('a choice in an option’s menu', () => {
  test('is an option, selected when it is the one chosen', () => {
    const chosen = choice('Word', { chosen: true });
    assert.match(
      chosen,
      /^<div id="format-0" role="option" aria-selected="true"/,
    );
    // Ticked, the tick itself not read.
    assert.match(chosen, /<svg[^>]*aria-hidden/);
    assert.match(chosen, />Word</);
  });

  test('is an option, not selected, when another is chosen', () => {
    const other = choice('Excel', {});
    assert.match(other, /role="option" aria-selected="false"/);
    assert.doesNotMatch(other, /<svg/);
    assert.doesNotMatch(other, /aria-disabled/);
  });

  test('is dimmed when it can’t be picked', () => {
    assert.match(choice('EPUB', { greyed: true }), /aria-disabled="true"/);
  });
});
