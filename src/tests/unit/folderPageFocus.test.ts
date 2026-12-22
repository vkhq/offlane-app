// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder keeps the focus where the person is, as its
// buttons are turned off while they work, or go: Check Folder has it back
// once it is on again, Keep It gives it to the folder's first button as the
// old copy's row goes, the Stop Using question's Cancel gives it back to
// Stop Using…, and a folder opened on the screens for choosing one gives it
// to the folder's first button. Move Here gives it to Keep It, or to Move…
// where the move failed, and Done on what this Mac still needs gives it
// back to Show List…. A button whose action takes a while shows it is the
// one at work. Check Folder's answer is said right under its own row. With
// no folder in use, where results go is said once. What this Mac still
// needs is asked again as how the folder stands changes.
import assert from 'node:assert/strict';
import { before, beforeEach, describe, mock, test } from 'node:test';

import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { DEFAULT_CLASH } from 'offlane-core/shared/folder/opening';
import {
  folderDetailsView,
  type FolderDone,
  type FolderPickView,
  folderStandsKey,
  NO_FOLDER_RESULTS,
  NO_FOLDER_WORDS,
  noFolderIntro,
  type OfflaneFolderApi,
  resultsBackWords,
  resultsNotBackWords,
  resultsPlaceWords,
  type SaveResults,
  stopResultsWords,
} from '../../shared/offlaneFolder';
import type { StillNeededApi } from '../../shared/stillNeeded';
import { STILL_NEEDED_LOOK_MS } from '../../renderer/settings/folder/stillNeededTurns';
import {
  PASSWORD_CHANGED_WORDS,
  PASSWORD_NEWS_MS,
  PASSWORD_SET_WORDS,
} from '../../renderer/settings/folder/steps';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';
const FOLDER = `${HOME}/Offlane`;
const MATCHED = 'Everything matched. Nothing needed putting right.';
/** What the core notes as a password is set or changed: the form says it
 *  already, so the page says only that it was done. */
const CORE_NOTE =
  'If you forget it, nobody can open what’s locked in this folder, us included.';

/** How the core answers, as the test sets it. */
const core = {
  inUse: true,
  /** Where the folder was before it moved, while it is offered. */
  old: null as string | null,
  /** The parts still to be taken in, while a folder is. */
  left: null as string[] | null,
  /** Whether this Mac still needs anything. */
  needs: false,
  /** Whether a move to the place chosen fails. */
  moveFails: false,
  /** Whether Move Here's answer is held until the test lets it go. */
  moveHeld: false,
  /** Whether the folder has a password yet. */
  password: true,
};

/** Where the folder dialog behind Move… says to move to. */
const PICK: FolderPickView = {
  use: 'make',
  where: '~/Elsewhere/Offlane',
  found: null,
  notes: [],
};

const details = () =>
  folderDetailsView(
    {
      path: core.inUse ? FOLDER : null,
      state: core.inUse ? 'ready' : 'none',
      words: 'Saved to your Offlane folder.',
      private: core.password ? 'saved' : 'no-password',
      privateWords: core.password
        ? 'What’s private is locked with your password.'
        : 'Not saved to the folder until you set a password.',
      savedAt: 1_700_000_000_000,
      waiting: 0,
      newer: 0,
      damaged: 0,
      newerIn: [],
      damagedIn: [],
      missingIn: [],
      notes: [],
      moving: null,
      old: core.old,
      ...(core.left && { opening: { clash: DEFAULT_CLASH, left: core.left } }),
    },
    {
      home: HOME,
      suggested: FOLDER,
      saveFolder: core.inUse ? `${FOLDER}/data` : null,
      saveResults,
    },
  );

let page: FakeDocument;
/** Check Folder's answer, held until the test lets it go. */
let checking: { answer: () => void } | null = null;
/** Move…'s answer, held until the test lets it go: the place chosen, or
 *  null for a dialog closed with none. */
let choosingPlace: { answer: (pick: FolderPickView | null) => void } | null =
  null;
/** Move Here's answer, held while `core.moveHeld`. */
let movingNow: { answer: () => void } | null = null;
/** What Stop Using says once done. */
let stopSaid: string | null = null;
/** Where Settings › Launcher › Save Results puts results, as main reads
 *  it. */
let saveResults: SaveResults = 'folder';
/** How many times what this Mac still needs was asked for. */
let needsAsked = 0;

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** The button whose words are `text`. */
const button = (text: string) =>
  findAll(page.body, text).find((element) => element.tagName === 'BUTTON');

/** Every element under `node`. */
const all = (node: FakeNode): FakeElement[] => [
  ...(node instanceof FakeElement ? [node] : []),
  ...node.childNodes.flatMap(all),
];

/** What React gave an element. */
function propsOf<T>(element: FakeElement | undefined): T {
  assert.ok(element, 'the element is there');
  return Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as T;
}

/** Waits for what the page asked main, and what it then drew. */
const settle = async () => {
  for (let at = 0; at < 3; at += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
};

/** Presses a button as a click from the keys would: it has the focus, and
 *  is pressed through what React gave it. */
async function press(target: FakeElement | undefined) {
  assert.ok(target, 'the button is there');
  target.focus();
  const props = Object.entries(target).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as { onClick?: () => void } | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  await act(async () => props.onClick?.());
  await settle();
}

/** Whether `element` has the focus, compared by identity: a failing deep
 *  comparison of two elements would print the whole page. */
const focused = (element: FakeElement | undefined) =>
  element !== undefined && page.activeElement === element;

let draw: () => Promise<() => Promise<void>>;
let choosing: typeof import('../../renderer/settings/folder/choosing');

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const offlaneFolder: OfflaneFolderApi = {
    state: async () => details(),
    suggest: never,
    change: never,
    open: never,
    use: never,
    setPassword: async () => {
      core.password = true;
      return { view: details(), note: CORE_NOTE };
    },
    unlock: never,
    details: async () => details(),
    size: async () => null,
    move: () =>
      new Promise<FolderPickView | null>((resolve) => {
        choosingPlace = { answer: resolve };
      }),
    confirmMove: async (): Promise<FolderDone> => {
      if (core.moveHeld) {
        await new Promise<void>((resolve) => {
          movingNow = { answer: resolve };
        });
      }
      if (core.moveFails) throw new Error('The folder couldn’t be moved.');
      core.old = `${HOME}/Documents/Offlane`;
      return { view: details(), said: 'Moved.' };
    },
    useHere: never,
    check: () =>
      new Promise<FolderDone>((resolve) => {
        checking = {
          answer: () => resolve({ view: details(), said: MATCHED }),
        };
      }),
    stop: async (): Promise<FolderDone> => {
      core.inUse = false;
      return { view: details(), said: stopSaid };
    },
    reveal: never,
    resultsHere: never,
    changePassword: async () => ({ view: details(), note: CORE_NOTE }),
    trashOld: never,
    keepOld: async (): Promise<FolderDone> => {
      core.old = null;
      return { view: details(), said: null };
    },
  };
  const stillNeeded: StillNeededApi = {
    list: async () => {
      needsAsked += 1;
      return core.needs
        ? {
            items: [
              {
                key: 'toolkit:media',
                kind: 'toolkit',
                title: 'Media Toolkit',
                detail: 'Tools your recipes use need it on this Mac.',
                label: 'Download',
                size: null,
                busy: false,
              },
            ],
            total: 1,
            next: null,
          }
        : { items: [], total: 0, next: null };
    },
    press: never,
  };
  const view = {
    document: page,
    offlaneFolder,
    stillNeeded,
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
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
  });
  Object.assign(FakeElement.prototype, { scrollIntoView() {} });
  const { createRoot } = await import('react-dom/client');
  const { OfflaneFolder } =
    await import('../../renderer/settings/folder/OfflaneFolder');
  choosing = await import('../../renderer/settings/folder/choosing');
  draw = async () => {
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    // Inside a router, as Settings is, for the screen Show List… opens.
    await act(async () =>
      root.render(
        createElement(MemoryRouter, null, createElement(OfflaneFolder)),
      ),
    );
    await settle();
    return async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
      page.activeElement = page.body;
    };
  };
});

beforeEach(() => {
  core.inUse = true;
  core.old = null;
  core.left = null;
  core.needs = false;
  core.moveFails = false;
  core.moveHeld = false;
  core.password = true;
  movingNow = null;
  checking = null;
  choosingPlace = null;
  stopSaid = null;
  saveResults = 'folder';
  needsAsked = 0;
});

describe('the focus, as buttons are turned off or go', () => {
  test('goes back to Check Folder once it is on again', async () => {
    const close = await draw();
    try {
      const check = button('Check Folder');
      await press(check);
      const busy = button('Checking…');
      assert.ok(busy?.disabled, 'it is off while it checks');
      // A browser takes the focus from a control turned off, to the page.
      page.activeElement = page.body;
      await act(async () => checking?.answer());
      await settle();
      assert.ok(focused(button('Check Folder')), 'not left on the page');
    } finally {
      await close();
    }
  });

  test('is left where the person took it meanwhile', async () => {
    const close = await draw();
    try {
      await press(button('Check Folder'));
      // Moved on by the person while it checks, here to the Password's
      // Change Password…, which stays on.
      const elsewhere = button('Change Password…');
      assert.ok(elsewhere);
      page.activeElement = elsewhere;
      await act(async () => checking?.answer());
      await settle();
      assert.ok(focused(elsewhere));
    } finally {
      await close();
    }
  });

  test('goes to Show in Finder as Keep It goes with the old copy', async () => {
    core.old = `${HOME}/Documents/Offlane`;
    const close = await draw();
    try {
      await press(button('Keep It'));
      assert.equal(
        button('Keep It'),
        undefined,
        'the old copy is no longer offered',
      );
      assert.ok(focused(button('Show in Finder')), 'not left on the page');
    } finally {
      await close();
    }
  });

  test('goes back to Stop Using… as its question is cancelled', async () => {
    const close = await draw();
    try {
      await press(button('Stop Using…'));
      const cancel = button('Cancel');
      assert.ok(cancel, 'the question is asked');
      await press(cancel);
      assert.equal(button('Cancel'), undefined, 'the question is gone');
      assert.ok(focused(button('Stop Using…')));
    } finally {
      await close();
    }
  });

  test('goes to Show in Finder once a folder is opened on the screens', async () => {
    core.inUse = false;
    const close = await draw();
    try {
      const choose = button('Choose Offlane Folder…');
      await press(choose);
      // The screens give the focus back to Choose Offlane Folder… as they close,
      // and the folder is in use by then.
      core.inUse = true;
      choose?.focus();
      await act(async () => choosing.endFolderChoosing());
      await settle();
      assert.equal(button('Choose Offlane Folder…'), undefined);
      assert.ok(focused(button('Show in Finder')), 'not left on the page');
    } finally {
      await close();
    }
  });

  test('says a password the screens set, once, with the focus on Show in Finder', async () => {
    core.inUse = false;
    const close = await draw();
    try {
      await press(button('Choose Offlane Folder…'));
      // Set Password's screen goes with its button, and the focus with it.
      core.inUse = true;
      page.activeElement = page.body;
      await act(async () => choosing.endFolderChoosing(PASSWORD_SET_WORDS));
      await settle();
      assert.ok(focused(button('Show in Finder')), 'not left on the page');
      const said = findAll(page.body, PASSWORD_SET_WORDS).filter(
        (element) => element.getAttribute('role') === 'status',
      );
      assert.equal(said.length, 1, 'said once, as news');
    } finally {
      await close();
    }
    // A page drawn afterwards doesn't say it again.
    const again = await draw();
    try {
      assert.equal(findAll(page.body, PASSWORD_SET_WORDS).length, 0);
    } finally {
      await again();
    }
  });

  test('stays on Choose Offlane Folder… where the screens were closed with none chosen', async () => {
    core.inUse = false;
    const close = await draw();
    try {
      const choose = button('Choose Offlane Folder…');
      await press(choose);
      choose?.focus();
      await act(async () => choosing.endFolderChoosing());
      await settle();
      assert.ok(focused(button('Choose Offlane Folder…')));
    } finally {
      await close();
    }
  });
});

/** The page's own status, which says a password's news to VoiceOver. */
const newsStatus = () =>
  all(page.body).filter(
    (element) =>
      element.tagName === 'P' &&
      element.getAttribute('role') === 'status' &&
      element.getAttribute('class') === 'sr-only',
  );

/** The lines that draw a password's news for the eye. */
const newsDrawn = () =>
  all(page.body).filter((element) => element.hasAttribute('data-news'));

/** Whether a line is drawn in a section's heading line, whose height is
 *  fixed, so that it adds none as it comes and takes none as it goes. */
const inHeadingLine = (line: FakeElement) => {
  for (let at: FakeNode | null = line; at; at = at.parentNode) {
    if (at instanceof FakeElement && at.tagName === 'HEADER') {
      return /(^| )h-7( |$)/.test(at.getAttribute('class') ?? '');
    }
  }
  return false;
};

/** Types `text` into the field VoiceOver calls `name`. */
async function type(name: string, text: string) {
  const field = all(page.body).find(
    (element) => element.getAttribute('aria-label') === name,
  );
  await act(async () =>
    propsOf<{ onChange: (event: unknown) => void }>(field).onChange({
      target: { value: text },
    }),
  );
}

/** Sends the password's form, as its button does. */
async function send() {
  const form = all(page.body).find((element) => element.tagName === 'FORM');
  await act(async () =>
    propsOf<{ onSubmit: (event: unknown) => void }>(form).onSubmit({
      preventDefault() {},
    }),
  );
}

/** Waits as `settle` does, while the test holds the clock. */
const settleHeld = async () => {
  for (let at = 0; at < 3; at += 1) {
    await act(async () => {
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    });
  }
};

describe('a password’s news at the top of the page', () => {
  test('is put in a status drawn before it, and goes after a while', async () => {
    core.inUse = false;
    const close = await draw();
    try {
      await press(button('Choose Offlane Folder…'));
      const [status] = newsStatus();
      assert.ok(status, 'the status is drawn before anything is said');
      assert.equal(status.textContent, '');
      assert.equal(newsDrawn().length, 0);
      core.inUse = true;
      mock.timers.enable({ apis: ['setTimeout'] });
      try {
        await act(async () => choosing.endFolderChoosing(PASSWORD_SET_WORDS));
        await settleHeld();
        // The same status, though the page behind it has changed: only
        // words put in a status already there are announced.
        assert.equal(newsStatus().length, 1);
        assert.ok(newsStatus()[0] === status, 'the status was not redrawn');
        assert.equal(status.textContent, PASSWORD_SET_WORDS);
        // Drawn for the eye, and not read a second time.
        const [line] = newsDrawn();
        assert.ok(line);
        assert.equal(line.textContent, PASSWORD_SET_WORDS);
        assert.equal(line.getAttribute('aria-hidden'), 'true');
        assert.equal(line.getAttribute('role'), null);
        // Beside the Password section's heading, where it adds no height:
        // nothing under it moves as it goes.
        assert.ok(inHeadingLine(line), 'in a line of fixed height');
        // News to be read, not a heading's aside: in the ink that reads
        // at 4.5:1 on the page, never the fainter one beside it.
        assert.match(line.getAttribute('class') ?? '', /\btext-ink-soft\b/);
        assert.match(
          line.parentNode?.parentNode?.textContent ?? '',
          /^Password/,
        );
        // It stays for its time, then goes; the Password section's
        // heading says a password is set from then on.
        await act(async () => mock.timers.tick(PASSWORD_NEWS_MS - 1));
        assert.equal(newsDrawn().length, 1, 'not before its time');
        await act(async () => mock.timers.tick(1));
        assert.equal(newsDrawn().length, 0);
        assert.equal(status.textContent, '');
        assert.equal(findAll(page.body, PASSWORD_SET_WORDS).length, 0);
        assert.equal(findAll(page.body, 'Password Set').length > 0, true);
      } finally {
        mock.timers.reset();
      }
    } finally {
      await close();
    }
  });

  test('is said the same way by Set Password on the page itself', async () => {
    core.password = false;
    const close = await draw();
    try {
      const [status] = newsStatus();
      assert.ok(status);
      await type('New password', 'a long enough secret');
      await type('New password again', 'a long enough secret');
      mock.timers.enable({ apis: ['setTimeout'] });
      try {
        await send();
        await settleHeld();
        assert.ok(newsStatus()[0] === status, 'the status was not redrawn');
        assert.equal(status.textContent, PASSWORD_SET_WORDS);
        assert.equal(newsDrawn().length, 1);
        assert.equal(newsDrawn()[0].textContent, PASSWORD_SET_WORDS);
        assert.ok(inHeadingLine(newsDrawn()[0]));
        // The core's note of it, which the form said already, isn't said.
        assert.doesNotMatch(page.body.textContent, /If you forget it, nobody/);
        // Said once to VoiceOver: no other status has the words.
        const statuses = findAll(page.body, PASSWORD_SET_WORDS).filter(
          (element) => element.getAttribute('role') === 'status',
        );
        assert.equal(statuses.length, 1);
        await act(async () => mock.timers.tick(PASSWORD_NEWS_MS));
        assert.equal(newsDrawn().length, 0);
        assert.equal(status.textContent, '');
      } finally {
        mock.timers.reset();
      }
    } finally {
      await close();
    }
  });

  test('says a password was changed, after Change Password…', async () => {
    const close = await draw();
    try {
      const [status] = newsStatus();
      await press(button('Change Password…'));
      await type('Current password', 'the old secret, long');
      await type('New password', 'a long enough secret');
      await type('New password again', 'a long enough secret');
      await send();
      await settle();
      assert.equal(status?.textContent, PASSWORD_CHANGED_WORDS);
      assert.equal(PASSWORD_CHANGED_WORDS, 'Password changed');
      assert.equal(newsDrawn()[0]?.textContent, PASSWORD_CHANGED_WORDS);
      assert.doesNotMatch(page.body.textContent, /If you forget it, nobody/);
    } finally {
      await close();
    }
  });

  test('goes at once as something else on the page is asked for', async () => {
    core.password = false;
    const close = await draw();
    try {
      await act(async () => choosing.endFolderChoosing(PASSWORD_SET_WORDS));
      await settle();
      assert.equal(newsDrawn().length, 1);
      await press(button('Check Folder'));
      assert.equal(newsDrawn().length, 0);
      assert.equal(newsStatus()[0]?.textContent, '');
      await act(async () => checking?.answer());
      await settle();
    } finally {
      await close();
    }
  });
});

describe('the focus, after a move and the list of what this Mac needs', () => {
  /** Chooses a place with Move…, then presses Move Here. */
  async function moveHere() {
    await press(button('Move…'));
    await act(async () => choosingPlace?.answer(PICK));
    await settle();
    const confirm = button('Move Here');
    assert.ok(confirm, 'the question is asked');
    await press(confirm);
    assert.equal(button('Move Here'), undefined, 'the question is gone');
  }

  test('goes to Keep It once Move Here has moved the folder', async () => {
    const close = await draw();
    try {
      await moveHere();
      assert.ok(button('Keep It'), 'the old copy is offered');
      assert.ok(focused(button('Keep It')), 'not left on the page');
    } finally {
      await close();
    }
  });

  test('waits on Moving… while the folder moves, then goes to Keep It', async () => {
    core.moveHeld = true;
    const close = await draw();
    try {
      await moveHere();
      const moving = button('Moving…');
      assert.ok(moving, 'Move… says the folder moves');
      assert.equal(moving.getAttribute('aria-busy'), 'true');
      // Said to be off, and does nothing, but keeps the focus rather than
      // dropping it to the page.
      assert.equal(moving.disabled, false);
      assert.equal(moving.getAttribute('aria-disabled'), 'true');
      assert.ok(focused(moving), 'not left on the page while it moves');
      await act(async () => movingNow?.answer());
      await settle();
      assert.ok(focused(button('Keep It')), 'on to the old copy’s Keep It');
    } finally {
      await close();
    }
  });

  test('goes to Move… where Move Here failed', async () => {
    core.moveFails = true;
    const close = await draw();
    try {
      await moveHere();
      assert.equal(button('Keep It'), undefined);
      assert.match(page.body.textContent, /couldn’t be moved/);
      assert.ok(focused(button('Move…')), 'not left on the page');
    } finally {
      await close();
    }
  });

  test('goes to Move… where Move Here failed, though an old copy is offered', async () => {
    core.moveFails = true;
    // An earlier move's old copy, still offered.
    core.old = `${HOME}/Documents/Offlane`;
    const close = await draw();
    try {
      await moveHere();
      assert.ok(button('Keep It'), 'the earlier old copy is still offered');
      assert.match(page.body.textContent, /couldn’t be moved/);
      assert.ok(focused(button('Move…')), 'not on the earlier copy’s Keep It');
    } finally {
      await close();
    }
  });

  test('goes back to Show List… as Done closes its screen', async () => {
    core.needs = true;
    const close = await draw();
    try {
      await press(button('Show List…'));
      const done = button('Done');
      assert.ok(done, 'the screen is open');
      await press(done);
      assert.equal(button('Done'), undefined, 'the screen is gone');
      assert.ok(focused(button('Show List…')), 'not left on the page');
    } finally {
      await close();
    }
  });

  test('goes to the row’s line where nothing is left to show after Done', async () => {
    core.needs = true;
    const close = await draw();
    try {
      await press(button('Show List…'));
      // Everything was done on the screen, so the list is read as empty
      // as it closes, and Show List… turns off.
      core.needs = false;
      await press(button('Done'));
      assert.ok(button('Show List…')?.disabled, 'nothing is left to show');
      const line = findAll(page.body, 'This Mac has everything it needs.').find(
        (element) => element.tagName === 'SPAN',
      );
      assert.ok(focused(line), 'not on a button that is off, nor the page');
    } finally {
      await close();
    }
  });
});

describe('a button whose action takes a while', () => {
  /** Whether `element` is drawn as busy: said so to VoiceOver, with its
   *  turning sign, and not greyed out as a button that is only off. */
  const looksBusy = (element: FakeElement | undefined) =>
    element !== undefined &&
    element.getAttribute('aria-busy') === 'true' &&
    element.children.some((child) => child.tagName === 'SVG') &&
    !(element.getAttribute('class') ?? '').includes('disabled:text-ink-faint');

  test('shows Move… as busy while it runs, and only it', async () => {
    const close = await draw();
    try {
      await press(button('Move…'));
      // While macOS's dialog is open, it says a place is being chosen:
      // nothing moves yet.
      assert.equal(button('Moving…'), undefined);
      const moving = button('Choosing…');
      assert.ok(moving, 'it says a place is being chosen');
      assert.equal(moving.getAttribute('aria-disabled'), 'true');
      assert.ok(looksBusy(moving), 'and shows it is at work');
      assert.ok(focused(moving), 'and keeps the focus');
      // The others are only off meanwhile.
      const check = button('Check Folder');
      assert.ok(check?.disabled);
      assert.equal(looksBusy(check), false);
      assert.equal(check?.getAttribute('aria-busy'), null);
      // Closed with no place chosen, it is itself again.
      await act(async () => choosingPlace?.answer(null));
      await settle();
      const move = button('Move…');
      assert.ok(move && !move.disabled);
      assert.equal(move.getAttribute('aria-busy'), null);
      assert.equal(move.getAttribute('aria-disabled'), null);
      assert.equal(looksBusy(move), false);
    } finally {
      await close();
    }
  });

  test('shows Check Folder as busy while it checks', async () => {
    const close = await draw();
    try {
      await press(button('Check Folder'));
      assert.ok(looksBusy(button('Checking…')));
      await act(async () => checking?.answer());
      await settle();
      assert.equal(button('Check Folder')?.getAttribute('aria-busy'), null);
    } finally {
      await close();
    }
  });
});

describe('Check Folder’s answer', () => {
  test('is said right under the Folder Health row, before Stop Using’s', async () => {
    const close = await draw();
    try {
      await press(button('Check Folder'));
      await act(async () => checking?.answer());
      await settle();
      const said = findAll(page.body, MATCHED).filter((element) =>
        element.hasAttribute('role'),
      );
      assert.equal(said.length, 1, 'said once');
      // The row that holds Folder Health holds the answer too, and not
      // Stop Using's row.
      let row: FakeNode | null = said[0];
      while (row && !findAll(row, 'Folder Health').length) row = row.parentNode;
      assert.ok(row instanceof FakeElement, 'within the Folder Health row');
      assert.equal(findAll(row, 'Stop Using…').length, 0);
      const text = page.body.textContent;
      assert.ok(text.indexOf('Folder Health') < text.indexOf(MATCHED));
      assert.ok(text.indexOf(MATCHED) < text.indexOf('Stop Using This Folder'));
    } finally {
      await close();
    }
  });
});

describe('where results go, with no folder in use', () => {
  test('is said once after Stop Using', async () => {
    stopSaid = resultsBackWords('~/Downloads');
    const close = await draw();
    try {
      await press(button('Stop Using…'));
      await press(findAll(page.body, 'Stop Using').at(-1));
      assert.match(page.body.textContent, /Not in use/);
      // By its place alone, once: the place may be any folder the person
      // picked, so nothing here calls it the Download Folder.
      const said = page.body.textContent.match(/~\/Downloads/g) ?? [];
      assert.equal(said.length, 1, page.body.textContent);
      assert.doesNotMatch(page.body.textContent, /Download Folder/);
      assert.ok(page.body.textContent.includes(stopSaid));
      assert.ok(!page.body.textContent.includes(NO_FOLDER_RESULTS.folder));
    } finally {
      await close();
    }
  });

  test('is said by the intro where nothing else says it', async () => {
    const close = await draw();
    try {
      await press(button('Stop Using…'));
      await press(findAll(page.body, 'Stop Using').at(-1));
      assert.equal(
        (page.body.textContent.match(/Download Folder/g) ?? []).length,
        1,
      );
      assert.ok(page.body.textContent.includes(NO_FOLDER_RESULTS.folder));
    } finally {
      await close();
    }
  });

  test('follows Save Results: beside the original, no Download Folder is named', async () => {
    saveResults = 'beside';
    const close = await draw();
    try {
      await press(button('Stop Using…'));
      await press(findAll(page.body, 'Stop Using').at(-1));
      assert.match(page.body.textContent, /Not in use/);
      assert.ok(page.body.textContent.includes(NO_FOLDER_RESULTS.beside));
      assert.doesNotMatch(page.body.textContent, /Download Folder/);
    } finally {
      await close();
    }
  });

  test('is said once after Stop Using, beside the original too', async () => {
    saveResults = 'beside';
    stopSaid = resultsBackWords('~/Downloads', 'beside');
    const close = await draw();
    try {
      await press(button('Stop Using…'));
      await press(findAll(page.body, 'Stop Using').at(-1));
      const text = page.body.textContent;
      assert.ok(text.includes(stopSaid));
      assert.equal((text.match(/beside the original/g) ?? []).length, 1, text);
      assert.equal((text.match(/~\/Downloads/g) ?? []).length, 1, text);
      assert.doesNotMatch(text, /Download Folder/);
    } finally {
      await close();
    }
  });

  test('nothing is said of it while Save Results isn’t known', async () => {
    saveResults = null;
    const close = await draw();
    try {
      await press(button('Stop Using…'));
      await press(findAll(page.body, 'Stop Using').at(-1));
      assert.match(page.body.textContent, /Not in use/);
      assert.doesNotMatch(page.body.textContent, /Results keep saving/);
    } finally {
      await close();
    }
  });

  test('with a folder in use, the Results section follows Save Results', async () => {
    // This page's results are saved inside the folder.
    for (const save of ['folder', 'beside', null] as const) {
      saveResults = save;
      const close = await draw();
      try {
        const words = resultsPlaceWords(true, save);
        assert.equal(findAll(page.body, words).length > 0, true, String(save));
        assert.equal(
          page.body.textContent.includes('beside the original'),
          save === 'beside',
          String(save),
        );
      } finally {
        await close();
      }
    }
  });

  test('the Results section’s words say beside the original only where set', () => {
    for (const inFolder of [true, false]) {
      const plain = resultsPlaceWords(inFolder, 'folder');
      // Left out, or not known, it speaks of the place alone, as before.
      assert.equal(resultsPlaceWords(inFolder), plain);
      assert.equal(resultsPlaceWords(inFolder, null), plain);
      assert.doesNotMatch(plain, /beside the original/);
      const beside = resultsPlaceWords(inFolder, 'beside');
      assert.match(beside, /^Results are saved beside the original\. /);
      // Only those with no original go to the save folder; whether that
      // comes along with the folder is said of them alone.
      assert.match(
        beside,
        /Those with no original, such as a download, are saved /,
      );
      assert.ok(beside.endsWith(plain.replace(/^Results /, '')));
    }
    assert.equal(
      resultsPlaceWords(true),
      'Results are saved in your Offlane folder, so they come along when you copy it.',
    );
    assert.equal(
      resultsPlaceWords(false),
      'Results are saved outside your Offlane folder, so they don’t come along when you copy it.',
    );
  });

  test('the intro leaves out its sentence of it only where asked', () => {
    for (const used of [false, true]) {
      const plain = used ? NO_FOLDER_WORDS.usedIntro : NO_FOLDER_WORDS.intro;
      assert.doesNotMatch(plain, /Results/);
      assert.match(plain, /another Mac\.$/);
      for (const save of ['folder', 'beside'] as const) {
        const whole = noFolderIntro(used, save);
        assert.equal(whole, `${plain} ${NO_FOLDER_RESULTS[save]}`);
        assert.equal(noFolderIntro(used, save, true), plain);
      }
      // Not known: no place is said, rather than one that may be wrong.
      assert.equal(noFolderIntro(used, null), plain);
    }
    assert.match(NO_FOLDER_RESULTS.folder, /Download Folder/);
    assert.doesNotMatch(NO_FOLDER_RESULTS.beside, /Download Folder/);
    assert.match(NO_FOLDER_RESULTS.beside, /beside the original/);
    // Nor does the intro say the opposite of results that couldn't be
    // put back.
    assert.match(resultsNotBackWords('~/Offlane/data'), /^Results still save/);
  });

  test('every sentence of it says beside the original where Save Results does', () => {
    const where = '~/Downloads';
    for (const words of [
      stopResultsWords,
      resultsBackWords,
      resultsNotBackWords,
    ]) {
      // Left out, or not known, it is the place the core named, as before.
      assert.equal(words(where), words(where, 'folder'));
      assert.equal(words(where, null), words(where, 'folder'));
      assert.doesNotMatch(words(where, 'folder'), /beside the original/);
      const beside = words(where, 'beside');
      assert.match(beside, /^Results keep saving beside the original\. /);
      // Only those with no original go to the place named.
      assert.match(beside, /Those with no original, such as a download, /);
      assert.ok(beside.includes(where));
    }
  });

  test('what Stop Using says once done names the place only', () => {
    // A folder the person picked was called "your Download Folder".
    const picked = '~/Pictures/results';
    assert.equal(
      resultsBackWords(picked),
      'Results save to ~/Pictures/results again.',
    );
    assert.equal(
      resultsBackWords(picked, 'beside'),
      'Results keep saving beside the original. Those with no original, such as a download, save to ~/Pictures/results again.',
    );
    for (const save of ['folder', 'beside', null] as const) {
      assert.doesNotMatch(resultsBackWords(picked, save), /Download Folder/);
    }
  });
});

describe('what this Mac still needs', () => {
  test('is asked again as how the folder stands changes, not on every poll', async () => {
    core.left = ['quicklink'];
    const close = await draw();
    try {
      const first = needsAsked;
      assert.ok(first >= 1, 'asked as the page shows');
      await settle();
      assert.equal(needsAsked, first, 'not again while nothing changes');
      // The folder's quicklinks are taken in, as Check Folder finds: asked
      // again once.
      core.left = null;
      await press(button('Check Folder'));
      await act(async () => checking?.answer());
      await settle();
      assert.equal(needsAsked, first + 1);
    } finally {
      await close();
    }
  });

  test('is asked again every little while as the page shows, as a script is added', async () => {
    mock.timers.enable({ apis: ['setInterval'] });
    try {
      const close = await draw();
      try {
        assert.match(
          page.body.textContent,
          /This Mac has everything it needs\./,
        );
        const first = needsAsked;
        // A script added to the folder while the page shows: nothing says
        // so, until the list is next looked at.
        core.needs = true;
        await act(async () => mock.timers.tick(STILL_NEEDED_LOOK_MS - 1));
        await settle();
        assert.equal(needsAsked, first, 'not before its time');
        await act(async () => mock.timers.tick(1));
        await settle();
        assert.equal(needsAsked, first + 1, 'once in one look');
        assert.match(page.body.textContent, /1 thing can’t come in a folder\./);
        assert.ok(button('Show List…') && !button('Show List…')?.disabled);
      } finally {
        await close();
      }
      // Gone with the page: no more looks.
      const after = needsAsked;
      await act(async () => mock.timers.tick(STILL_NEEDED_LOOK_MS * 3));
      await settle();
      assert.equal(needsAsked, after);
    } finally {
      mock.timers.reset();
    }
  });

  test('is asked again once Check Folder ends, which may have taken something back', async () => {
    core.needs = true;
    const close = await draw();
    try {
      assert.ok(button('Show List…') && !button('Show List…')?.disabled);
      // Check Folder takes back what this Mac needed: the row says so, and
      // Show List… turns off, without leaving the page.
      core.needs = false;
      const first = needsAsked;
      await press(button('Check Folder'));
      await act(async () => checking?.answer());
      await settle();
      assert.equal(needsAsked, first + 1);
      assert.match(page.body.textContent, /This Mac has everything it needs\./);
      assert.ok(button('Show List…')?.disabled);
    } finally {
      await close();
    }
  });

  test('the folder’s state in short changes only with what the list follows', () => {
    core.left = ['quicklink', 'settings'];
    const taking = details();
    core.left = ['quicklink'];
    const later = details();
    core.left = null;
    const done = details();
    const keys = new Set([taking, later, done].map(folderStandsKey));
    assert.equal(keys.size, 3);
    assert.equal(
      folderStandsKey({ ...done, words: 'Other words.', notes: ['A note.'] }),
      folderStandsKey(done),
    );
    assert.notEqual(
      folderStandsKey({ ...done, private: 'locked' }),
      folderStandsKey(done),
    );
    core.inUse = false;
    assert.notEqual(folderStandsKey(details()), folderStandsKey(done));
  });
});
