// SPDX-License-Identifier: GPL-3.0-or-later
// The folder's Protect What's Private screen says its Set Password is at
// work while the password is set, in the same words and the same way as
// Settings › Offlane Folder's own Set Password: "Setting…", and aria-busy
// for VoiceOver, and only then.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type { OfflaneFolderApi } from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

let page: FakeDocument;
/** Set Password's answer, held until the test lets it go. */
let setting: (() => void) | null = null;
let draw: () => Promise<() => Promise<void>>;

/** Every element under `node`. */
const all = (node: FakeNode): FakeElement[] => [
  ...(node instanceof FakeElement ? [node] : []),
  ...node.childNodes.flatMap(all),
];

const submitButton = () =>
  all(page.body).find(
    (each) =>
      each.tagName === 'BUTTON' && each.getAttribute('type') === 'submit',
  );

/** What React gave an element. */
const propsOf = (element: FakeElement | undefined) => {
  assert.ok(element, 'the element is there');
  return Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as Record<string, (event: unknown) => void>;
};

/** Types `text` into the field labelled `label`. */
async function type(label: string, text: string) {
  const name = all(page.body).find(
    (each) => each.tagName === 'LABEL' && each.textContent === label,
  );
  const field = all(page.body).find(
    (each) => each.getAttribute('id') === name?.getAttribute('for'),
  );
  await act(async () => propsOf(field).onChange({ target: { value: text } }));
}

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder = {
    state: never,
    setPassword: () =>
      new Promise<void>((resolve) => {
        setting = resolve;
      }),
  } as unknown as OfflaneFolderApi;
  const view = {
    document: page,
    offlaneFolder,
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
  const { createRoot } = await import('react-dom/client');
  const { PasswordScreen } =
    await import('../../renderer/settings/folder/FolderSteps');
  draw = async () => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(createElement(PasswordScreen, { onDone: () => {} })),
    );
    return async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
    };
  };
});

describe('the folder’s password screen while it sets the password', () => {
  test('Set Password says Setting… and is busy, and only then', async () => {
    const close = await draw();
    try {
      const before = submitButton();
      assert.equal(before?.textContent, 'Set Password');
      assert.equal(before?.getAttribute('aria-busy'), null);
      await type('Password', 'a long enough secret');
      await type('Type It Again', 'a long enough secret');
      const form = all(page.body).find((each) => each.tagName === 'FORM');
      await act(async () => propsOf(form).onSubmit({ preventDefault() {} }));
      const busy = submitButton();
      assert.equal(busy?.textContent, 'Setting…');
      assert.equal(busy?.getAttribute('aria-busy'), 'true');
      assert.ok(setting, 'the password is being set');
      await act(async () => setting?.());
      await act(async () => {});
      const after = submitButton();
      assert.equal(after?.textContent, 'Set Password');
      assert.equal(after?.getAttribute('aria-busy'), null);
    } finally {
      await close();
    }
  });
});
