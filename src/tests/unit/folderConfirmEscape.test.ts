// SPDX-License-Identifier: GPL-3.0-or-later
// Escape in a question on Settings › Offlane Folder, such as the one Move
// to Trash… asks: it puts the question away as Cancel does, and goes no
// further, so Settings behind it stays open; and the focus goes back to
// Move to Trash…, as it does after Cancel.
//
// There is no browser here, so the question is drawn into a small fake
// page with only the parts React and the page use, its effects run.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement, type ReactNode } from 'react';

import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

let page: FakeDocument;
type Page = typeof import('../../renderer/settings/folder/OfflaneFolder');
let Confirm: Page['Confirm'];
let OldCopy: Page['OldCopy'];

/** The element under `node` whose text is `text`, innermost first. */
function find(node: FakeNode, text: string): FakeElement | null {
  for (const child of node.childNodes) {
    const inner = find(child, text);
    if (inner) return inner;
  }
  return node instanceof FakeElement && node.textContent === text ? node : null;
}

/** What React gave an element to handle its events. */
const propsOf = (element: FakeElement | null) =>
  Object.entries(element ?? {}).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as
    | {
        onKeyDown?: (event: unknown) => void;
        onClick?: (event: unknown) => void;
      }
    | undefined;

/** A key pressed, as React gives it, saying what was done with it. */
function keyPress(key: string, isComposing = false) {
  const done = { prevented: false, stopped: false };
  return {
    done,
    event: {
      key,
      nativeEvent: { isComposing },
      preventDefault: () => void (done.prevented = true),
      stopPropagation: () => void (done.stopped = true),
    },
  };
}

before(async () => {
  page = new FakeDocument();
  const view = {
    document: page,
    usage: {},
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
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  ({ Confirm, OldCopy } =
    await import('../../renderer/settings/folder/OfflaneFolder'));
});

/** Draws `element`, and gives its box and a way to draw it again. */
async function drawn(element: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () => root.render(element));
  return {
    box,
    again: async (next: ReactNode) => act(async () => root.render(next)),
    done: async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
    },
  };
}

describe('Escape in a question on the folder’s page', () => {
  test('is Cancel, and goes no further', async () => {
    let cancelled = 0;
    let confirmed = 0;
    const question = await drawn(
      createElement(Confirm, {
        action: 'Move to Trash',
        danger: true,
        onConfirm: () => void (confirmed += 1),
        onCancel: () => void (cancelled += 1),
        children: 'Move the old copy to the Trash?',
      }),
    );
    const keys = propsOf(question.box.children[0])?.onKeyDown;
    assert.ok(keys, 'the question hears keys');
    const escape = keyPress('Escape');
    await act(async () => keys(escape.event));
    assert.equal(cancelled, 1);
    assert.equal(confirmed, 0);
    // Settings hears Escape on the window: it never gets there.
    assert.deepEqual(escape.done, { prevented: true, stopped: true });

    // Any other key, or Escape that ends typing in another script, is
    // left alone.
    for (const other of [keyPress('Enter'), keyPress('Escape', true)]) {
      await act(async () => keys(other.event));
      assert.deepEqual(other.done, { prevented: false, stopped: false });
    }
    assert.equal(cancelled, 1);
    await question.done();
  });

  test('sends the focus back to Move to Trash…, as Cancel does', async () => {
    let asked = false;
    let cancelled = 0;
    const row = (count: number) =>
      createElement(
        'div',
        null,
        createElement(OldCopy, {
          old: '~/Old/Offlane',
          disabled: false,
          trashing: false,
          cancelled: count,
          onKeep: () => {},
          onTrash: () => void (asked = true),
        }),
        asked &&
          createElement(Confirm, {
            action: 'Move to Trash',
            danger: true,
            onConfirm: () => {},
            // As the page does: the question goes, and is counted.
            onCancel: () => {
              asked = false;
              cancelled += 1;
            },
            children: 'Move the old copy to the Trash?',
          }),
      );
    const settings = await drawn(row(cancelled));
    const trash = find(settings.box, 'Move to Trash…');
    await act(async () => propsOf(trash)?.onClick?.({}));
    await settings.again(row(cancelled));
    // Cancel has the focus as the question opens.
    assert.equal(page.activeElement.textContent, 'Cancel');

    const question = find(settings.box, 'Cancel')?.parentNode?.parentNode;
    const keys = propsOf(question as FakeElement)?.onKeyDown;
    assert.ok(keys, 'the question hears keys');
    await act(async () => keys(keyPress('Escape').event));
    await settings.again(row(cancelled));
    assert.equal(find(settings.box, 'Cancel'), null, 'the question is gone');
    assert.equal(page.activeElement, trash);
    await settings.done();
  });
});
