// SPDX-License-Identifier: GPL-3.0-or-later
// Home's cards by the keyboard and the pointer, in the window as the app
// draws it: the arrows, where the focus is on coming back, and a cut name
// said in full.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { openWindow, rest } from './tabsShell';
import { page } from './toolPages';
import { FakeElement, FakeEvent } from './fakeEventPage';

const source = (name: string) =>
  readFileSync(path.join(import.meta.dirname, '../../renderer', name), 'utf8');

type Shell = Awaited<ReturnType<typeof openWindow>>;
let shell: Shell;
/** What the page was asked to do with the focus and its scroll, in order. */
let asked: string[] = [];
/** The names drawn cut short. */
let cut: string[] = [];
/** The name shown beside a card, while it is. */
let tip: string | null = null;

const proto = FakeElement.prototype;
const plainFocus = proto.focus;
// A name's text, which is too wide for its box by less than a pixel where it
// is cut: the page cuts it then too.
Object.assign(page, {
  createRange() {
    let text = '';
    return {
      selectNodeContents: (name: FakeElement) => void (text = name.textContent),
      getBoundingClientRect: () => ({ width: cut.includes(text) ? 0.4 : 0 }),
    };
  },
});
Object.assign(proto, {
  focus(
    this: FakeElement,
    options?: { preventScroll?: boolean; focusVisible?: boolean },
  ) {
    const id = this.dataset.homeTool;
    if (id) asked.push(`focus ${id}${options?.preventScroll ? '' : ' moves'}`);
    plainFocus.call(this, options);
  },
  scrollIntoView(this: FakeElement, how: { block: string; inline: string }) {
    asked.push(`show ${this.dataset.homeTool} ${how.block} ${how.inline}`);
  },
  showPopover(this: FakeElement) {
    tip = this.textContent;
  },
  hidePopover() {
    tip = null;
  },
});

const card = (id: string) =>
  shell.box.querySelector(`[data-home-tool="${id}"]`)!;
const focused = () =>
  page.activeElement.dataset.homeTool ??
  page.activeElement.getAttribute('aria-label');
/** Opens a card by the pointer (`detail` 1) or the keyboard (0). */
const click = async (id: string, detail: number) => {
  const event = new FakeEvent('click', card(id), null);
  card(id).dispatch(Object.assign(event, { button: 0, detail }));
  await rest();
};
const key = (name: string) => {
  const target = page.activeElement;
  const event = Object.assign(new FakeEvent('keydown', target, null), {
    key: name,
    code: name,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  });
  target.dispatch(event);
  return event;
};
const home = async () => {
  shell.key('KeyH');
  await rest();
};

beforeEach(async () => {
  shell = await openWindow([{ id: 'a', entries: ['/trim', '/crop'] }]);
  cut = [];
});
afterEach(async () => {
  await shell.close();
  asked = [];
  tip = null;
});

describe('coming back to Home', () => {
  test('the focus is on the card the keyboard opened, once', async () => {
    await home();
    assert.equal(focused(), 'Search tools');
    await click('crop', 0);
    assert.equal(shell.shown().page, 'Crop');
    asked = [];
    await home();
    assert.equal(focused(), 'crop');
    // Brought into view only if it isn't, and the focus moves nothing.
    assert.deepEqual(asked, ['show crop nearest nearest', 'focus crop']);
    // Left without opening a card, it starts from the search field again.
    shell.select('a');
    await rest();
    await home();
    assert.equal(focused(), 'Search tools');
  });

  test('the focus is in the search field after the pointer', async () => {
    await home();
    await click('crop', 1);
    await home();
    assert.equal(focused(), 'Search tools');
  });
});

describe('the room for the focus ring', () => {
  type Box = Record<string, number>;
  const boxed = proto as unknown as { getBoundingClientRect: () => Box };
  const plainBox = boxed.getBoundingClientRect;
  afterEach(() => {
    boxed.getBoundingClientRect = plainBox;
  });
  /** Has the page 500px tall, and the card Crop 40px tall from `top`. */
  const placeCrop = (top: number) => {
    boxed.getBoundingClientRect = function (this: unknown) {
      const [from, height] =
        (this as FakeElement).dataset.homeTool === 'crop'
          ? [top, 40]
          : [0, 500];
      return { ...plainBox.call(boxed), top: from, bottom: from + height };
    };
  };
  const comeBack = async () => {
    await home();
    await click('crop', 0);
    asked = [];
    await home();
    return asked;
  };

  for (const [where, top] of [
    ['the top', -12],
    ['the bottom', 472],
  ] as const) {
    test(`is kept on coming back to a card cut by ${where} edge`, async () => {
      placeCrop(top);
      // The room counts only once the card has the focus.
      assert.deepEqual(await comeBack(), [
        'focus crop',
        'show crop nearest nearest',
      ]);
    });
  }

  for (const top of [0, -0.4, 200, 460]) {
    test(`moves nothing for a card whole in view, at ${top}px`, async () => {
      placeCrop(top);
      assert.deepEqual(await comeBack(), [
        'show crop nearest nearest',
        'focus crop',
      ]);
    });
  }

  test('is kept by cards and by the list’s rows', () => {
    const links = source('components/HomePage.tsx').match(
      /className=(?:"|\{`)(?:card-ring )?group [^\n]*/g,
    )!;
    assert.equal(links.length, 2);
    for (const link of links) assert.match(link, /focus-visible:scroll-my-2/);
  });
});

describe('the arrow keys on Home', () => {
  test('move the focus between cards, and leave Tab as it is', async () => {
    await home();
    card('trim').focus();
    asked = [];
    assert.equal(key('ArrowRight').defaultPrevented, true);
    assert.equal(focused(), 'crop');
    assert.deepEqual(asked, ['focus crop', 'show crop nearest nearest']);
    key('ArrowLeft');
    assert.equal(focused(), 'trim');
    assert.equal(key('ArrowLeft').defaultPrevented, false);
    assert.equal(key('Tab').defaultPrevented, false);
    for (const id of ['trim', 'crop', 'mute']) {
      assert.equal(card(id).getAttribute('tabindex'), null);
    }
  });

  test('stay the search field’s own there', async () => {
    await home();
    assert.equal(key('ArrowRight').defaultPrevented, false);
    assert.equal(focused(), 'Search tools');
  });
});

describe('a name cut short', () => {
  const over = async (id: string) => {
    // What the page fires as the pointer comes onto a card.
    const event = new FakeEvent('pointerover', card(id), null);
    card(id).dispatch(Object.assign(event, { pointerType: 'mouse' }));
    await rest();
  };

  test('is the card’s tooltip under the pointer, a whole one isn’t', async () => {
    await home();
    cut = ['Crop'];
    await over('crop');
    await over('trim');
    assert.equal(card('crop').getAttribute('title'), 'Crop');
    assert.equal(card('trim').getAttribute('title'), null);
  });

  test('is shown beside the card the keyboard is on, for the eye only', async () => {
    await home();
    cut = ['Crop'];
    card('trim').focus();
    assert.equal(tip, null);
    key('ArrowRight');
    assert.equal(tip, 'Crop');
    const shown = shell.box.querySelector('[popover="manual"]')!;
    assert.equal(shown.getAttribute('aria-hidden'), 'true');
    assert.equal(card('crop').getAttribute('aria-label'), null);
    key('ArrowRight');
    assert.equal(tip, null);
  });
});

test('a focused card keeps the browser’s own ring, in its shape', () => {
  const link = /className="(card-ring group [^"]*)"/.exec(
    source('components/HomePage.tsx'),
  )![1]!;
  assert.doesNotMatch(link, /outline-none|opacity/);
  assert.match(source('index.css'), /@utility card-ring \{/);
});
