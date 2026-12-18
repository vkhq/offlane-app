// A double click on a dialog's button, over the launcher's list or its ⌘K
// menu: the first click answers the dialog and closes it, and the second
// lands on the row that was under the button, counted as a double click's
// second. That row didn't get the first press, so it does nothing: no row
// is run, and no other action. A double click made on a row itself still
// runs it, and a press by VoiceOver, which counts no click, still does.
//
// There is no browser here, so the parts are drawn into a small fake page
// with only what React and they use, their effects run, and the presses
// are handed to them as the page's window would hand them.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { before, describe, test } from 'node:test';

import { act, createElement, Fragment } from 'react';

import { DEFAULT_MOVE_KEYS } from 'offlane-core/shared/launcher/moveKeys';
import type {
  ActionDescriptor,
  LauncherItem,
  SubAction,
} from 'offlane-core/shared/launcher/types';
import { menuAsk } from '../../../shared/launcher/menuAsk';
import { PressStart } from '../../../shared/launcher/pressStart';
import { FakeDocument, FakeElement } from '../fakePage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// these parts need no tool: they are drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

type Down = (event: { target: unknown; detail: number }) => void;

let page: FakeDocument;
/** What the window hears a press with, before any part sees it. */
const downs: Down[] = [];

before(() => {
  page = new FakeDocument();
  const view = {
    document: page,
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener(type: string, listener: Down) {
      if (type === 'mousedown') downs.push(listener);
    },
    removeEventListener(type: string, listener: Down) {
      const at = downs.indexOf(listener);
      if (type === 'mousedown' && at >= 0) downs.splice(at, 1);
    },
    // Main, which these parts only ask for pictures: there are none.
    launcher: new Proxy({}, { get: () => () => Promise.resolve(new Map()) }),
  };
  page.defaultView = view;
  Object.assign(page, {
    getElementById: (id: string) =>
      page.body.querySelectorAll(`[id="${id}"]`)[0] ?? null,
  });
  Object.assign(FakeElement.prototype, { scrollIntoView() {} });
  // The list marks itself with data- attributes, which the fake page keeps
  // only for what it draws.
  Object.defineProperty(FakeElement.prototype, 'dataset', {
    get() {
      return {};
    },
  });
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

/** The handlers React gave an element. */
function handlers(element: FakeElement | null | undefined) {
  assert.ok(element, 'the element is there');
  const props = Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1];
  return props as Record<string, ((event: unknown) => void) | undefined>;
}

/** One click of a run of them on `element`, counting `count`: its press,
 *  heard by the window first, then its click, as a browser sends them. */
async function click(element: FakeElement | null | undefined, count: number) {
  assert.ok(element, 'there is something to click');
  const event = {
    target: element,
    currentTarget: element,
    detail: count,
    metaKey: false,
    nativeEvent: {},
    preventDefault() {},
    stopPropagation() {},
  };
  await act(async () => {
    for (const down of downs) down(event);
    handlers(element).onMouseDown?.(event);
  });
  // The press may have closed what it was made on: the click is still its.
  await act(async () => handlers(element).onClick?.(event));
}

/** A double click: its first click on `first`, its second on whatever is
 *  there once the first is done. */
async function doubleClick(
  first: FakeElement | null | undefined,
  second: () => FakeElement | null | undefined,
) {
  await click(first, 1);
  await click(second(), 2);
}

/** Draws `element` into the page, the window listening for presses as the
 *  launcher's does. */
async function drawn(element: () => ReturnType<typeof createElement>) {
  const { createRoot } = await import('react-dom/client');
  const { listenForPresses } =
    require('../../../renderer/launcher/pressStart') as typeof import('../../../renderer/launcher/pressStart');
  const stop = listenForPresses(window as never);
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  const draw = () => act(async () => root.render(element()));
  await draw();
  const button = (name: string) =>
    box
      .querySelector('[role="alertdialog"]')
      ?.querySelectorAll('button')
      .find((one) => one.textContent === name);
  return {
    box,
    draw,
    button,
    dialog: () => box.querySelector('[role="alertdialog"]'),
    done: async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
      stop();
    },
  };
}

describe('a double click on the ⌘K menu’s question', () => {
  const actions: ActionDescriptor[] = [
    { id: 'open', title: 'Open Quicklink', group: 'main', shortcut: '↵' },
    { id: 'edit', title: 'Edit Quicklink', group: 'main', shortcut: '⌘E' },
    {
      id: 'delete',
      title: 'Delete Quicklink',
      group: 'danger',
      destructive: true,
    },
  ];

  /** The menu for "example.com", its question asked. */
  async function asked() {
    const { ActionPanel } =
      require('../../../renderer/launcher/ActionPanel') as typeof import('../../../renderer/launcher/ActionPanel');
    const runs: { action: SubAction; asked?: boolean }[] = [];
    const menu = await drawn(() =>
      createElement(ActionPanel, {
        title: 'example.com',
        moveKeys: DEFAULT_MOVE_KEYS,
        actions,
        confirming: null,
        ask: (action) => menuAsk(action, 'example.com'),
        onRun: (action, yes) => runs.push({ action, asked: yes }),
        onClose: () => {},
      }),
    );
    const row = (name: string) =>
      menu.box
        .querySelectorAll('[role="menuitem"]')
        .find((one) => one.textContent.includes(name));
    await click(row('Delete Quicklink'), 1);
    assert.ok(menu.dialog(), 'the question is shown');
    return { ...menu, runs, row };
  }

  test('on Cancel, runs nothing on the row beneath', async () => {
    const menu = await asked();
    await doubleClick(menu.button('Cancel'), () => menu.row('Edit Quicklink'));
    assert.equal(menu.dialog(), null);
    assert.equal(menu.runs.length, 0);
    await menu.done();
  });

  test('on Delete, deletes once and runs nothing else', async () => {
    const menu = await asked();
    await doubleClick(menu.button('Delete'), () => menu.row('Edit Quicklink'));
    assert.deepEqual(
      menu.runs.map(({ action, asked: yes }) => [action.id, yes]),
      [['delete', true]],
    );
    await menu.done();
  });

  test('on the row that asks, leaves the question to be answered', async () => {
    const menu = await asked();
    // The first click asked; the second lands on the question's buttons,
    // which didn't get the first press.
    await click(menu.button('Delete'), 2);
    await click(menu.button('Cancel'), 2);
    assert.ok(menu.dialog(), 'the question is still asked');
    assert.equal(menu.runs.length, 0);
    // Pressed by keys, or clicked once, they still answer it.
    await click(menu.button('Delete'), 0);
    assert.deepEqual(
      menu.runs.map(({ action, asked: yes }) => [action.id, yes]),
      [['delete', true]],
    );
    await menu.done();
  });

  test('a row clicked on itself still runs, and so does VoiceOver’s press', async () => {
    const menu = await asked();
    await click(menu.button('Cancel'), 1);
    await click(menu.row('Edit Quicklink'), 1);
    await click(menu.row('Open Quicklink'), 0);
    assert.deepEqual(
      menu.runs.map(({ action }) => action.id),
      ['edit', 'open'],
    );
    await menu.done();
  });
});

describe('a double click on a capture’s question, over the list', () => {
  const item = (id: string, title: string) =>
    ({ id, title, source: 'snippet', actions: ['do'] }) as LauncherItem;

  /** The list, with the question asked over it as the launcher asks about
   *  a capture: answered, it closes. */
  async function asked() {
    const { ResultList } =
      require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
    const { ConfirmDialog } =
      require('../../../renderer/launcher/ConfirmDialog') as typeof import('../../../renderer/launcher/ConfirmDialog');
    const ran: string[] = [];
    const answers: string[] = [];
    let open = true;
    const list = await drawn(() =>
      createElement(
        Fragment,
        null,
        createElement(ResultList, {
          sections: [
            {
              heading: 'Results',
              items: [item('a', 'Alpha'), item('b', 'Beta')],
            },
          ],
          selected: 0,
          onSelect: () => {},
          onRun: (row: LauncherItem) => ran.push(row.id),
        }),
        open &&
          createElement(ConfirmDialog, {
            question: 'Delete this capture? It can’t be undone.',
            confirm: 'Delete',
            onConfirm: () => {
              answers.push('delete');
              open = false;
              void list.draw();
            },
            onCancel: () => {
              answers.push('cancel');
              open = false;
              void list.draw();
            },
          }),
      ),
    );
    const row = (id: string) => list.box.querySelector(`[data-item="${id}"]`);
    return { ...list, ran, answers, row };
  }

  for (const name of ['Delete', 'Cancel']) {
    test(`on ${name}, runs no row beneath`, async () => {
      const list = await asked();
      await doubleClick(list.button(name), () => list.row('b'));
      assert.deepEqual(list.answers, [name.toLowerCase()]);
      assert.equal(list.dialog(), null);
      assert.deepEqual(list.ran, []);
      await list.done();
    });
  }

  test('a row double-clicked on itself still runs, once', async () => {
    const list = await asked();
    await click(list.button('Cancel'), 1);
    await doubleClick(list.row('b'), () => list.row('b'));
    assert.deepEqual(list.ran, ['b']);
    await list.done();
  });
});

describe('where a run of clicks began', () => {
  test('a second click is only where the first press was', () => {
    const start = new PressStart<string>();
    const on = (row: string) => (at: string) => at.startsWith(row);
    start.down('row a', 1);
    assert.equal(start.owns(2, on('row a')), true);
    assert.equal(start.owns(2, on('row b')), false);
    // A single click, or a press no pointer made, is always its own.
    assert.equal(start.owns(1, on('row b')), true);
    assert.equal(start.owns(0, on('row b')), true);
    // A second press doesn't move where the run began.
    start.down('row b', 2);
    assert.equal(start.owns(2, on('row b')), false);
    // Nothing pressed yet: no second click is anyone's.
    assert.equal(
      new PressStart<string>().owns(2, () => true),
      false,
    );
  });
});
