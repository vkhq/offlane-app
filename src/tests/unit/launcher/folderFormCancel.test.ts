// A quicklink's form opened to find its folder, once the chooser that
// opened over it by itself is closed: with nothing chosen, its line names
// the button that opens the chooser again, by its spoken name; with a
// folder chosen, it says so, and which button keeps it. Its line is read
// as it changes, and a link written as a plain path stays one. Closed with
// nothing chosen, the focus goes back to that button, never into the link;
// the button, only an icon, has its name as its tooltip and for VoiceOver.
// Tab reaches it from the link, and while it has the focus the link's box
// shows no ring of its own beside the button's.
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
  folderChosenWords,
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

describe('the folder chooser over a quicklink’s form', () => {
  /** Draws the form as the list shows it, its link `link`; each chooser
   *  that opens over it waits to be answered. */
  async function shown(link = '') {
    const { createRoot } = await import('react-dom/client');
    const { FormView } =
      require('../../../renderer/launcher/views/FormView') as typeof import('../../../renderer/launcher/views/FormView');
    const choosers: ((answer: unknown) => void)[] = [];
    let kept: Record<string, unknown> = {};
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
                value: link,
                link: true,
              },
            ],
          } as never,
          kept: undefined,
          combo: null,
          toast: null,
          press: 'file',
          onKeep: (values) => {
            kept = values;
          },
          onSubmit: async () => ({ errors: {} }),
          onTool: ((tool: string) => {
            assert.equal(tool, 'file');
            return new Promise((resolve) => void choosers.push(resolve));
          }) as never,
          onBack: () => {},
        }),
      ),
    );
    const line = () => box.querySelector('p[aria-live]');
    const folderButton = () =>
      box
        .querySelectorAll('button')
        .find(
          (one: FakeElement) =>
            one.getAttribute('aria-label') === 'Choose File or Folder',
        );
    return {
      line: () => line()?.textContent,
      /** Whether the form is read with its line, which is read as it
       *  changes. */
      read: () => {
        const said = line();
        return (
          said !== null &&
          said.getAttribute('aria-live') === 'polite' &&
          box.querySelector('form')?.getAttribute('aria-describedby') ===
            said.getAttribute('id')
        );
      },
      link: () => kept.link,
      choosers,
      /** Closes the chooser open now: with `chosen`, or nothing. */
      close: async (chosen: string | null) =>
        act(async () =>
          choosers.at(-1)?.(
            chosen === null ? null : { kind: 'text', text: chosen },
          ),
        ),
      /** The folder button beside the link. */
      button: () => folderButton(),
      /** The link's own field. */
      field: () => box.querySelector('[data-field="link"]'),
      /** The insert button beside the folder button. */
      insertButton: () =>
        box
          .querySelectorAll('button')
          .find(
            (one: FakeElement) =>
              one.getAttribute('aria-label') === 'Insert Placeholder',
          ),
      /** Presses the folder button beside the link by hand. */
      pressButton: async () => {
        const button = folderButton();
        const props = Object.entries(button ?? {}).find(([name]) =>
          name.startsWith('__reactProps$'),
        )?.[1] as { onClick?: (event: unknown) => void } | undefined;
        assert.ok(props?.onClick, 'the folder button can be pressed');
        await act(async () => props.onClick?.({ currentTarget: button }));
      },
      done: async () => {
        await act(async () => root.unmount());
        box.parentNode?.removeChild(box);
      },
    };
  }

  test('closed with nothing chosen, names the button beside the link by its name', async () => {
    const form = await shown();
    assert.equal(form.line(), FOLDER_ELSEWHERE_WORDS);
    await form.close(null);
    assert.equal(form.line(), FOLDER_BUTTON_WORDS);
    assert.match(
      form.line() ?? '',
      /with Choose File or Folder beside the link\.$/,
    );
    assert.equal(form.read(), true);
    await form.done();
  });

  test('with a folder chosen, says so, and that Save Quicklink keeps it', async () => {
    const form = await shown();
    await form.close('file:///Users/someone/Projects/');
    assert.equal(form.line(), 'Folder chosen. Save Quicklink keeps it.');
    assert.equal(form.line(), folderChosenWords('Save Quicklink'));
    assert.doesNotMatch(form.line() ?? '', /isn’t on this Mac/);
    assert.equal(form.read(), true);
    // A link that was empty takes the link as it came.
    assert.equal(form.link(), 'file:///Users/someone/Projects/');
    await form.done();
  });

  test('a folder chosen by hand, after nothing was, says so too', async () => {
    const form = await shown();
    await form.close(null);
    await form.pressButton();
    assert.equal(form.choosers.length, 2);
    await form.close('file:///Users/someone/Projects/');
    assert.equal(form.line(), folderChosenWords('Save Quicklink'));
    // Closed again with nothing chosen, the folder chosen still stands.
    await form.pressButton();
    await form.close(null);
    assert.equal(form.line(), folderChosenWords('Save Quicklink'));
    await form.done();
  });

  test('a link written as a plain path stays a plain path', async () => {
    const form = await shown('/Users/other/Old Projects');
    await form.close('file:///Users/someone/My%20Projects');
    assert.equal(form.link(), '/Users/someone/My Projects');
    // And as the folder button beside it chooses again.
    await form.pressButton();
    await form.close('file:///Users/someone/x%20y');
    assert.equal(form.link(), '/Users/someone/x y');
    await form.done();
  });

  test('closed with nothing chosen, gives the focus to the folder button', async () => {
    const form = await shown();
    await form.close(null);
    assert.ok(form.button(), 'the button is there');
    assert.ok(
      page.activeElement === form.button(),
      'the focus is on the button the line names, not in the link',
    );
    // And as the button opens it again by hand.
    form.field()?.focus();
    await form.pressButton();
    await form.close(null);
    assert.ok(page.activeElement === form.button());
    await form.done();
  });

  test('with a folder chosen by hand, gives the focus to the link', async () => {
    const form = await shown();
    await form.close(null);
    await form.pressButton();
    await form.close('file:///Users/someone/Projects/');
    assert.ok(page.activeElement === form.field());
    await form.done();
  });

  test('Tab reaches the folder button from the link', async () => {
    const form = await shown();
    const button = form.button();
    assert.ok(button, 'the button is there');
    // In the page's order right after the link, with no tab index keeping
    // Tab away from it.
    assert.equal(button.getAttribute('tabindex'), null);
    const box = form.field()?.parentNode;
    assert.ok(box instanceof FakeElement);
    assert.ok(box.contains(button), 'in the link’s own box, after it');
    // The insert button beside it is left as it was: Tab passes it.
    assert.equal(form.insertButton()?.getAttribute('tabindex'), '-1');
    await form.done();
  });

  test('the link’s box shows its ring only while the link has the focus', async () => {
    const form = await shown();
    const box = form.field()?.parentNode;
    assert.ok(box instanceof FakeElement);
    const classes = (box.getAttribute('class') ?? '').split(/\s+/);
    // Not while anything in it has the focus, as the folder button does.
    assert.deepEqual(
      classes.filter((name) => name.startsWith('focus-within:')),
      [],
    );
    assert.ok(classes.includes('has-[textarea:focus]:ring-1'));
    assert.ok(classes.includes('has-[textarea:focus]:ring-launcher-focus'));
    // The button shows its own ring as it has the focus.
    assert.ok(
      (form.button()?.getAttribute('class') ?? '')
        .split(/\s+/)
        .includes('focus-visible:ring-1'),
    );
    await form.done();
  });

  test('the folder button has its name as its tooltip and for VoiceOver', async () => {
    const form = await shown();
    const button = form.button();
    assert.equal(button?.getAttribute('title'), 'Choose File or Folder');
    assert.equal(button?.getAttribute('aria-label'), 'Choose File or Folder');
    await form.done();
  });
});
