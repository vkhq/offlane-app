// SPDX-License-Identifier: GPL-3.0-or-later
// A tab closed, reloaded or started over right after a change: its History
// entry holds what was there at that moment, and the tab, put back, does too.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { drawn, given, openWindow, rest } from './tabsShell';
import { menu, view } from './toolPages';

type Shell = Awaited<ReturnType<typeof openWindow>>;
let shell: Shell;

/** History, as main keeps it: each session's state, by id. */
const kept = new Map<string, string>();
/** What main was told, in turn: whether the page has something to save. */
const said: boolean[] = [];
/** What a save waits for before it is written, where a test holds it. */
let written: Promise<void> | null = null;

const noteOf = (id: string) =>
  (JSON.parse(kept.get(id) ?? '{}') as { note?: string }).note;
/** The session in a tab's address, or null. */
const sessionOf = (tab: string[]) => tab[0]!.split('session_id=')[1] ?? null;
/** Past when a change is saved by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 450));

beforeEach(async () => {
  const was = view.sessions as object;
  view.sessions = new Proxy(was, {
    get: (target, name) => {
      if (name === 'save') {
        return async (session: { id: string; state: string }) => {
          await written;
          kept.set(session.id, session.state);
        };
      }
      if (name === 'get') {
        return async (id: string) =>
          kept.has(id) ? { state: kept.get(id) } : null;
      }
      return Reflect.get(target, name) as unknown;
    },
  });
  view.app = new Proxy((view.app ?? {}) as object, {
    get: (target, name) =>
      name === 'setSaving'
        ? (saving: boolean) => void said.push(saving)
        : (Reflect.get(target, name) as unknown),
  });
  shell = await openWindow([
    { id: 'a', entries: ['/trim'] },
    { id: 'b', entries: ['/crop'] },
  ]);
});

afterEach(async () => {
  await shell.close();
  kept.clear();
  said.length = 0;
  written = null;
});

/** A session saved some time ago, and a change to it just now. */
async function changed() {
  given.trim!.setNote('before');
  given.trim!.record();
  await settled();
  const id = sessionOf(shell.tabs().a!)!;
  assert.equal(noteOf(id), 'before');
  given.trim!.setNote('after');
  return id;
}

/** Once the change is on the screen, and no later. */
const onScreen = async () => {
  while (given.trim!.note !== 'after') {
    await new Promise((resolve) => setImmediate(resolve));
  }
  await new Promise((resolve) => setImmediate(resolve));
};

/** How soon after the change the tab goes. */
const soon: [string, () => Promise<void>][] = [
  ['in the same moment', async () => {}],
  ['once drawn', drawn],
  ['a little later', rest],
];

for (const [when, wait] of soon) {
  describe(when, () => {
    test('closed, its entry holds the change', async () => {
      const id = await changed();
      await wait();
      shell.key('KeyW');
      await rest();
      assert.equal(noteOf(id), 'after');
      // Nothing left waiting empties it later.
      await settled();
      assert.equal(noteOf(id), 'after');
      assert.equal(said.at(-1), false);
    });

    test('closed at its session’s first change, it has an entry', async () => {
      given.trim!.setNote('first');
      given.trim!.record();
      await wait();
      shell.key('KeyW');
      await rest();
      assert.equal(kept.size, 1);
      assert.equal(noteOf([...kept.keys()][0]!), 'first');
    });

    test('closed and put back, it shows the change', async () => {
      const id = await changed();
      await wait();
      shell.key('KeyW');
      shell.key('KeyT', true);
      await rest();
      const [tab] = Object.values(shell.tabs());
      assert.equal(sessionOf(tab!), id);
      assert.equal(given.trim!.note, 'after');
      await settled();
      assert.equal(noteOf(id), 'after');
    });

    test('reloaded, it shows the change', async () => {
      const id = await changed();
      await wait();
      await reload();
      assert.equal(sessionOf(shell.tabs().a!), id);
      assert.equal(given.trim!.note, 'after');
      await settled();
      assert.equal(noteOf(id), 'after');
    });

    test('started over, its entry holds the change, and the page nothing', async () => {
      const id = await changed();
      await wait();
      // Start Over is pressed on the page, so what it shows was drawn.
      if (when !== 'a little later') await onScreen();
      given.trim!.reset();
      given.trim!.startAfresh();
      await rest();
      assert.equal(noteOf(id), 'after');
      assert.equal(sessionOf(shell.tabs().a!), null);
      assert.equal(given.trim!.note, '');
      await settled();
      assert.equal(noteOf(id), 'after');
      assert.equal(kept.size, 1);
    });
  });
}

/** Chooses Reload in the first tab's menu. */
async function reload() {
  menu.choose = () => 'reload';
  shell.menuOf('a');
  await rest();
  menu.choose = () => null;
}

test('put back or reloaded before the save is written, it still shows the change', async () => {
  const id = await changed();
  let write = () => {};
  written = new Promise((resolve) => {
    write = resolve;
  });
  await reload();
  assert.equal(given.trim!.note, 'after');
  shell.key('KeyW');
  shell.key('KeyT', true);
  await rest();
  assert.equal(given.trim!.note, 'after');
  assert.equal(noteOf(id), 'before');
  assert.equal(said.at(-1), true);
  write();
  await settled();
  assert.equal(noteOf(id), 'after');
  assert.equal(said.at(-1), false);
});

test('closing the other tabs saves the one showing first', async () => {
  const id = await changed();
  menu.choose = () => 'close-others';
  shell.menuOf('b');
  await rest();
  menu.choose = () => null;
  assert.deepEqual(Object.keys(shell.tabs()), ['b']);
  assert.equal(noteOf(id), 'after');
});

test('main is told from the change until it is saved', async () => {
  given.trim!.setNote('one');
  assert.deepEqual(said, []);
  given.trim!.record();
  assert.deepEqual(said, [true]);
  await settled();
  assert.deepEqual(said, [true, false]);
});
