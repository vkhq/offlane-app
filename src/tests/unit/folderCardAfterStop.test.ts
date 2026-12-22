// SPDX-License-Identifier: GPL-3.0-or-later
// Home's Offlane folder card after Stop Using in Settings › Offlane Folder,
// drawn as the window draws them, Home behind Settings. Choosing a folder
// from the card answers it, so without more the card would never come back
// once the folder is no longer used. Stop Using drops that answer: back on
// Home the card asks again, once, and its Not Now closes it for good as
// before. A Stop Using that fails leaves the answer as it was. Once a
// folder was in use, both say so plainly: Settings that none is in use, not
// that none was chosen yet, and the card what a folder is for. The focus
// goes to what is there next, as each button that had it goes.
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

import { act, createElement, Fragment } from 'react';
import {
  folderDetailsView,
  type FolderDone,
  NO_FOLDER_WORDS,
  type OfflaneFolderApi,
  resultsPlaceWords,
  type SaveResults,
  STOP_WORDS,
  stopResultsWords,
} from '../../shared/offlaneFolder';
import {
  CARD_KEY,
  CARD_WORDS,
  USED_KEY,
} from '../../renderer/settings/folder/steps';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';
const FOLDER = `${HOME}/Offlane`;

/** Where the core says results go once the folder is stopped. */
let goBack: { path: string; kind: string } | null = null;
/** Where Settings › Launcher › Save Results puts results, as main reads
 *  it. */
let saveResults: SaveResults = null;

/** How the core answers `folder.state`, with the folder in use or none. */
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
  ...(inUse && { resultsGoBackTo: goBack }),
});

const details = (inUse: boolean) =>
  folderDetailsView(coreState(inUse), {
    home: HOME,
    suggested: FOLDER,
    saveFolder: `${HOME}/Downloads`,
    saveResults,
  });

let page: FakeDocument;
/** Whether main has a folder in use, as its next answer says. */
let inUse = true;
/** Whether main refuses Stop Using, as when the core is away. */
let stopFails = false;
/** What the page keeps in its storage. */
const kept = new Map<string, string>();
/** What the window tells the page, by event. */
const listeners = new Map<string, Set<() => void>>();

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** Waits for what the page asked main, and what it then drew. */
const settle = async () => {
  for (let at = 0; at < 3; at += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
};

/** Presses a button as a click would, through what React gave it. */
async function press(button: FakeElement | undefined) {
  assert.ok(button, 'the button is there');
  const props = Object.entries(button).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as { onClick?: () => void } | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  await act(async () => props.onClick?.());
  await settle();
}

/** The person comes back to Home, as the window takes the focus again. */
async function backToHome() {
  await act(async () => {
    for (const listener of listeners.get('focus') ?? []) listener();
  });
  await settle();
}

/** Home's card, by its words once a folder was in use. */
const card = () => findAll(page.body, CARD_WORDS.usedBefore);

/** Home's search field, where the focus goes as the card's Not Now goes. */
let searchField: FakeElement;

let draw: () => Promise<() => Promise<void>>;

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder: OfflaneFolderApi = {
    state: async () => details(inUse),
    suggest: never,
    change: never,
    open: never,
    use: never,
    setPassword: never,
    unlock: never,
    details: async () => details(inUse),
    size: async () => null,
    move: never,
    confirmMove: never,
    useHere: never,
    check: never,
    stop: async (): Promise<FolderDone> => {
      if (stopFails) throw new Error('Offlane couldn’t reach its core.');
      inUse = false;
      return { view: details(false), said: null };
    },
    reveal: never,
    resultsHere: never,
    changePassword: never,
    trashOld: never,
    keepOld: never,
  };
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
    addEventListener(name: string, listener: () => void) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)?.add(listener);
    },
    removeEventListener(name: string, listener: () => void) {
      listeners.get(name)?.delete(listener);
    },
  };
  page.defaultView = view;
  // The page's copies are made from `window` and `localStorage` as their
  // modules load, so the fakes are in place first: a Mac whose folder was
  // chosen from the card, which answered it.
  kept.set(CARD_KEY, 'answered');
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
  const { FolderCard } =
    await import('../../renderer/settings/folder/FolderSteps');
  const { OfflaneFolder } =
    await import('../../renderer/settings/folder/OfflaneFolder');
  draw = async () => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(
        createElement(
          Fragment,
          null,
          createElement(FolderCard, {
            afterGone: () => searchField.focus(),
          }),
          createElement(OfflaneFolder),
        ),
      ),
    );
    await settle();
    return async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
    };
  };
});

/** Stop Using…, then Stop Using under its question. */
async function stopUsing() {
  await press(findAll(page.body, 'Stop Using…')[0]);
  await press(findAll(page.body, 'Stop Using').at(-1));
}

describe('Home’s folder card after Stop Using', () => {
  beforeEach(() => {
    inUse = true;
    stopFails = false;
    goBack = null;
    saveResults = null;
    // Each test starts on a Mac whose folder was chosen from the card.
    kept.set(CARD_KEY, 'answered');
  });

  test('a Stop Using that fails keeps the card’s answer', async () => {
    const close = await draw();
    try {
      assert.deepEqual(card(), [], 'a folder is in use');
      stopFails = true;
      await stopUsing();
      assert.match(page.body.textContent, /couldn’t reach its core/);
      assert.equal(
        page.activeElement,
        findAll(page.body, 'Stop Using…')[0],
        'the focus goes back to Stop Using…, not to the page',
      );
      assert.equal(kept.get(CARD_KEY), 'answered');
      await backToHome();
      assert.deepEqual(card(), []);
    } finally {
      await close();
    }
  });

  test('asks again on Home, once, and Not Now closes it for good', async () => {
    const close = await draw();
    try {
      assert.deepEqual(card(), [], 'a folder is in use');
      assert.equal(kept.get(CARD_KEY), 'answered');

      await stopUsing();
      assert.equal(kept.has(CARD_KEY), false, 'the answer is dropped');
      await backToHome();
      assert.equal(card().length, 1, 'Home asks for a folder again');

      await press(findAll(page.body, 'Not Now')[0]);
      assert.deepEqual(card(), []);
      assert.equal(
        page.activeElement,
        searchField,
        'the focus goes to Home’s search field, not to the page',
      );
      assert.equal(kept.get(CARD_KEY), 'answered');
      await backToHome();
      assert.deepEqual(card(), [], 'and it stays closed');
    } finally {
      await close();
    }
  });

  test('its question says Home offers a folder again', async () => {
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      assert.equal(findAll(page.body, STOP_WORDS)[0]?.tagName, 'P');
      // In the order it happens: the scripts come back first.
      assert.equal(
        STOP_WORDS,
        'Your scripts are copied back to this Mac, then Offlane stops saving to this folder. The folder stays as it is, and this Mac keeps everything it has. Home then offers to choose a folder again.',
      );
    } finally {
      await close();
    }
  });

  test('its question says where results go back to, as the core says', async () => {
    goBack = { path: `${HOME}/Downloads`, kind: 'downloads' };
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      const said = findAll(page.body, 'Results go back to ~/Downloads.');
      assert.equal(said[0]?.tagName, 'P');
      assert.equal(stopResultsWords('~/Downloads'), said[0]?.textContent);
      // Said after the question's own words, never in place of them.
      const text = page.body.textContent;
      assert.ok(text.indexOf(STOP_WORDS) < text.indexOf('Results go back'));
    } finally {
      await close();
    }
  });

  test('its question says results stay beside the original where Save Results says so', async () => {
    goBack = { path: `${HOME}/Downloads`, kind: 'downloads' };
    saveResults = 'beside';
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      const words = stopResultsWords('~/Downloads', 'beside');
      assert.equal(findAll(page.body, words)[0]?.tagName, 'P');
      assert.match(words, /^Results keep saving beside the original\./);
      // Only those with no original are said to go back there.
      assert.equal(findAll(page.body, 'Results go back to').length, 0);
    } finally {
      await close();
    }
  });

  test('its question names the place alone where results go to the Download Folder', async () => {
    goBack = { path: `${HOME}/Downloads`, kind: 'downloads' };
    saveResults = 'folder';
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      const said = findAll(page.body, 'Results go back to ~/Downloads.');
      assert.equal(said[0]?.textContent, stopResultsWords('~/Downloads'));
      assert.doesNotMatch(page.body.textContent, /beside the original/);
    } finally {
      await close();
    }
  });

  test('results saved outside the folder are said so, as Save Results says', async () => {
    for (const save of ['folder', 'beside'] as const) {
      saveResults = save;
      const close = await draw();
      try {
        const words = resultsPlaceWords(false, save);
        assert.equal(findAll(page.body, words).length > 0, true, save);
        assert.match(words, /outside your Offlane folder/);
        assert.equal(
          page.body.textContent.includes('beside the original'),
          save === 'beside',
          save,
        );
      } finally {
        await close();
      }
    }
  });

  test('its question says nothing of results that stay where they are', async () => {
    // The core says none: results aren't saved inside the folder.
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      assert.ok(findAll(page.body, STOP_WORDS).length > 0);
      assert.doesNotMatch(page.body.textContent, /Results go back/);
    } finally {
      await close();
    }
  });

  test('the focus goes to Choose Offlane Folder…, not to the page', async () => {
    const close = await draw();
    try {
      await stopUsing();
      const [choose] = findAll(page.body, 'Choose Offlane Folder…').filter(
        (element) => element.tagName === 'BUTTON',
      );
      assert.ok(choose, 'Settings offers a folder again');
      assert.equal(page.activeElement, choose);
    } finally {
      await close();
    }
  });

  test('the focus goes to the status while Choose Offlane Folder… can’t be pressed', async () => {
    const { endFolderChoosing, startFolderChoosing } =
      await import('../../renderer/settings/folder/choosing');
    const close = await draw();
    try {
      // The screens for choosing are open already, from Home's card, so
      // Settings' Choose Offlane Folder… is off as Stop Using ends.
      await act(async () => startFolderChoosing());
      await stopUsing();
      const [choose] = findAll(page.body, 'Choose Offlane Folder…').filter(
        (element) => element.tagName === 'BUTTON',
      );
      assert.ok(choose?.disabled, 'Choose Offlane Folder… is off');
      // Compared by identity: a failed deep comparison of two elements
      // walks the whole page.
      assert.ok(
        page.activeElement === findAll(page.body, NO_FOLDER_WORDS.status)[0],
        'the focus goes to the line saying none is in use, not to the page',
      );
    } finally {
      await act(async () => endFolderChoosing());
      await close();
    }
  });

  test('says no folder is in use, and the card says what one is for', async () => {
    const close = await draw();
    try {
      assert.equal(kept.get(USED_KEY), 'used', 'a folder in use is noted');
      await stopUsing();
      assert.equal(findAll(page.body, NO_FOLDER_WORDS.usedIntro).length, 1);
      assert.match(NO_FOLDER_WORDS.usedIntro, /^No folder in use\./);
      assert.doesNotMatch(page.body.textContent, /No folder chosen yet/);
      await backToHome();
      assert.equal(card().length, 1);
      assert.doesNotMatch(page.body.textContent, /Offlane can now save/);
      assert.equal(kept.get(USED_KEY), 'used', 'and stays noted');
    } finally {
      await close();
    }
  });
});
