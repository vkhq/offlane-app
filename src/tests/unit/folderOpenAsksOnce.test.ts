// SPDX-License-Identifier: GPL-3.0-or-later
// An Offlane folder with a password, copied from another Mac and opened
// with its Password field left empty. The screen that opens it has that
// field already, so the password is asked for there, once: Open Folder
// keeps the screen and says the password is needed, rather than opening
// the folder and asking again at once on a screen of its own. Pressed a
// second time, it opens the folder without, and asks nothing more.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import { insideView } from '../../shared/folderOpening';
import {
  folderDetailsView,
  type FolderPageView,
  type FolderPickView,
  type OfflaneFolderApi,
} from '../../shared/offlaneFolder';
import {
  openedLock,
  opensAskingPassword,
  PASSWORD_NEEDED,
  passwordStep,
} from '../../renderer/settings/folder/steps';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';

/** A folder copied from another Mac, with a password. */
const pickOf = (usedBy: 'other' | 'this'): FolderPickView => ({
  use: 'open',
  where: '~/Copied/Offlane',
  found: null,
  notes: [],
  inside: insideView({
    usedBy,
    macName: 'Studio Mac',
    locked: true,
    holds: [{ name: 'snippets', count: 3 }],
    short: [],
    setUpLike: false,
  }),
});

/** The folder in use, as the core answers one it was only just given:
 *  what is private in it not read yet. */
const IN_USE: FolderPageView = folderDetailsView(
  {
    path: `${HOME}/Copied/Offlane`,
    state: 'ready',
    words: 'Saving to this folder.',
    private: 'unknown',
    privateWords: '',
    savedAt: null,
    waiting: 0,
    newer: 0,
    damaged: 0,
    newerIn: [],
    damagedIn: [],
    missingIn: [],
    notes: [],
    moving: null,
  },
  { home: HOME, suggested: `${HOME}/Offlane`, saveFolder: `${HOME}/Downloads` },
);

describe('whether Open Folder asks for the password on its own screen', () => {
  const other = pickOf('other').inside ?? null;
  const mine = pickOf('this').inside ?? null;

  test('for a folder with one from another Mac, its field empty: once', () => {
    assert.equal(opensAskingPassword(other, '', false), true);
    assert.equal(opensAskingPassword(other, '', true), false);
    assert.equal(opensAskingPassword(other, 'typed', false), false);
  });

  test('never for one this Mac used, which may keep its key, nor one without', () => {
    assert.equal(opensAskingPassword(mine, '', false), false);
    assert.equal(opensAskingPassword(null, '', false), false);
    const open = insideView({ usedBy: 'other', locked: false, holds: [] });
    assert.equal(opensAskingPassword(open, '', false), false);
  });

  test('a folder opened with its field left empty asks nothing more at once', () => {
    const later = openedLock(true, false);
    assert.deepEqual(later, { hasPassword: true, typed: false });
    assert.equal(passwordStep({ private: 'unknown' }, later), null);
    assert.equal(passwordStep({ private: 'locked' }, later), null);
    assert.equal(passwordStep({ private: 'no-password' }, later), null);
    // Typed, and the folder still locked: asked again, as before.
    assert.equal(
      passwordStep({ private: 'locked' }, openedLock(true, true)),
      'unlock',
    );
  });

  test('a locked folder this Mac used, its key not kept here, is asked for once', () => {
    // Not asked in the dialog, as this Mac may keep its key...
    const kept = opensAskingPassword(
      { locked: true, usedBy: 'this' },
      '',
      false,
    );
    // ...and, opened locked all the same, not on a screen of its own.
    const next = passwordStep({ private: 'locked' }, openedLock(true, false));
    assert.ok(kept || next === null);
    assert.equal(next, null);
  });
});

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** The first element under `node` named `tag`, of `type` if given. */
function first(
  node: FakeNode,
  tag: string,
  type?: string,
): FakeElement | undefined {
  for (const child of node.childNodes) {
    if (
      child instanceof FakeElement &&
      child.tagName === tag.toUpperCase() &&
      (type === undefined ||
        child.getAttribute('type') === type ||
        (child as unknown as { type?: unknown }).type === type)
    ) {
      return child;
    }
    const inner = first(child, tag, type);
    if (inner) return inner;
  }
  return undefined;
}

type Props = {
  onChange?: (event: unknown) => void;
  onClick?: (event: unknown) => void;
  onSubmit?: (event: unknown) => void;
};
const propsOf = (element: FakeElement | undefined): Props => {
  assert.ok(element, 'it is there');
  return (Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] ?? {}) as Props;
};

const settle = async () => {
  for (let at = 0; at < 3; at += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
};

describe('a folder with a password opened with its field empty', () => {
  let page: FakeDocument;
  /** What Open Folder sent main, each time it was pressed through. */
  const used: unknown[] = [];
  let ended: unknown[] = [];
  let pick: FolderPickView = pickOf('other');
  /** How the folder stands once Open Folder has opened it. */
  let answer: FolderPageView = IN_USE;
  let draw: () => Promise<() => Promise<void>>;

  before(async () => {
    page = new FakeDocument();
    const offlaneFolder = {
      state: async () => IN_USE,
      suggest: async () => ({
        use: 'make',
        where: '~/Offlane',
        found: null,
        notes: [],
      }),
      open: async () => pick,
      use: async (request: unknown) => {
        used.push(request);
        return answer;
      },
      unlock: async () => IN_USE,
      trace: () => {},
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
    const { FolderSteps } =
      await import('../../renderer/settings/folder/FolderSteps');
    draw = async () => {
      const box = page.createElement('div');
      page.body.appendChild(box);
      const root = createRoot(box as never);
      await act(async () => {
        root.render(
          createElement(FolderSteps, {
            keepsResults: true,
            onDone: (state) => void ended.push(state),
          }),
        );
      });
      await settle();
      const [have] = findAll(page.body, 'I Already Have an Offlane Folder…');
      await act(async () =>
        propsOf(have).onClick?.({
          currentTarget: have,
          detail: 0,
          nativeEvent: { pointerType: '' },
          preventDefault() {},
        }),
      );
      await settle();
      return async () => {
        await act(async () => root.unmount());
        box.parentNode?.removeChild(box);
      };
    };
  });

  const submit = async () => {
    await act(async () =>
      propsOf(first(page.body, 'form')).onSubmit?.({ preventDefault() {} }),
    );
    await settle();
  };
  const text = () => page.body.textContent ?? '';

  test('Open Folder keeps the screen, says the password is needed, and goes to its field', async () => {
    used.length = 0;
    ended = [];
    pick = pickOf('other');
    const close = await draw();
    try {
      assert.match(text(), /Open Your Offlane Folder/);
      await submit();
      assert.deepEqual(used, [], 'the folder is not opened');
      assert.match(text(), /Open Your Offlane Folder/);
      assert.ok(text().includes(PASSWORD_NEEDED));
      const field = first(page.body, 'input', 'password');
      assert.ok(field, 'the Password field is there');
      // Compared as is: a diff of two elements would draw the whole page.
      assert.ok(page.activeElement === field, 'the keys are in the field');
      const alert = findAll(page.body, PASSWORD_NEEDED).find(
        (one) => one.getAttribute('role') === 'alert',
      );
      assert.ok(alert, 'said as an alert, so VoiceOver reads it');

      // Typed now: opened with it, and nothing more is asked.
      await act(async () =>
        propsOf(field).onChange?.({ target: { value: 'the password' } }),
      );
      await submit();
      assert.equal(used.length, 1);
      assert.equal((used[0] as { password?: string }).password, 'the password');
      assert.doesNotMatch(text(), /Type the Folder’s Password/);
      assert.equal(ended.length, 1);
    } finally {
      await close();
    }
  });

  test('pressed again with it still empty: opened without, and not asked twice', async () => {
    used.length = 0;
    ended = [];
    pick = pickOf('other');
    const close = await draw();
    try {
      await submit();
      assert.deepEqual(used, []);
      await submit();
      assert.equal(used.length, 1);
      assert.equal('password' in (used[0] as object), false);
      assert.doesNotMatch(text(), /Type the Folder’s Password/);
      assert.equal(ended.length, 1, 'the screens end');
    } finally {
      await close();
    }
  });

  test('a folder this Mac used opens at the first press, as before', async () => {
    used.length = 0;
    ended = [];
    pick = pickOf('this');
    const close = await draw();
    try {
      await submit();
      assert.equal(used.length, 1);
      assert.equal(text().includes(PASSWORD_NEEDED), false);
    } finally {
      await close();
    }
  });

  test('a folder this Mac used that opens locked, its key not kept here, is asked for once', async () => {
    used.length = 0;
    ended = [];
    pick = pickOf('this');
    answer = { ...IN_USE, private: 'locked' };
    const close = await draw();
    try {
      await submit();
      assert.equal(used.length, 1);
      // No screen of its own asks for it again: Settings shows it locked.
      assert.doesNotMatch(text(), /Type the Folder’s Password/);
      assert.equal(ended.length, 1, 'the screens end');
    } finally {
      answer = IN_USE;
      await close();
    }
  });
});
