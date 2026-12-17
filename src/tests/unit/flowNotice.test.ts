// A line under a step sits by its step's left edge, unless it is under a
// button drawn in the middle of the step, as a tool's run button is: then
// it is centred with the button, as the line saying where it saves is.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { FlowNotice } from '../../renderer/toolkit/Flow';

const notice = (centred?: boolean) =>
  renderToStaticMarkup(
    createElement(FlowNotice, {
      centred,
      children: 'Every PDF added is a scan.',
    }),
  );

describe('a line under a step', () => {
  test('is centred under a centred button', () => {
    assert.match(notice(true), /^<p role="status" class="[^"]*\btext-center\b/);
  });

  test('keeps to the step’s left edge otherwise', () => {
    assert.doesNotMatch(notice(), /text-center/);
    assert.doesNotMatch(notice(false), /text-center/);
  });

  test('is not drawn when there is nothing to say', () => {
    assert.equal(
      renderToStaticMarkup(
        createElement(FlowNotice, { centred: true, children: '' }),
      ),
      '',
    );
  });
});
