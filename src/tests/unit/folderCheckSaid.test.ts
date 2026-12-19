// SPDX-License-Identifier: GPL-3.0-or-later
// What Check Folder and Stop Using say, in Settings › Offlane Folder: under
// the Folder section that holds their buttons, near the bottom of the page,
// never under the folder's own section at the top, which is scrolled out
// of view by then. It is brought into view as it is said. Once Stop Using
// is done, the page says where results are saved now.
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

import { act, createElement } from 'react';
import {
  folderDetailsView,
  type FolderDone,
  type OfflaneFolderApi,
  resultsBackWords,
} from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';
const FOLDER = `${HOME}/Offlane`;
const MATCHED = 'Everything matched. Nothing needed putting right.';

/** Whether a folder is in use, as main's next answer says. */
let inUse = true;

const details = () =>
  folderDetailsView(
    {
      path: inUse ? FOLDER : null,
      state: inUse ? 'ready' : 'none',
      words: 'Saved to your Offlane folder.',
      private: 'saved',
      privateWords: 'What’s private is locked with your password.',
      savedAt: 1_700_000_000_000,
      waiting: 0,
      newer: 0,
      damaged: 0,
      newerIn: [],
      damagedIn: [],
      missingIn: [],
      notes: [],
      moving: null,
      resultsGoBackTo: { path: `${HOME}/Downloads`, kind: 'downloads' },
    },
    {
      home: HOME,
      suggested: FOLDER,
      saveFolder: inUse ? `${FOLDER}/data` : null,
    },
  );

let page: FakeDocument;
/** Whether main refuses Check Folder, and Stop Using, as when the core is
 *  away. */
let fails = false;
/** What Stop Using says once done, as main answers it. */
const BACK = resultsBackWords('~/Downloads');
/** The elements brought into view, in turn. */
const scrolled: FakeElement[] = [];

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** What is said with `text`: the elements that say it with a role, as
 *  VoiceOver reads them, without those that only hold them. */
const saidWith = (text: string) =>
  findAll(page.body, text).filter((element) => element.hasAttribute('role'));

/** The section `node` is in. */
function sectionOf(node: FakeNode | undefined): FakeElement {
  let at: FakeNode | null | undefined = node;
  while (at && !(at instanceof FakeElement && at.tagName === 'SECTION')) {
    at = at.parentNode;
  }
  assert.ok(at instanceof FakeElement, 'it is in a section');
  return at;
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

let draw: () => Promise<() => Promise<void>>;

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder: OfflaneFolderApi = {
    state: async () => details(),
    suggest: never,
    change: never,
    open: never,
    use: never,
    setPassword: never,
    unlock: never,
    details: async () => details(),
    size: async () => null,
    move: never,
    confirmMove: never,
    useHere: never,
    check: async (): Promise<FolderDone> => {
      if (fails) throw new Error('Offlane couldn’t reach its core.');
      return { view: details(), said: MATCHED };
    },
    stop: async (): Promise<FolderDone> => {
      if (fails) throw new Error('The folder couldn’t be let go of now.');
      inUse = false;
      return { view: details(), said: BACK };
    },
    reveal: never,
    resultsHere: never,
    changePassword: never,
    trashOld: never,
    keepOld: never,
  };
  // Anything brought into view is noted, so the test can say which.
  Object.assign(FakeElement.prototype, {
    scrollIntoView(this: FakeElement) {
      scrolled.push(this);
    },
  });
  const view = {
    document: page,
    offlaneFolder,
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
  const { OfflaneFolder } =
    await import('../../renderer/settings/folder/OfflaneFolder');
  draw = async () => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () => root.render(createElement(OfflaneFolder)));
    await settle();
    return async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
    };
  };
});

describe('what Check Folder and Stop Using say, and where', () => {
  beforeEach(() => {
    inUse = true;
    fails = false;
    scrolled.length = 0;
  });

  test('Check Folder’s answer is said by its button, and brought into view', async () => {
    const close = await draw();
    try {
      const top = sectionOf(findAll(page.body, 'Show in Finder')[0]);
      const folder = sectionOf(findAll(page.body, 'Check Folder')[0]);
      // Compared as yes or no: a failing comparison of two elements would
      // print the whole page.
      assert.ok(top !== folder);

      await press(findAll(page.body, 'Check Folder')[0]);
      const said = saidWith(MATCHED);
      assert.equal(said.length, 1, 'said once');
      assert.ok(sectionOf(said[0]) === folder, 'under the Folder section');
      assert.doesNotMatch(top.textContent, /Everything matched/);
      assert.equal(said[0].getAttribute('role'), 'status');
      assert.ok(
        scrolled.some((element) => element.textContent === MATCHED),
        'brought into view',
      );
    } finally {
      await close();
    }
  });

  test('a Check Folder that fails says why there too', async () => {
    const close = await draw();
    try {
      fails = true;
      await press(findAll(page.body, 'Check Folder')[0]);
      const said = saidWith('Offlane couldn’t reach its core.');
      assert.equal(said.length, 1);
      assert.ok(
        sectionOf(said[0]) === sectionOf(findAll(page.body, 'Check Folder')[0]),
        'under the Folder section',
      );
      assert.equal(said[0].getAttribute('role'), 'alert');
    } finally {
      await close();
    }
  });

  test('a Stop Using that fails says why under its button', async () => {
    const close = await draw();
    try {
      fails = true;
      await press(findAll(page.body, 'Stop Using…')[0]);
      await press(findAll(page.body, 'Stop Using').at(-1));
      const said = saidWith('The folder couldn’t be let go of now.');
      assert.equal(said.length, 1);
      assert.ok(
        sectionOf(said[0]) === sectionOf(findAll(page.body, 'Stop Using…')[0]),
        'under the Folder section',
      );
    } finally {
      await close();
    }
  });

  test('Stop Using’s question is brought whole into view, the focus on Cancel', async () => {
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      const cancel = findAll(page.body, 'Cancel').find(
        (element) => element.tagName === 'BUTTON',
      );
      assert.ok(cancel, 'the question is open');
      // The question itself, its words and its buttons, not just Cancel.
      const question = cancel.parentNode?.parentNode;
      assert.ok(question instanceof FakeElement);
      assert.ok(
        scrolled.some((element) => element === question),
        'the whole question is brought into view',
      );
      assert.match(question.textContent, /Results go back to ~\/Downloads\./);
      assert.ok(page.activeElement === cancel, 'the focus stays on Cancel');
      // The whole box, to the panel's own edge: the question keeps a margin
      // as tall as the footer's and the panel's padding under it, and the
      // panel's border, so they come into view with it.
      const footer = question.parentNode;
      const panel = footer?.parentNode;
      assert.ok(footer instanceof FakeElement && panel instanceof FakeElement);
      const px = (classes: string, pattern: RegExp) =>
        Number(pattern.exec(classes)?.[1] ?? 0) * 4;
      const under =
        px(footer.getAttribute('class') ?? '', /\bpb-(\d+(?:\.\d+)?)\b/) +
        px(panel.getAttribute('class') ?? '', /\bpy-(\d+(?:\.\d+)?)\b/) +
        (/\bborder\b/.test(panel.getAttribute('class') ?? '') ? 1 : 0);
      const margin = px(
        question.getAttribute('class') ?? '',
        /\bscroll-mb-(\d+(?:\.\d+)?)\b/,
      );
      assert.ok(under > 0, 'the panel has room under the question');
      assert.ok(margin >= under, `a margin of ${margin}px covers ${under}px`);
    } finally {
      await close();
    }
  });

  test('once Stop Using is done, Settings says where results go now', async () => {
    const close = await draw();
    try {
      assert.match(page.body.textContent, /~\/Offlane\/data/);
      await press(findAll(page.body, 'Stop Using…')[0]);
      await press(findAll(page.body, 'Stop Using').at(-1));
      assert.equal(saidWith(BACK).length, 1, 'said once');
      assert.match(page.body.textContent, /Not in use/);
      assert.doesNotMatch(page.body.textContent, /~\/Offlane\/data/);
    } finally {
      await close();
    }
  });
});
