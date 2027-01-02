// SPDX-License-Identifier: GPL-3.0-or-later
// A page whose list comes in only once main has answered, as Recipes and
// Recordings do: it is too short for where it was scrolled to as it is come
// back to, and goes there once the list is in, unless the person has moved.
// What comes in later still, above what is on screen, doesn't move it either.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, describe, test } from 'node:test';

import { act, createElement, useRef } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { page, tabState } from './toolPages';
import { type FakeElement, FakeEvent } from './fakeEventPage';

// Loaded once the fake page is there.
const { createRoot } = createRequire(import.meta.filename)(
  'react-dom/client',
) as typeof import('react-dom/client');

const WINDOW_HEIGHT = 600;
/** How tall what the page shows is now. */
let height = 0;
/** What hears that it grew. */
const watching = new Set<() => void>();
Object.assign(globalThis, {
  ResizeObserver: class {
    constructor(private readonly told: () => void) {}
    observe() {
      watching.add(this.told);
    }
    disconnect() {
      watching.delete(this.told);
    }
  },
});

/** Has an element scroll no further than what it holds, as a page does. */
function clamp(area: FakeElement) {
  let at = 0;
  Object.defineProperty(area, 'scrollTop', {
    configurable: true,
    get: () => at,
    set: (to: number) => {
      at = Math.max(0, Math.min(to, height - WINDOW_HEIGHT));
    },
  });
}

let area: FakeElement;
function Page() {
  const scroller = useRef<HTMLDivElement>(null);
  tabState.useTabScroll(scroller);
  const take = (element: HTMLDivElement | null) => {
    if (element) clamp((area = element as unknown as FakeElement));
    scroller.current = element;
  };
  return createElement('div', { ref: take }, createElement('div'));
}

let leave: () => Promise<void> = async () => {};
/** Shows the page afresh, `tall` at first. */
async function show(tall: number) {
  await leave();
  height = tall;
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () =>
    root.render(
      createElement(MemoryRouter, {
        children: createElement(tabState.TabProvider, {
          id: 'a',
          children: createElement(Page),
        }),
      }),
    ),
  );
  leave = async () => {
    await act(async () => root.unmount());
    page.body.removeChild(box);
    leave = async () => {};
  };
}
const fire = (type: string) => area.dispatch(new FakeEvent(type, area, null));
const scrollTo = (to: number) => {
  area.scrollTop = to;
  fire('scroll');
};
const grow = (tall: number) => {
  height = tall;
  for (const told of watching) told();
};
/** Has something `tall` come in above what is on screen. The browser moves
 *  the scroll by as much, to keep what is seen in place, unless told not to. */
const growAbove = (tall: number) => {
  const held = area.classList.contains('[overflow-anchor:none]');
  const at = area.scrollTop;
  height += tall;
  if (at > 0 && !held) scrollTo(at + tall);
  for (const told of watching) told();
};

afterEach(async () => {
  await leave();
  assert.equal(watching.size, 0, 'nothing is left watching');
  tabState.clearTabState('a');
});

describe('a page whose list comes in late', () => {
  test('goes back to its place once the list is in, each time', async () => {
    await show(3000);
    scrollTo(1200.5);
    for (let trip = 0; trip < 3; trip += 1) {
      await show(700);
      assert.equal(area.scrollTop, 100);
      // The browser tells of this too, and it isn't the person's move.
      fire('scroll');
      grow(900);
      fire('scroll');
      assert.equal(area.scrollTop, 300);
      grow(3000);
      assert.equal(area.scrollTop, 1200.5);
      assert.equal(watching.size, 0);
    }
  });

  test('keeps its place when it is left before the list is in', async () => {
    await show(3000);
    scrollTo(1200);
    await show(700);
    fire('scroll');
    await show(3000);
    assert.equal(area.scrollTop, 1200);
  });

  test('stays where the person moved meanwhile', async () => {
    await show(3000);
    scrollTo(1200);
    await show(700);
    scrollTo(40);
    grow(3000);
    assert.equal(area.scrollTop, 40);
    await show(3000);
    assert.equal(area.scrollTop, 40);
  });

  test('stays where it is once something on it is pressed', async () => {
    for (const press of ['click', 'keydown']) {
      await show(3000);
      scrollTo(1200);
      await show(700);
      fire(press);
      grow(3000);
      assert.equal(area.scrollTop, 100, press);
    }
  });
});

describe('what comes in late above what is on screen', () => {
  test('leaves the page at its place, however often it is come back to', async () => {
    await show(3000);
    scrollTo(1200);
    // All but what comes late is there at once, or the list is late too.
    for (const first of [2500, 700]) {
      for (let trip = 0; trip < 3; trip += 1) {
        await show(first);
        fire('scroll');
        grow(2500);
        fire('scroll');
        growAbove(500);
        assert.equal(area.scrollTop, 1200);
      }
    }
  });

  test('keeps what is seen in place once the person has moved or pressed', async () => {
    const moves = {
      scroll: () => scrollTo(900),
      click: () => fire('click'),
      keydown: () => fire('keydown'),
    };
    for (const [how, move] of Object.entries(moves)) {
      await show(3000);
      scrollTo(1200);
      await show(2500);
      move();
      const at = area.scrollTop;
      growAbove(500);
      assert.equal(area.scrollTop, at + 500, how);
    }
  });
});
