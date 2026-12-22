// SPDX-License-Identifier: GPL-3.0-or-later
// Choosing the Offlane folder from Settings › Offlane Folder, drawn as the
// window draws it, with its effects run: Choose Offlane Folder… opens the folder's
// screen, and nothing else opens by itself while a folder is chosen. Once
// Use This Folder has used it, the folder's screen closes and the
// password's opens, once, and stays open, through the page's refresh
// showing the folder in use behind it, until the person answers it. Then
// Settings shows the folder in use, with no screen left open.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement, Fragment } from 'react';
import {
  folderDetailsView,
  type FolderPageView,
  type FolderPickView,
  type OfflaneFolderApi,
} from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';
const FOLDER = `${HOME}/Offlane`;

/** How the core answers `folder.state`, with no folder or the one in use. */
const coreState = (inUse: boolean) => ({
  path: inUse ? FOLDER : null,
  state: inUse ? 'ready' : 'none',
  words: inUse ? 'Saved to your Offlane folder.' : 'No Offlane folder yet.',
  private: 'no-password',
  privateWords: 'Not saved to the folder until you set a password.',
  savedAt: inUse ? 1_700_000_000_000 : null,
  waiting: 0,
  newer: 0,
  damaged: 0,
  newerIn: [],
  damagedIn: [],
  missingIn: [],
  notes: [],
  moving: null,
});

const details = (inUse: boolean) =>
  folderDetailsView(coreState(inUse), {
    home: HOME,
    suggested: FOLDER,
    saveFolder: `${HOME}/Downloads`,
  });

/** The folder suggested, as main shows it: empty, so made as it is. */
const suggested: FolderPickView = {
  use: 'make',
  where: '~/Offlane',
  found: null,
  notes: [],
} as unknown as FolderPickView;

/** The folder used, as main answers Use This Folder. */
const used = {
  state: 'ready',
  words: 'Saved to your Offlane folder.',
  private: 'no-password',
  privateWords: 'Not saved to the folder until you set a password.',
  where: '~/Offlane',
  notes: [],
} as unknown as FolderPageView;

let page: FakeDocument;
/** What the page asked of main, by method. */
const asked: string[] = [];
/** Whether main has a folder in use, as its next answer says. */
let inUse = false;
/** What the window tells the page, by event: the page asks again on focus. */
const listeners = new Map<string, Set<() => void>>();

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** The dialogs open under `node`, by the id of their title. */
function dialogs(node: FakeNode): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => dialogs(child));
  return node instanceof FakeElement && node.getAttribute('role') === 'dialog'
    ? [node, ...inner]
    : inner;
}

/** Presses a button as a click would, through what React gave it. */
async function press(button: FakeElement | undefined) {
  assert.ok(button, 'the button is there');
  const props = Object.entries(button).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as { onClick?: () => void } | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  await act(async () => props.onClick?.());
  await act(async () => {});
}

/** The page asks main again how the folder stands, as on its refresh. */
async function refresh() {
  await act(async () => {
    for (const listener of listeners.get('focus') ?? []) listener();
  });
  await act(async () => {});
}

let draw: () => Promise<{ box: FakeElement; close: () => Promise<void> }>;

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const noted =
    <T>(method: string, answer: () => T) =>
    async () => {
      asked.push(method);
      return answer();
    };
  const offlaneFolder: OfflaneFolderApi = {
    state: never,
    suggest: noted('suggest', () => suggested),
    change: never,
    open: never,
    use: noted('use', () => {
      inUse = true;
      return used;
    }),
    setPassword: never,
    unlock: never,
    details: noted('details', () => details(inUse)),
    size: async () => null,
    move: never,
    confirmMove: never,
    useHere: never,
    check: never,
    stop: never,
    reveal: never,
    resultsHere: never,
    changePassword: never,
    trashOld: never,
    keepOld: never,
  };
  const view = {
    document: page,
    offlaneFolder,
    usage: {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener(name: string, listener: () => void) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)?.add(listener);
    },
    removeEventListener(name: string, listener: () => void) {
      listeners.get(name)?.delete(listener);
    },
  };
  page.defaultView = view;
  // The page's copies are made from `window` as their modules load, so the
  // fake page is in place first.
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { OfflaneFolder } =
    await import('../../renderer/settings/folder/OfflaneFolder');
  const { SettingsFolderSteps } =
    await import('../../renderer/settings/folder/SettingsSteps');
  draw = async () => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    // The page, and the folder's screens, which the window draws.
    await act(async () =>
      root.render(
        createElement(
          Fragment,
          null,
          createElement(OfflaneFolder),
          createElement(SettingsFolderSteps),
        ),
      ),
    );
    await act(async () => {});
    return {
      box,
      close: async () => {
        await act(async () => root.unmount());
        box.parentNode?.removeChild(box);
      },
    };
  };
});

describe('choosing the folder from Settings', () => {
  test('nothing opens by itself, and the password’s screen opens once, after the folder is used, until it is answered', async () => {
    const { close } = await draw();
    // Closed whatever is found, so the page's refresh stops with it.
    try {
      assert.ok(findAll(page.body, 'Not in use').length > 0, 'no folder yet');
      assert.deepEqual(dialogs(page.body), []);

      await press(findAll(page.body, 'Choose Offlane Folder…')[0]);
      // The folder's screen, with the folder suggested, and nothing more:
      // no password is asked for while a folder is chosen.
      assert.equal(dialogs(page.body).length, 1);
      assert.match(page.body.textContent, /Choose a Folder for Offlane/);
      assert.doesNotMatch(page.body.textContent, /Protect What’s Private/);
      // A refresh while the folder is chosen opens nothing either.
      await refresh();
      assert.equal(dialogs(page.body).length, 1);
      assert.doesNotMatch(page.body.textContent, /Protect What’s Private/);

      await press(findAll(page.body, 'Use This Folder').at(-1));
      // The folder's screen has closed, and the password's is the one open.
      assert.equal(dialogs(page.body).length, 1);
      assert.doesNotMatch(page.body.textContent, /Choose a Folder for Offlane/);
      assert.match(page.body.textContent, /Protect What’s Private/);

      // The page's refresh shows the folder in use behind it: the password's
      // screen stays as it was, and the folder's isn't shown again, nor is
      // the folder suggested again, which the core would refuse now.
      await refresh();
      await refresh();
      assert.equal(dialogs(page.body).length, 1);
      assert.match(page.body.textContent, /Protect What’s Private/);
      assert.doesNotMatch(page.body.textContent, /Choose a Folder for Offlane/);
      assert.doesNotMatch(page.body.textContent, /already uses a folder/);
      assert.deepEqual(
        asked.filter((method) => method === 'suggest' || method === 'use'),
        ['suggest', 'use'],
      );

      // Answered: no screen is left, and Settings shows the folder in use.
      await press(findAll(page.body, 'Not Now')[0]);
      assert.deepEqual(dialogs(page.body), []);
      assert.match(page.body.textContent, /~\/Offlane/);
      assert.match(page.body.textContent, /Saved to your Offlane folder\./);
      assert.equal(findAll(page.body, 'Not in use').length, 0);
      assert.equal(findAll(page.body, 'Choose Offlane Folder…').length, 0);
    } finally {
      await close();
    }
  });
});
