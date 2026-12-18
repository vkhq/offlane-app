// SPDX-License-Identifier: GPL-3.0-or-later
// What this Mac still needs, as the page shows three of its things: an app
// that nothing kept here names, by a name a person reads; a hotkey another
// app holds, whose Change Hotkey shows Settings › Keys and Names at that
// item's own row, its hotkey's button in focus; and the folder's scripts,
// while script commands are off, which the core lists none of.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { KeysPage, KeysRow } from 'offlane-core/shared/launcher/keysPage';
import {
  anythingNeeded,
  appNameOf,
  scriptsHeldOf,
  scriptsOffWords,
  stillNeededPageOf,
  stillNeededWords,
} from '../../shared/stillNeeded';
import { askKeysRow, takeKeysRow } from '../../renderer/settings/keys/askedRow';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

/** The core's answer for one app that nothing kept here names. */
const appAnswer = (bundleId: string, title: string) => ({
  items: [
    {
      key: `app:${bundleId}`,
      kind: 'app',
      title,
      detail: 'You pinned it or gave it a shortcut.',
      label: 'Find App',
      press: { do: 'find-app', bundleId },
    },
  ],
  total: 1,
});

describe('an app nothing kept here names', () => {
  test('is named by its bundle id’s last part, in Title Case', () => {
    assert.equal(appNameOf('com.apple.Numbers'), 'Numbers');
    assert.equal(appNameOf('org.videolan.vlc'), 'Vlc');
    assert.equal(appNameOf('com.example.photo-tidy'), 'Photo Tidy');
    assert.equal(appNameOf('com.example.read_later'), 'Read Later');
    // Capitals of its maker's own are kept.
    assert.equal(appNameOf('com.googlecode.iterm2'), 'Iterm2');
    assert.equal(appNameOf('com.example.iTerm2'), 'iTerm2');
    // An id of nothing but dots and dashes is left as it is.
    assert.equal(appNameOf('-.-'), '-.-');
  });

  test('is listed by that name, and searched for by it', () => {
    const { page } = stillNeededPageOf(
      appAnswer('com.example.photo-tidy', 'com.example.photo-tidy'),
    );
    assert.equal(page.items[0].title, 'Photo Tidy');
  });

  test('a name the folder keeps is shown as it is', () => {
    const { page } = stillNeededPageOf(
      appAnswer('com.example.photo-tidy', 'Tidy Photos Pro'),
    );
    assert.equal(page.items[0].title, 'Tidy Photos Pro');
  });

  test('only an app is renamed, never a thing of another kind', () => {
    const { page } = stillNeededPageOf({
      items: [
        {
          key: 'script:com.example.tidy',
          kind: 'script',
          title: 'com.example.tidy',
          detail: '',
          press: { do: 'review-script', itemId: 'com.example.tidy' },
        },
      ],
      total: 1,
    });
    assert.equal(page.items[0].title, 'com.example.tidy');
  });
});

describe('the row Keys and Names is opened at', () => {
  const rows = [{ itemId: 'app:com.example.notes' }, { itemId: 'tool:x' }];

  test('is given once, where the page lists it', () => {
    askKeysRow('app:com.example.notes');
    assert.equal(takeKeysRow(rows), 'app:com.example.notes');
    assert.equal(takeKeysRow(rows), null);
  });

  test('one the page doesn’t list, or anything but an id, is let go', () => {
    askKeysRow('app:gone');
    assert.equal(takeKeysRow(rows), null);
    assert.equal(takeKeysRow([{ itemId: 'app:gone' }]), null);
    for (const raw of [undefined, 7, '', 'x'.repeat(601)]) {
      askKeysRow('tool:x');
      askKeysRow(raw);
      assert.equal(takeKeysRow(rows), null, String(raw));
    }
  });
});

describe('the folder’s scripts while script commands are off', () => {
  test('are counted from what the core says the folder holds', () => {
    assert.equal(scriptsHeldOf({ holds: [{ name: 'scripts', count: 4 }] }), 4);
    for (const inside of [
      null,
      {},
      { holds: 'scripts' },
      { holds: [{ name: 'snippets', count: 4 }] },
      { holds: [{ name: 'scripts', count: -1 }] },
      { holds: [{ name: 'scripts', count: 1.5 }] },
      { holds: [{ name: 'scripts', count: '4' }] },
      { holds: [{ name: 'scripts', count: 2 ** 60 }] },
    ]) {
      assert.equal(scriptsHeldOf(inside), 0, JSON.stringify(inside));
    }
  });

  test('are said, and the Mac isn’t said to have everything', () => {
    assert.equal(
      scriptsOffWords(1),
      'Your folder holds 1 script. It stays off on this Mac until you turn on Script Commands.',
    );
    assert.match(scriptsOffWords(3), /holds 3 scripts\. They stay off/);
    assert.equal(stillNeededWords(0), 'This Mac has everything it needs.');
    assert.doesNotMatch(stillNeededWords(0, 3), /everything it needs/);
    assert.equal(anythingNeeded({ total: 0, scriptsOff: 0 }), false);
    assert.equal(anythingNeeded({ total: 0, scriptsOff: 2 }), true);
  });

  test('are listed with the way to Script Commands', async () => {
    Object.assign(globalThis, { window: { usage: {} } });
    const { NeedsList } =
      await import('../../renderer/settings/folder/StillNeeded');
    const page = renderToStaticMarkup(
      createElement(NeedsList, {
        list: { items: [], total: 0, next: null, scriptsOff: 2 },
        disabled: false,
        onPress: () => {},
      }),
    );
    assert.match(page, />Scripts That Stay Off<\/h2>/);
    assert.ok(page.includes(scriptsOffWords(2)));
    const words = /id="([^"]+)"[^>]*>Your folder holds/.exec(page)?.[1];
    assert.ok(words);
    assert.match(
      page,
      new RegExp(
        `<button[^>]*aria-describedby="${words}"[^>]*>Show Script Commands</button>`,
      ),
    );
    // Nothing of it while there are none.
    const none = renderToStaticMarkup(
      createElement(NeedsList, {
        list: { items: [], total: 0, next: null, scriptsOff: 0 },
        disabled: false,
        onPress: () => {},
      }),
    );
    assert.doesNotMatch(none, /Stay Off/);
  });
});

describe('Keys and Names opened at a row', () => {
  let page: FakeDocument;
  const row = (itemId: string, title: string): KeysRow => ({
    itemId,
    kind: 'app',
    title,
    can: { alias: true, hotkey: true, remove: true },
    problems: [],
  });
  const keys: KeysPage = {
    rows: [
      row('app:com.example.mail', 'Mail'),
      row('app:com.example.notes', 'Notes'),
    ],
    total: 2,
    systemKnown: true,
  };
  /** The rows brought into view, by the button asked to show itself. */
  const scrolled: string[] = [];

  before(() => {
    page = new FakeDocument();
    Object.assign(FakeElement.prototype, {
      scrollIntoView(this: FakeElement) {
        scrolled.push(this.getAttribute('aria-label') ?? '');
      },
    });
    const view = {
      document: page,
      launcherKeys: {
        get: async () => keys,
        set: async () => ({ page: keys }),
      },
      launcherSettings: {},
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
  });

  /** The elements under `node` whose label is `label`. */
  function labelled(node: FakeNode, label: string): FakeElement[] {
    const inner = node.childNodes.flatMap((child) => labelled(child, label));
    return node instanceof FakeElement &&
      node.getAttribute('aria-label') === label
      ? [node, ...inner]
      : inner;
  }

  test('shows that row, its hotkey’s button in focus', async () => {
    const { createRoot } = await import('react-dom/client');
    const { KeysAndNames } =
      await import('../../renderer/settings/keys/KeysAndNames');
    askKeysRow('app:com.example.notes');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () => root.render(createElement(KeysAndNames)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    try {
      const button = labelled(page.body, 'Set a hotkey for Notes')[0];
      assert.ok(button, 'the row is drawn');
      assert.equal(page.activeElement, button);
      assert.deepEqual(scrolled, ['Set a hotkey for Notes']);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
