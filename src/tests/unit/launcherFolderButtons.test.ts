// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher's two buttons that choose a folder are each read with
// the folder they choose, as both are drawn as "Choose…"; and Script
// Commands' Turn Off, which goes once the folder is off, leaves the focus
// on Choose… rather than on the page.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type {
  LauncherSettingsApi,
  LauncherSettingsState,
} from 'offlane-core/shared/launcher/types';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

let page: FakeDocument;
let scripts: typeof import('../../renderer/components/LauncherScripts');
let notes: typeof import('../../renderer/components/LauncherNotesFolder');
let createRoot: typeof import('react-dom/client').createRoot;
/** Turn Off's answer, held until the test lets it go. */
let turningOff: (() => void) | null = null;
/** Settings' own reload, as on the window's focus, finding the folder off
 *  before Turn Off has answered. */
let reloadedOff: () => Promise<void> = async () => {};

const SCRIPTS = '~/Offlane/support/scripts';

const scriptsState = (on: boolean) =>
  ({
    scriptsFolder: on ? SCRIPTS : null,
    scripts: { count: on ? 2 : 0, problem: null },
  }) as unknown as LauncherSettingsState;

/** Every element under `node`. */
const all = (node: FakeNode): FakeElement[] => [
  ...(node instanceof FakeElement ? [node] : []),
  ...node.childNodes.flatMap(all),
];

/** The button whose words are `text`. */
const button = (text: string) =>
  all(page.body).find(
    (each) => each.tagName === 'BUTTON' && each.textContent === text,
  );

/** Draws `element` on the page; answers how to take it away. */
async function draw(element: ReturnType<typeof createElement>) {
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () => root.render(element));
  await act(async () => new Promise((done) => setTimeout(done, 5)));
  return async () => {
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
    page.activeElement = page.body;
  };
}

/** Presses `target` from the keys: it has the focus, and is pressed
 *  through what React gave it. */
async function press(target: FakeElement | undefined) {
  assert.ok(target, 'the button is there');
  target.focus();
  const props = Object.entries(target).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as { onClick?: () => void } | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  await act(async () => props.onClick?.());
}

before(async () => {
  page = new FakeDocument();
  const notesFolder = {
    state: async () => ({ folder: null, pattern: 'YYYY-MM-DD', problem: null }),
  };
  const view = {
    document: page,
    notesFolder,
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
  ({ createRoot } = await import('react-dom/client'));
  scripts = await import('../../renderer/components/LauncherScripts');
  notes = await import('../../renderer/components/LauncherNotesFolder');
});

/** Script Commands, with its folder on, drawn as Settings › Launcher draws
 *  it: the state it is given changes as the core answers. */
async function drawScripts() {
  let state = scriptsState(true);
  let redraw: () => Promise<void> = async () => {};
  const api = {
    turnOffScripts: () =>
      new Promise<LauncherSettingsState>((resolve) => {
        turningOff = () => resolve(scriptsState(false));
      }),
  } as unknown as LauncherSettingsApi;
  const element = () =>
    createElement(scripts.LauncherScripts, {
      state,
      api,
      folder: { where: '~/Offlane', scriptsInFolder: true },
      onState: (next: LauncherSettingsState) => {
        state = next;
        void redraw();
      },
      onError: () => {},
    });
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  redraw = async () => root.render(element());
  reloadedOff = async () => {
    state = scriptsState(false);
    await redraw();
  };
  await act(async () => root.render(element()));
  return async () => {
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
    page.activeElement = page.body;
  };
}

describe('Settings’ buttons that choose a folder', () => {
  test('Script Commands’ Choose… is read as choosing the scripts folder', async () => {
    const close = await drawScripts();
    try {
      assert.equal(
        button('Choose…')?.getAttribute('aria-label'),
        'Choose Scripts Folder…',
      );
    } finally {
      await close();
    }
  });

  test('Notes Folder’s Choose… is read as choosing the notes folder', async () => {
    const close = await draw(createElement(notes.LauncherNotesFolder));
    try {
      assert.equal(
        button('Choose…')?.getAttribute('aria-label'),
        'Choose Notes Folder…',
      );
    } finally {
      await close();
    }
  });
});

describe('Script Commands’ Turn Off', () => {
  test('gives the focus to Choose… as it goes', async () => {
    const close = await drawScripts();
    try {
      await press(button('Turn Off'));
      assert.ok(turningOff, 'the folder is being turned off');
      // Turn Off is taken from the page, and a browser gives its focus to
      // the page.
      await act(async () => turningOff?.());
      await act(async () => {});
      assert.equal(button('Turn Off'), undefined);
      if (!page.activeElement.isConnected) page.activeElement = page.body;
      assert.ok(
        page.activeElement === button('Choose…'),
        `the focus is on ${page.activeElement.tagName}`,
      );
    } finally {
      await close();
    }
  });

  test('leaves the focus where the person took it meanwhile', async () => {
    const close = await drawScripts();
    try {
      await press(button('Turn Off'));
      const elsewhere = button('Open Folder');
      assert.ok(elsewhere);
      elsewhere.focus();
      await act(async () => turningOff?.());
      await act(async () => {});
      assert.ok(page.activeElement === elsewhere, 'it stays on Open Folder');
    } finally {
      await close();
    }
  });

  test('gives the focus to Choose… when the page learns first that it is off', async () => {
    const close = await drawScripts();
    try {
      await press(button('Turn Off'));
      // Settings asks again (the window gained its focus, or the core said
      // something changed) and hears the folder is off before Turn Off
      // itself answers: Turn Off goes, and its focus with it.
      await act(async () => reloadedOff());
      assert.equal(button('Turn Off'), undefined);
      if (!page.activeElement.isConnected) page.activeElement = page.body;
      await act(async () => turningOff?.());
      await act(async () => {});
      assert.ok(
        page.activeElement === button('Choose…'),
        `the focus is on ${page.activeElement.tagName}`,
      );
    } finally {
      await close();
    }
  });
});
