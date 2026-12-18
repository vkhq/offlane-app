// SPDX-License-Identifier: GPL-3.0-or-later
// The screen for an Offlane folder in use already, opened from Settings as
// the window draws it, with its effects run. macOS's folder dialog answers
// while it is still closing over the window, so the window isn't in front
// as the screen is drawn: the focus the screen gives itself then is lost.
// The screen must still be drawn over the whole page, never inside
// Settings' panel, and take the focus once the window is in front again;
// a Tab from anywhere else lands inside it, and Settings' own hold on Tab
// never hears it. Three times in a row, as a person trying it again would.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import { insideView } from '../../shared/folderOpening';
import type {
  FolderPickView,
  OfflaneFolderApi,
} from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

type Listener = (event: unknown) => void;

let page: FakeDocument;
/** What the window tells the page, by event, as capture or not. */
const listeners: { name: string; fn: Listener; capture: boolean }[] = [];
/** Settings' own hold on Tab: whether it heard a press. */
let settingsHeardTab = 0;
/** The folder dialog's answer, given when a test says so. */
let answerOpen: (pick: FolderPickView) => void = () => {};

/** A folder copied from another Mac, with a password. */
const COPIED: FolderPickView = {
  use: 'open',
  where: '~/Copied/Offlane',
  found: null,
  notes: [],
  inside: insideView({
    usedBy: 'other',
    macName: 'Studio Mac',
    locked: true,
    holds: [{ name: 'snippets', count: 3 }],
    short: [],
    setUpLike: true,
    savedAt: 1_765_000_000_000,
  }),
};

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** The dialogs open under `node`. */
function dialogs(node: FakeNode): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => dialogs(child));
  return node instanceof FakeElement && node.getAttribute('role') === 'dialog'
    ? [node, ...inner]
    : inner;
}

/** Presses a button with the mouse, through what React gave it: the
 *  press begins on it, then the click. */
async function press(button: FakeElement | undefined) {
  assert.ok(button, 'the button is there');
  const props = Object.entries(button).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as
    | {
        onPointerDown?: (event: unknown) => void;
        onClick?: (event: unknown) => void;
      }
    | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  const event = {
    currentTarget: button,
    detail: 1,
    nativeEvent: { pointerType: 'mouse' },
    preventDefault() {},
  };
  await act(async () => {
    props.onPointerDown?.(event);
    props.onClick?.(event);
  });
  await act(async () => {});
}

/** The window comes to the front again, and puts back the focus it had. */
async function toFront() {
  page.ignoresFocus = false;
  await act(async () => {
    for (const { name, fn } of listeners.slice()) if (name === 'focus') fn({});
  });
  await act(async () => new Promise((done) => setTimeout(done, 5)));
}

/** A Tab press, heard by the window's listeners in the browser's order:
 *  those that capture it first, until one stops it. */
function tab() {
  let stopped = false;
  const event = {
    key: 'Tab',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    stopImmediatePropagation() {
      stopped = true;
    },
  };
  for (const capture of [true, false]) {
    for (const each of listeners.slice()) {
      if (stopped) return;
      if (each.name === 'keydown' && each.capture === capture) each.fn(event);
    }
  }
}

let draw: () => Promise<{ panel: FakeElement; close: () => Promise<void> }>;

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder = {
    state: never,
    suggest: async () => ({
      use: 'make',
      where: '~/Offlane',
      found: null,
      notes: [],
    }),
    change: never,
    open: () =>
      new Promise<FolderPickView>((done) => {
        answerOpen = done;
      }),
    use: never,
  } as unknown as OfflaneFolderApi;
  const view = {
    document: page,
    offlaneFolder,
    usage: {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener(name: string, fn: Listener, capture?: boolean) {
      listeners.push({ name, fn, capture: capture === true });
    },
    removeEventListener(name: string, fn: Listener) {
      const at = listeners.findIndex(
        (each) => each.name === name && each.fn === fn,
      );
      if (at !== -1) listeners.splice(at, 1);
    },
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // Settings' hold on Tab, as it listens: on the window, not capturing.
  view.addEventListener('keydown', (event) => {
    if ((event as { key: string }).key === 'Tab') settingsHeardTab += 1;
  });
  const { createRoot } = await import('react-dom/client');
  const { FolderSteps } =
    await import('../../renderer/settings/folder/FolderSteps');
  draw = async () => {
    // Settings' panel, which the screens are opened from.
    const panel = page.createElement('div');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Settings');
    page.body.appendChild(panel);
    const root = createRoot(panel as never);
    await act(async () => {
      root.render(
        createElement(FolderSteps, { keepsResults: true, onDone: () => {} }),
      );
    });
    await act(async () => {});
    return {
      panel,
      close: async () => {
        await act(async () => root.unmount());
        panel.parentNode?.removeChild(panel);
      },
    };
  };
});

describe('the folder dialog answering as it closes over the window', () => {
  test('the screen is drawn over the page and takes the focus, every time', async () => {
    const { panel, close } = await draw();
    try {
      for (const time of [1, 2, 3]) {
        const at = `try ${time}`;
        await press(findAll(page.body, 'I Already Have an Offlane Folder…')[0]);
        // The folder dialog answers while it is still closing: the window
        // isn't in front, and the focus the screen gives itself is lost.
        page.ignoresFocus = true;
        page.activeElement = page.body;
        await act(async () => answerOpen(COPIED));
        await act(async () => {});

        const shown = dialogs(page.body).filter(
          (each) => each.getAttribute('aria-label') !== 'Settings',
        );
        assert.equal(shown.length, 1, at);
        const [screen] = shown;
        assert.match(screen.textContent, /Open Your Offlane Folder/, at);
        // Drawn on the page itself, over everything, never inside the
        // panel it was opened from.
        assert.equal(panel.contains(screen), false, at);
        assert.equal(screen.parentNode?.parentNode, page.body, at);
        assert.equal(screen.contains(page.activeElement), false, at);

        // The window comes back to the front: the focus goes into the
        // screen, on the password the folder asks for.
        await toFront();
        assert.ok(screen.contains(page.activeElement), at);
        assert.match(
          page.activeElement.getAttribute('id') ?? '',
          /-password$/,
          at,
        );

        // Focus that falls out again is brought back by Tab, and Settings
        // behind it never hears the press.
        page.activeElement = page.body;
        const heard = settingsHeardTab;
        tab();
        assert.ok(screen.contains(page.activeElement), at);
        assert.equal(settingsHeardTab, heard, at);

        // Back, to try again.
        await press(findAll(screen, 'Back')[0]);
        assert.equal(
          findAll(page.body, 'Open Your Offlane Folder').length,
          0,
          at,
        );
      }
    } finally {
      await close();
    }
    // Nothing of the screens is left on the page once they close.
    assert.equal(dialogs(page.body).length, 0);
    assert.equal(
      listeners.filter(({ name }) => name === 'focus').length,
      0,
      'the window is no longer listened to for its focus',
    );
  });
});
