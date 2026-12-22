// SPDX-License-Identifier: GPL-3.0-or-later
// Set Password on the folder's screens closes them: the screen that would
// say the password was set goes with its button, and the card on Home
// that opened them goes too, as a folder is chosen. So Home says
// "Password set", and the focus goes to Home's search field, not to the
// page. Not Now on the password's screen says nothing.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type {
  FolderPageView,
  FolderPickView,
  OfflaneFolderApi,
} from '../../shared/offlaneFolder';
import { PASSWORD_SET_WORDS } from '../../renderer/settings/folder/steps';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

let page: FakeDocument;
/** What the page keeps in its storage. */
const kept = new Map<string, string>();
/** The passwords main was asked to set. */
const set: string[] = [];
let searchField: FakeElement;
let draw: () => Promise<() => Promise<void>>;
let showCardAgain: () => void;

const SUGGESTED: FolderPickView = {
  use: 'make',
  where: '~/Offlane',
  found: null,
  notes: [],
};

/** The folder once it is in use, with no password yet. */
const USED: FolderPageView = {
  state: 'ready',
  words: 'Saved to your Offlane folder.',
  private: 'no-password',
  privateWords: 'Not saved to the folder until you set a password.',
  where: '~/Offlane',
  notes: [],
};

/** Every element under `node`. */
const all = (node: FakeNode): FakeElement[] => [
  ...(node instanceof FakeElement ? [node] : []),
  ...node.childNodes.flatMap(all),
];

/** The element whose words are `text`, and that is a `tag`: the last
 *  drawn, which is the screen's where the card behind has the same. */
const find = (text: string, tag = 'BUTTON') =>
  all(page.body).findLast(
    (each) => each.tagName === tag && each.textContent === text,
  );

/** What React gave an element. */
const propsOf = (element: FakeElement | undefined) => {
  assert.ok(element, 'the element is there');
  return Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as Record<string, (event: unknown) => void>;
};

/** Waits for what the page asked main, and what it then drew. */
const settle = async () => {
  for (let at = 0; at < 3; at += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
};

/** Presses a button from the keyboard, which every screen takes. */
async function press(text: string) {
  const button = find(text);
  button?.focus();
  await act(async () =>
    propsOf(button).onClick({
      currentTarget: button,
      detail: 0,
      nativeEvent: { pointerType: '' },
      preventDefault() {},
    }),
  );
  await settle();
}

/** Types `text` into the field labelled `label`. */
async function type(label: string, text: string) {
  const name = find(label, 'LABEL');
  const field = all(page.body).find(
    (each) => each.getAttribute('id') === name?.getAttribute('for'),
  );
  await act(async () => propsOf(field).onChange({ target: { value: text } }));
}

/** Home's status, where what the screens said as they closed is said. */
const status = () =>
  all(page.body).find(
    (each) => each.tagName === 'P' && each.getAttribute('role') === 'status',
  );

/** From Home's card to the password's screen. */
async function toPassword() {
  await press('Choose Offlane Folder…');
  await press('Use This Folder');
  assert.ok(find('Set Password'), 'the password’s screen is shown');
}

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder = {
    state: async () => ({ ...USED, state: 'none', where: null }),
    suggest: async () => SUGGESTED,
    use: async () => USED,
    setPassword: async (password: string) => {
      set.push(password);
      return { note: '' };
    },
    change: never,
    open: never,
  } as unknown as OfflaneFolderApi;
  const view = {
    document: page,
    offlaneFolder,
    downloader: { getSettings: async () => ({ toolkitsOnboarded: true }) },
    // Sharing usage data was answered already, so Home asks nothing else.
    usage: {
      onState: () => () => {},
      state: async () => ({ available: false, asked: true, on: false }),
    },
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
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  });
  searchField = page.createElement('input');
  page.body.appendChild(searchField);
  const { createRoot } = await import('react-dom/client');
  const { FolderCard, showFolderCardAgain } =
    await import('../../renderer/settings/folder/FolderSteps');
  showCardAgain = showFolderCardAgain;
  draw = async () => {
    // Each test starts with the card on Home, as Settings › Support can
    // put it again.
    showCardAgain();
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(
        createElement(FolderCard, { afterGone: () => searchField.focus() }),
      ),
    );
    await settle();
    return async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
    };
  };
});

describe('Set Password on the screens Home’s card opened', () => {
  test('says the password was set, and leaves the focus on the search field', async () => {
    const close = await draw();
    try {
      assert.equal(status()?.textContent, '', 'nothing said yet');
      await toPassword();
      await type('Password', 'a long enough secret');
      await type('Type It Again', 'a long enough secret');
      const form = all(page.body).find((each) => each.tagName === 'FORM');
      await act(async () => propsOf(form).onSubmit({ preventDefault() {} }));
      await settle();
      assert.deepEqual(set, ['a long enough secret']);
      // The screens and the card have gone.
      assert.equal(find('Set Password'), undefined);
      assert.equal(find('Choose Offlane Folder…'), undefined);
      assert.equal(status()?.textContent, PASSWORD_SET_WORDS);
      assert.ok(page.activeElement === searchField, 'not left on the page');
    } finally {
      await close();
    }
  });

  test('says nothing where the password is put off', async () => {
    const close = await draw();
    try {
      await toPassword();
      await press('Not Now');
      assert.equal(find('Set Password'), undefined);
      assert.equal(status()?.textContent, '');
      assert.ok(page.activeElement === searchField, 'not left on the page');
    } finally {
      await close();
    }
  });
});
