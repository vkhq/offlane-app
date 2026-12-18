// A quicklink's form opened to find its folder, once the chooser that
// opened over it by itself is closed with nothing chosen: its line names
// the button that opens the chooser again, and is read as it changes.
//
// There is no browser here, so the form is drawn into a small fake page
// with only the parts React and the form use, its effects run.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';

import {
  FOLDER_BUTTON_WORDS,
  FOLDER_ELSEWHERE_WORDS,
} from '../../../shared/launcher/formRules';
import { FakeDocument, FakeElement } from '../fakePage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the form needs no tool: it is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

let page: FakeDocument;

before(() => {
  page = new FakeDocument();
  const view = {
    document: page,
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    // Only names the fields use, which need nothing escaped.
    CSS: { escape: (text: string) => text },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

describe('the folder chooser closed with nothing chosen', () => {
  /** Draws the form as the list shows it, the chooser answering `chosen`;
   *  gives the form's line before and after the chooser closes. */
  async function shown(chosen: string | null) {
    const { createRoot } = await import('react-dom/client');
    const { FormView } =
      require('../../../renderer/launcher/views/FormView') as typeof import('../../../renderer/launcher/views/FormView');
    let close: (answer: unknown) => void = () => {};
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(
        createElement(FormView, {
          viewId: 'view',
          view: {
            type: 'form',
            title: 'Edit Quicklink',
            submit: 'Save Quicklink',
            fields: [
              { kind: 'text', id: 'name', label: 'Name', value: 'Projects' },
              {
                kind: 'text',
                id: 'link',
                label: 'Link',
                value: '',
                link: true,
              },
            ],
          } as never,
          kept: undefined,
          combo: null,
          toast: null,
          press: 'file',
          onKeep: () => {},
          onSubmit: async () => ({ errors: {} }),
          onTool: (() =>
            new Promise((resolve) => {
              close = resolve;
            })) as never,
          onBack: () => {},
        }),
      ),
    );
    const line = () => box.querySelector('p[aria-live]');
    const before = line()?.textContent;
    await act(async () =>
      close(chosen === null ? null : { kind: 'text', text: chosen }),
    );
    const after = line();
    const form = box.querySelector('form');
    const result = {
      before,
      after: after?.textContent,
      live: after?.getAttribute('aria-live'),
      describes:
        after !== null &&
        form?.getAttribute('aria-describedby') === after.getAttribute('id'),
    };
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
    return result;
  }

  test('names the button beside the link that opens it again', async () => {
    const { before, after, live, describes } = await shown(null);
    assert.equal(before, FOLDER_ELSEWHERE_WORDS);
    assert.equal(after, FOLDER_BUTTON_WORDS);
    assert.match(after ?? '', /folder button beside the link/);
    assert.equal(live, 'polite');
    assert.equal(describes, true);
  });

  test('says what it said where a folder was chosen', async () => {
    const { after } = await shown('/Users/someone/Projects');
    assert.equal(after, FOLDER_ELSEWHERE_WORDS);
  });
});
