// SPDX-License-Identifier: GPL-3.0-or-later
// Each tab keeps its own pages, however quickly tabs are switched and however
// late a page's answer comes: a page changes the tab it belongs to and no
// other, a closed tab gets nothing, and nobody is taken to another tab by an
// answer they were no longer waiting for.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';

import { drawn, given, openWindow, rest } from './tabsShell';
import { saved } from './toolPages';
import { readTabValue, writeTabValue } from '../../renderer/tabState';

type Shell = Awaited<ReturnType<typeof openWindow>>;
let shell: Shell;

const three = [
  { id: 'a', entries: ['/trim'] },
  { id: 'b', entries: ['/crop'] },
  { id: 'c', entries: ['/mute'] },
];
const names: Record<string, string> = {
  '/trim': 'Trim',
  '/crop': 'Crop',
  '/mute': 'Mute',
};

/** That the screen, the address and what is saved all say the same. */
function agree(active: string) {
  const shown = shell.shown();
  assert.equal(shell.active(), active);
  assert.equal(shown.lit, active);
  assert.deepEqual(shown.strip, Object.keys(shell.tabs()));
  const now = shell.tabs()[active]?.find((entry) => entry.startsWith('>'));
  const at = now?.slice(1) ?? '/';
  assert.equal(shown.address, at);
  if (at !== '/') assert.equal(shown.page, names[at.split('?')[0]!]);
}

/** A tab's one page with its session's id taken out, and that id. */
function session(id: string, at = 0) {
  const entry = shell.tabs()[id]![at]!;
  const [where, search] = entry.split('?session_id=');
  return { where, id: search ?? null };
}

/** The moments an answer can come at as a tab is switched away from. */
const moments: [string, (answer: () => void) => Promise<void>][] = [
  [
    'just before the switch',
    async (answer) => {
      answer();
      shell.select('b');
    },
  ],
  [
    'drawn, then the switch',
    async (answer) => {
      answer();
      await drawn();
      shell.select('b');
    },
  ],
  [
    'just after the switch',
    async (answer) => {
      shell.select('b');
      answer();
    },
  ],
  [
    'as the other tab is first drawn',
    async (answer) => {
      shell.select('b');
      await drawn();
      answer();
    },
  ],
  [
    'long after the switch',
    async (answer) => {
      shell.select('b');
      await rest();
      answer();
    },
  ],
];

afterEach(async () => {
  // A test that only reads the source opened none.
  await (shell as Shell | undefined)?.close();
  shell = undefined as never;
  saved.length = 0;
});

describe('switching quickly', () => {
  for (const turns of [0, 1, 4, 40]) {
    test(`there and back, ${turns} turns apart, leaves each its page`, async () => {
      shell = await openWindow(three);
      shell.select('b');
      for (let turn = 0; turn < turns; turn++) await Promise.resolve();
      shell.select('a');
      await rest();
      assert.deepEqual(shell.tabs(), {
        a: ['>/trim'],
        b: ['>/crop'],
        c: ['>/mute'],
      });
      agree('a');
    });
  }

  test('between three tabs, over and over, leaves each its page', async () => {
    shell = await openWindow(three);
    for (const id of ['b', 'c', 'a', 'c', 'b', 'a', 'b', 'c']) {
      shell.select(id);
      await drawn();
    }
    await rest();
    assert.deepEqual(shell.tabs(), {
      a: ['>/trim'],
      b: ['>/crop'],
      c: ['>/mute'],
    });
    agree('c');
  });

  test('a link followed as the tab is left changes that tab alone', async () => {
    shell = await openWindow(three);
    shell.link('/mute');
    shell.select('b');
    await rest();
    assert.deepEqual(shell.tabs(), {
      a: ['/trim', '>/mute'],
      b: ['>/crop'],
      c: ['>/mute'],
    });
    agree('b');
  });
});

describe('a session starting', () => {
  for (const [when, at] of moments) {
    test(`${when}: its own tab gets it`, async () => {
      shell = await openWindow(three);
      const { record } = given.trim!;
      await at(record);
      await rest();
      const own = session('a');
      assert.equal(own.where, '>/trim');
      assert.ok(own.id);
      assert.equal(shell.held('a', '/trim'), own.id);
      assert.deepEqual(shell.tabs().b, ['>/crop']);
      agree('b');
      // Back in the tab, its page is there with that session.
      shell.select('a');
      await rest();
      assert.equal(session('a').id, own.id);
      agree('a');
    });
  }

  test('every page of three at once keeps to its own tab', async () => {
    shell = await openWindow(three);
    const records = [given.trim!.record];
    shell.select('b');
    await rest();
    records.push(given.crop!.record);
    shell.select('c');
    await rest();
    records.push(given.mute!.record);
    for (const record of records) record();
    await rest();
    const ids = ['a', 'b', 'c'].map((id) => session(id).id);
    assert.equal(new Set(ids).size, 3);
    assert.ok(ids.every(Boolean));
    assert.deepEqual(
      ['a', 'b', 'c'].map((id) => session(id).where),
      ['>/trim', '>/crop', '>/mute'],
    );
    agree('c');
  });

  test('answered after its tab was left and come back to, the page there takes it, once', async () => {
    shell = await openWindow(three);
    const { record } = given.trim!;
    shell.select('b');
    await rest();
    shell.select('a');
    await rest();
    record();
    await rest();
    const { id } = session('a');
    assert.ok(id);
    // The page's own next action goes on with it, rather than start another.
    given.trim!.record();
    record();
    await rest();
    assert.equal(session('a').id, id);
    agree('a');
    // Saved once it settles, by the page that is there.
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.deepEqual([...new Set(saved.map((one) => one.id))], [id]);
  });
});

describe('a session ending', () => {
  for (const [when, at] of moments) {
    test(`${when}: only its own tab lets go of it`, async () => {
      shell = await openWindow(three);
      given.trim!.record();
      shell.select('b');
      await rest();
      given.crop!.record();
      await rest();
      const other = session('b').id;
      assert.ok(other);
      shell.select('a');
      await rest();
      await at(given.trim!.reset);
      await rest();
      assert.deepEqual(session('a'), { where: '>/trim', id: null });
      assert.equal(shell.held('a', '/trim'), null);
      assert.equal(session('b').id, other);
      agree('b');
    });
  }
});

describe('a tab closed in between', () => {
  test('gets nothing, and the tab then showing nothing either', async () => {
    shell = await openWindow(three);
    const { record } = given.trim!;
    shell.key('KeyW');
    await drawn();
    record();
    await rest();
    record();
    await rest();
    assert.deepEqual(shell.tabs(), { b: ['>/crop'], c: ['>/mute'] });
    assert.equal(shell.held('a', '/trim'), null);
    agree('b');
  });

  test('closed at once after the answer, comes back as its own page', async () => {
    shell = await openWindow(three);
    given.trim!.record();
    shell.key('KeyW');
    await rest();
    assert.deepEqual(shell.tabs(), { b: ['>/crop'], c: ['>/mute'] });
    agree('b');
  });

  test('put back, isn’t the tab the late answer was for', async () => {
    shell = await openWindow(three);
    const { record } = given.trim!;
    shell.key('KeyW');
    await rest();
    shell.key('KeyT', true);
    await rest();
    record();
    await rest();
    const [first] = Object.values(shell.tabs());
    assert.deepEqual(first, ['>/trim']);
    agree(Object.keys(shell.tabs())[0]!);
  });
});

describe('Start Over with a late answer', () => {
  test('the page drawn since doesn’t get it', async () => {
    shell = await openWindow(three);
    given.trim!.record();
    await rest();
    const { record, reset, startAfresh } = given.trim!;
    reset();
    startAfresh();
    await rest();
    record();
    await rest();
    assert.deepEqual(session('a'), { where: '>/trim', id: null });
    // A session the new page starts is its own, which the old can't end.
    given.trim!.record();
    await rest();
    const { id } = session('a');
    assert.ok(id);
    reset();
    record();
    await rest();
    assert.equal(session('a').id, id);
    agree('a');
  });

  test('as the tab is left, changes that tab alone', async () => {
    shell = await openWindow(three);
    given.trim!.record();
    await rest();
    const { record, reset, startAfresh } = given.trim!;
    reset();
    startAfresh();
    shell.select('b');
    record();
    await rest();
    assert.deepEqual(session('a').where, '>/trim');
    assert.deepEqual(shell.tabs().b, ['>/crop']);
    agree('b');
  });
});

describe('Back and Forward', () => {
  test('step through the tab’s own pages', async () => {
    shell = await openWindow(three);
    shell.link('/mute');
    await rest();
    assert.deepEqual(shell.tabs().a, ['/trim', '>/mute']);
    shell.key('BracketLeft');
    await rest();
    assert.deepEqual(shell.tabs().a, ['>/trim', '/mute']);
    agree('a');
    shell.key('BracketRight');
    await rest();
    assert.deepEqual(shell.tabs().a, ['/trim', '>/mute']);
    agree('a');
  });

  test('a late answer changes the page it came from, not the one the tab is on', async () => {
    shell = await openWindow(three);
    const { record } = given.trim!;
    shell.link('/mute');
    await rest();
    record();
    await rest();
    assert.equal(session('a', 0).where, '/trim');
    assert.ok(session('a', 0).id);
    assert.equal(shell.tabs().a![1], '>/mute');
    agree('a');
    // Back on it, the session is there; Forward still leads where it did.
    shell.key('BracketLeft');
    await rest();
    assert.equal(session('a', 0).where, '>/trim');
    agree('a');
    shell.key('BracketRight');
    await rest();
    assert.equal(shell.tabs().a![1], '>/mute');
    agree('a');
  });

  test('a late answer goes to the visit showing, when the tab came to the page again', async () => {
    shell = await openWindow(three);
    const first = given.trim!;
    writeTabValue('a', '/trim', 'link', 'typed');
    shell.link('/mute');
    await rest();
    shell.link('/trim');
    await rest();
    first.record();
    await rest();
    const { where, id } = session('a', 2);
    assert.equal(where, '>/trim');
    assert.ok(id);
    assert.deepEqual(shell.tabs().a!.slice(0, 2), ['/trim', '/mute']);
    // The page there goes on with it, and keeps what it held.
    assert.equal(shell.held('a', '/trim'), id);
    assert.equal(readTabValue('a', '/trim', 'link'), 'typed');
    given.trim!.record();
    await rest();
    assert.equal(session('a', 2).id, id);
    agree('a');
  });

  test('a late answer goes to the nearest visit, when the tab is on another page', async () => {
    shell = await openWindow(three);
    const first = given.trim!;
    writeTabValue('a', '/trim', 'link', 'typed');
    for (const to of ['/mute', '/trim', '/crop']) {
      shell.link(to);
      await rest();
    }
    first.record();
    await rest();
    const { where, id } = session('a', 2);
    assert.equal(where, '/trim');
    assert.ok(id);
    assert.equal(shell.tabs().a![0], '/trim');
    assert.equal(shell.tabs().a![3], '>/crop');
    agree('a');
    shell.key('BracketLeft');
    await rest();
    assert.equal(session('a', 2).id, id);
    assert.equal(shell.held('a', '/trim'), id);
    assert.equal(readTabValue('a', '/trim', 'link'), 'typed');
    agree('a');
  });

  test('a session starting adds no step to go back through', async () => {
    shell = await openWindow([{ id: 'a', entries: ['/trim'] }]);
    given.trim!.record();
    await rest();
    assert.equal(shell.tabs().a!.length, 1);
  });
});

describe('what a page opens in another tab', () => {
  test('opens while the page is showing', async () => {
    shell = await openWindow(three);
    given.trim!.openSeeded('/mute', { items: ['one'] });
    await rest();
    const ids = Object.keys(shell.tabs());
    // The empty tab of that tool takes it.
    assert.deepEqual(ids, ['a', 'b', 'c']);
    agree('c');
  });

  test('opens nothing, and takes nobody anywhere, once it isn’t', async () => {
    shell = await openWindow(three);
    const { openSeeded } = given.trim!;
    shell.select('b');
    await rest();
    openSeeded('/mute', { items: ['one'] });
    openSeeded('/trim', { items: ['one'] });
    await rest();
    assert.deepEqual(shell.tabs(), {
      a: ['>/trim'],
      b: ['>/crop'],
      c: ['>/mute'],
    });
    agree('b');
  });

  test('a late link of its own is followed in its own tab, out of sight', async () => {
    shell = await openWindow(three);
    const { place } = given.trim!;
    shell.select('b');
    await rest();
    place.go('/mute', { items: ['one'] });
    // Home and the pages open in one tab would have to be shown: not done.
    place.go('/');
    place.go('/history');
    await rest();
    assert.deepEqual(shell.tabs(), {
      a: ['/trim', '>/mute'],
      b: ['>/crop'],
      c: ['>/mute'],
    });
    agree('b');
  });
});

test('a reload shows the tabs as they were saved', async () => {
  shell = await openWindow(three);
  shell.link('/mute');
  shell.select('c');
  await rest();
  const before = shell.tabs();
  await shell.again();
  assert.deepEqual(shell.tabs(), before);
  agree('c');
});

test('no page or part of one changes the tabs through the router', () => {
  // The router's own navigation goes to whichever tab is showing by the time
  // it is called. A page's goes through its place (PlaceContext).
  const root = path.join(import.meta.dirname, '../..');
  const used = ['renderer', 'tools'].flatMap((folder) =>
    readdirSync(path.join(root, folder), {
      recursive: true,
      encoding: 'utf8',
    })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => `${folder}/${name}`)
      .filter((name) =>
        /\buseNavigate\b|<Navigate\b/.test(
          readFileSync(path.join(root, name), 'utf8'),
        ),
      ),
  );
  // The one screen that stands over the whole window, in no tab of its own.
  assert.deepEqual(used, ['renderer/settings/folder/StillNeeded.tsx']);
});
