// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder, on results and on the question before Stop
// Using. The question says what happens to results whether they are saved
// inside the folder or outside it, and is read with the button the focus
// lands on. What comes of the Results row's button is said in that row: a
// folder the core refuses for results was said two sections above, under
// how the Offlane folder stands, as if it were about that folder; and
// choosing a place still inside the Offlane folder said nothing at all.
//
// There is no browser here, so the page is drawn into a small fake page.
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

import { act, createElement } from 'react';
import {
  folderDetailsView,
  type OfflaneFolderApi,
  RESULTS_STILL_INSIDE,
  resultsChosenWords,
  STOP_WORDS,
  stopResultsLine,
  stopResultsStayWords,
  stopResultsWords,
} from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';
const FOLDER = `${HOME}/Offlane`;
const INSIDE = `${FOLDER}/data`;
const OUTSIDE = `${HOME}/Pictures/results`;
const REFUSED = 'Choose a folder of your own.';

/** Where results are saved, as main's next answer says. */
let saveFolder = INSIDE;

const details = () =>
  folderDetailsView(
    {
      path: FOLDER,
      state: 'ready',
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
      // The core names a place to go back to only for results saved
      // inside the folder.
      resultsGoBackTo:
        saveFolder === INSIDE
          ? { path: `${HOME}/Downloads`, kind: 'downloads' }
          : null,
    },
    { home: HOME, suggested: FOLDER, saveFolder, saveResults: 'folder' },
  );

describe('what the question before Stop Using says of results', () => {
  const view = (
    over: Partial<Parameters<typeof stopResultsLine>[0]> = {},
  ): Parameters<typeof stopResultsLine>[0] => ({
    resultsGoBackTo: null,
    results: null,
    saveResults: 'folder',
    ...over,
  });
  const outside = { place: '~/Pictures/results', inFolder: false };
  const inside = { place: '~/Offlane/data', inFolder: true };

  test('saved inside the folder: where they go back to, as before', () => {
    assert.equal(
      stopResultsLine(
        view({ resultsGoBackTo: '~/Downloads', results: inside }),
      ),
      stopResultsWords('~/Downloads'),
    );
    assert.equal(
      stopResultsWords('~/Downloads'),
      'Results go back to ~/Downloads.',
    );
  });

  test('saved outside it: that they keep saving where they are', () => {
    assert.equal(
      stopResultsLine(view({ results: outside })),
      'Results keep saving to ~/Pictures/results.',
    );
    assert.equal(
      stopResultsStayWords('~/Pictures/results'),
      'Results keep saving to ~/Pictures/results.',
    );
  });

  test('beside the original, only those with no original are saved there', () => {
    assert.equal(
      stopResultsLine(view({ results: outside, saveResults: 'beside' })),
      'Results keep saving beside the original. Those with no original, such as a download, keep saving to ~/Pictures/results.',
    );
    // Not known, it is the place alone.
    assert.equal(
      stopResultsLine(view({ results: outside, saveResults: null })),
      stopResultsStayWords('~/Pictures/results'),
    );
  });

  test('nothing where it can’t be told', () => {
    assert.equal(stopResultsLine(view()), null);
    // Saved inside, and the core names no place yet.
    assert.equal(stopResultsLine(view({ results: inside })), null);
  });
});

describe('what the Results row says of a folder chosen', () => {
  test('one still inside the Offlane folder: that nothing changed, and why', () => {
    assert.equal(
      RESULTS_STILL_INSIDE,
      'That’s inside your Offlane folder, so results still come along with it.',
    );
    const inside = { results: { place: '~/Offlane/data', inFolder: true } };
    assert.equal(resultsChosenWords(true, inside), RESULTS_STILL_INSIDE);
  });

  test('nothing where the dialog was closed, or results are now outside', () => {
    const inside = { results: { place: '~/Offlane/data', inFolder: true } };
    const outside = { results: { place: '~/Pictures', inFolder: false } };
    assert.equal(resultsChosenWords(false, inside), '');
    assert.equal(resultsChosenWords(true, outside), '');
    assert.equal(resultsChosenWords(true, { results: null }), '');
  });
});

let page: FakeDocument;
/** What the folder dialog answers next: the folder chosen, as a path main
 *  keeps to itself; null for a dialog closed; or a refusal. */
let chooses: string | null | Error = null;

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** Every element under `node`. */
function all(node: FakeNode): FakeElement[] {
  const inner = node.childNodes.flatMap(all);
  return node instanceof FakeElement ? [node, ...inner] : inner;
}

/** What is said with `text`: the elements that say it with a role. */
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

/** The words an element is described by, as its aria-describedby names
 *  them. */
function described(element: FakeElement | undefined): string {
  const id = element?.getAttribute('aria-describedby');
  assert.ok(id, 'it is described');
  const words = all(page.body).find((one) => one.getAttribute('id') === id);
  assert.ok(words, 'by something on the page');
  return words.textContent;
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
/** Whether main can't say how the folder stands just now. */
let detailsFail = false;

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
    details: async () => {
      if (detailsFail) throw new Error('Offlane couldn’t reach its core.');
      return details();
    },
    size: async () => null,
    move: never,
    confirmMove: never,
    useHere: never,
    check: never,
    stop: never,
    reveal: never,
    resultsHere: async () => {
      throw new Error('The folder couldn’t be written to.');
    },
    changePassword: never,
    trashOld: never,
    keepOld: never,
  };
  // The folder dialog, and the core behind it, which keeps the folder
  // chosen or refuses it.
  const downloader = {
    chooseDownloadDir: async () => {
      if (chooses instanceof Error) throw chooses;
      if (chooses === null) return null;
      saveFolder = chooses;
      return 'chosen';
    },
  };
  Object.assign(FakeElement.prototype, { scrollIntoView() {} });
  const view = {
    document: page,
    offlaneFolder,
    downloader,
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

beforeEach(() => {
  saveFolder = INSIDE;
  chooses = null;
  detailsFail = false;
});

describe('the question before Stop Using, on the page', () => {
  /** The question's box: the group its words describe. */
  const question = () =>
    all(page.body).find(
      (one) =>
        one.getAttribute('role') === 'group' &&
        one.hasAttribute('aria-describedby') &&
        one.textContent.includes(STOP_WORDS),
    );

  test('with results inside the folder, says where they go back to', async () => {
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      assert.ok(
        question()?.textContent.includes('Results go back to ~/Downloads.'),
      );
      assert.doesNotMatch(question()?.textContent ?? '', /keep saving/);
    } finally {
      await close();
    }
  });

  test('with results outside it, says they keep saving where they are', async () => {
    saveFolder = OUTSIDE;
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      assert.ok(
        question()?.textContent.includes(
          'Results keep saving to ~/Pictures/results.',
        ),
        question()?.textContent ?? 'no question',
      );
      assert.doesNotMatch(question()?.textContent ?? '', /go back/);
    } finally {
      await close();
    }
  });

  test('is read with Cancel, where the focus lands, and with its group', async () => {
    saveFolder = OUTSIDE;
    const close = await draw();
    try {
      await press(findAll(page.body, 'Stop Using…')[0]);
      const box = question();
      assert.ok(box, 'the question is a group');
      const cancel = findAll(box, 'Cancel')[0];
      assert.equal(cancel?.tagName, 'BUTTON');
      for (const one of [box, cancel]) {
        const words = described(one);
        assert.ok(words.includes(STOP_WORDS));
        assert.ok(words.includes('Results keep saving to ~/Pictures/results.'));
        // The question alone, never its buttons' names.
        assert.doesNotMatch(words, /Cancel/);
      }
      // The button that does it is named by its own words alone.
      const go = findAll(box, 'Stop Using')[0];
      assert.equal(go?.tagName, 'BUTTON');
      assert.equal(go?.hasAttribute('aria-describedby'), false);
    } finally {
      await close();
    }
  });
});

describe('what comes of the Results row’s button', () => {
  const KEEP = 'Keep Results Somewhere Else…';

  test('a folder refused is said in the Results row, not under the folder', async () => {
    chooses = new Error(REFUSED);
    const close = await draw();
    try {
      const top = sectionOf(findAll(page.body, 'Show in Finder')[0]);
      const results = sectionOf(findAll(page.body, KEEP)[0]);
      assert.ok(top !== results);
      await press(findAll(page.body, KEEP)[0]);
      const said = saidWith(REFUSED);
      assert.equal(said.length, 1, 'said once');
      assert.equal(said[0].getAttribute('role'), 'alert');
      assert.ok(sectionOf(said[0]) === results, 'in the Results section');
      assert.doesNotMatch(top.textContent, /Choose a folder of your own/);
    } finally {
      await close();
    }
  });

  test('it goes at the next choice', async () => {
    chooses = new Error(REFUSED);
    const close = await draw();
    try {
      await press(findAll(page.body, KEEP)[0]);
      assert.equal(saidWith(REFUSED).length, 1);
      // The dialog closed this time: nothing chosen, nothing to say.
      chooses = null;
      await press(findAll(page.body, KEEP)[0]);
      assert.equal(saidWith(REFUSED).length, 0);
      assert.doesNotMatch(page.body.textContent, /Choose a folder of your own/);
      assert.equal(saidWith(RESULTS_STILL_INSIDE).length, 0);
    } finally {
      await close();
    }
  });

  test('so is a failure to save in the Offlane folder', async () => {
    saveFolder = OUTSIDE;
    const close = await draw();
    try {
      const button = findAll(page.body, 'Save in Offlane Folder')[0];
      const results = sectionOf(button);
      await press(button);
      const said = saidWith('The folder couldn’t be written to.');
      assert.equal(said.length, 1);
      assert.equal(said[0].getAttribute('role'), 'alert');
      assert.ok(sectionOf(said[0]) === results);
    } finally {
      await close();
    }
  });

  test('the folder in use chosen again: the row says nothing changed', async () => {
    chooses = INSIDE;
    const close = await draw();
    try {
      const results = sectionOf(findAll(page.body, KEEP)[0]);
      await press(findAll(page.body, KEEP)[0]);
      const said = saidWith(RESULTS_STILL_INSIDE);
      assert.equal(said.length, 1, 'said once');
      assert.equal(said[0].getAttribute('role'), 'status');
      assert.ok(sectionOf(said[0]) === results, 'in the Results section');
      // The row is as it was.
      assert.equal(findAll(page.body, KEEP).length > 0, true);
    } finally {
      await close();
    }
  });

  test('a folder taken never reads as refused, though the page can’t be read again', async () => {
    chooses = OUTSIDE;
    const close = await draw();
    try {
      detailsFail = true;
      await press(findAll(page.body, KEEP)[0]);
      assert.equal(
        all(page.body).filter((one) => one.getAttribute('role') === 'alert')
          .length,
        0,
      );
    } finally {
      await close();
    }
  });

  test('so does another folder still inside the Offlane folder', async () => {
    chooses = `${FOLDER}/data/more`;
    const close = await draw();
    try {
      await press(findAll(page.body, KEEP)[0]);
      assert.equal(saidWith(RESULTS_STILL_INSIDE).length, 1);
    } finally {
      await close();
    }
  });

  test('a folder outside it: the row shows the new place, and says no more', async () => {
    chooses = OUTSIDE;
    const close = await draw();
    try {
      await press(findAll(page.body, KEEP)[0]);
      assert.equal(saidWith(RESULTS_STILL_INSIDE).length, 0);
      assert.ok(page.body.textContent.includes('~/Pictures/results'));
      assert.equal(
        findAll(page.body, 'Save in Offlane Folder').length > 0,
        true,
      );
    } finally {
      await close();
    }
  });
});
