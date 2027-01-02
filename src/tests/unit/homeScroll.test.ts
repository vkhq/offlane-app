// SPDX-License-Identifier: GPL-3.0-or-later
// Home stays where it was scrolled to when it is come back to, in the window
// as the app draws it, with the card that asks for a folder above the tools
// and without it, by the pointer and by the keyboard. The fake page has no
// layout, so what matters of one is played here: a card that comes in above
// what is on screen moves the scroll by its height, as the browser does to
// keep what is seen in place.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { openWindow, rest } from './tabsShell';
import { answers, page, view } from './toolPages';
import { FakeElement, FakeEvent, FakeNode } from './fakeEventPage';
import { noteFolderUsed } from '../../renderer/settings/folder/FolderSteps';

/** How tall the folder's card is, and where a tool's card is without it. */
const CARD_HEIGHT = 117;
const TOOL_AT = 1000;
const WINDOW_HEIGHT = 560;

type Shell = Awaited<ReturnType<typeof openWindow>>;
let shell: Shell;
/** How main says the folder stands. */
let folder = 'none';
/** How many times the folder's card was drawn. */
let drawn = 0;

Object.assign(view, {
  offlaneFolder: {
    state: async () => ({
      state: folder,
      where: folder === 'none' ? null : '~/Offlane',
    }),
  },
});
answers.getSettings = async () => ({ toolkitsOnboarded: true });

const area = () => shell.box.querySelector('main')!.children[0]!;
const isCard = (node: FakeNode) =>
  node instanceof FakeElement &&
  node.getAttribute('aria-label') === 'Choose a folder for Offlane';
const folderCard = () =>
  shell.box.querySelectorAll('section').find(isCard) ?? null;
/** How far down the window the tool's card is. */
const top = () => TOOL_AT + (folderCard() ? CARD_HEIGHT : 0) - area().scrollTop;
const scrollTo = (to: number) => {
  const at = area();
  at.scrollTop = to;
  at.dispatch(new FakeEvent('scroll', at, null));
};

// Every tool's name fits its card.
const box = { width: 0 };
Object.assign(page, {
  createRange: () => ({
    selectNodeContents() {},
    getBoundingClientRect: () => box,
  }),
});

const proto = FakeNode.prototype;
const { insertBefore } = proto;
Object.assign(proto, {
  insertBefore(this: FakeNode, child: FakeNode, next: FakeNode | null) {
    insertBefore.call(this, child, next);
    if (isCard(child)) {
      drawn += 1;
      // At its very top, the browser leaves a page there.
      if (this.isConnected && area().scrollTop > 0) {
        scrollTo(area().scrollTop + CARD_HEIGHT);
      }
    }
    return child;
  },
});
Object.assign(FakeElement.prototype, {
  /** As `nearest` does: only as far as it takes to show it. */
  scrollIntoView(this: FakeElement) {
    // The tab strip asks this of its tabs too.
    if (!this.dataset.homeTool) return;
    if (top() < 0) scrollTo(area().scrollTop + top());
    else if (top() > WINDOW_HEIGHT) {
      scrollTo(area().scrollTop + top() - WINDOW_HEIGHT);
    }
  },
});

const home = async () => {
  shell.key('KeyH');
  await rest();
};
/** Opens the tool from its card, by the pointer (`detail` 1) or the
 *  keyboard (0), and comes back to Home. */
const roundTrip = async (detail: number) => {
  const card = shell.box.querySelector('[data-home-tool="crop"]')!;
  const event = new FakeEvent('click', card, null);
  card.dispatch(Object.assign(event, { button: 0, detail }));
  await rest();
  assert.equal(shell.shown().page, 'Crop');
  await home();
};
const focused = () => page.activeElement.dataset.homeTool ?? 'search';

beforeEach(async () => {
  shell = await openWindow([{ id: 'a', entries: ['/trim', '/crop'] }]);
});
afterEach(async () => {
  await shell.close();
  folder = 'none';
});

describe('three round trips from Home leave it where it was', () => {
  for (const state of ['none', 'ready']) {
    for (const [how, detail] of [
      ['the pointer', 1],
      ['the keyboard', 0],
    ] as const) {
      const card = state === 'none' ? 'with' : 'without';
      test(`${card} the folder's card, by ${how}`, async () => {
        folder = state;
        await home();
        assert.equal(folderCard() !== null, state === 'none');
        scrollTo(700);
        const was = top();
        for (let trip = 0; trip < 3; trip += 1) {
          await roundTrip(detail);
          assert.equal(folderCard() !== null, state === 'none');
          assert.equal(top(), was);
          assert.equal(area().scrollTop, 700);
          assert.equal(focused(), detail === 0 ? 'crop' : 'search');
        }
      });
    }
  }
});

test('a card opened by the keyboard is shown once if it was out of view', async () => {
  await home();
  scrollTo(TOOL_AT + CARD_HEIGHT + 40);
  for (let trip = 0; trip < 3; trip += 1) {
    await roundTrip(0);
    assert.equal(top(), 0);
    assert.equal(focused(), 'crop');
  }
});

test('a folder put in use meanwhile isn’t asked for on coming back', async () => {
  await home();
  assert.ok(folderCard());
  shell.select('a');
  await rest();
  // As Settings does, which opens over any page.
  folder = 'ready';
  noteFolderUsed();
  drawn = 0;
  await home();
  assert.equal(folderCard(), null);
  assert.equal(drawn, 0);
});
