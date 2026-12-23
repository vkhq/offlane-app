// SPDX-License-Identifier: GPL-3.0-or-later
// A tool page's content runs to the window's edge, under the zoom buttons:
// cut off above them, an ordinary tool's own button could be lost there.
// Only a page with a held foot has it cut off, for as long as it has one.
//
// There is no browser here, so the pages are drawn into a small fake page,
// whose sizes are those Chromium gives them.
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { act, type ReactNode, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

import type { Tool } from '../../renderer/toolkit/types';
import { FakeDocument, FakeElement } from './fakePage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here.
const list = require.resolve('../../renderer/tools');
const none = new Module(list);
none.filename = list;
none.loaded = true;
none.exports = { tools: [] };
require.cache[list] = none;
// Nor are the fonts' styles.
require.extensions['.css'] = (module) => void (module.exports = {});

/** The window's tab bar, over the canvas. */
const TABS = 40;
/** The strip the zoom buttons float in. */
const STRIP = 52;

let page: FakeDocument;
/** The window's height, and the content's. */
let tall = 800;
let content = 0;
/** How far down the canvas is drawn, as a glide would have it now. */
let pannedTo = 0;
let undo = () => {};

const has = (element: FakeElement, name: string) =>
  (element.getAttribute('class') ?? '').split(' ').includes(name);

/** Where an element is and how large, as the browser would lay it out. */
const sizes: Record<string, (this: FakeElement) => unknown> = {
  clientWidth() {
    return 720;
  },
  clientHeight() {
    return tall - TABS - (has(this, 'bottom-13') ? STRIP : 0);
  },
  offsetWidth() {
    return 528;
  },
  offsetHeight() {
    return has(this, 'w-max') ? content : 0;
  },
  offsetTop() {
    return 0;
  },
  offsetParent() {
    return null;
  },
  parentElement() {
    return this.parentNode;
  },
};

beforeEach(() => {
  page = new FakeDocument();
  const nothing = () => () => {};
  const view = {
    document: page,
    usage: {},
    app: { setCanvasShown() {} },
    tools: {
      connected: async () => ['compress-images'],
      list: async () => [],
      onJob: nothing,
      onJobRemoved: nothing,
      onPreviewProgress: nothing,
      preview: async () => ({ thumbnail: null, duration: null }),
    },
    sessions: {
      save: async (session: unknown) => session,
      list: async () => [],
      get: async () => null,
      onChanged: nothing,
    },
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    innerHeight: tall,
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    Element: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    DOMMatrixReadOnly: class {
      a = 1;
      e = 0;
      f = pannedTo;
    },
    getComputedStyle: () => ({ transform: '' }),
  });
  const fake = FakeElement.prototype;
  for (const [name, get] of Object.entries(sizes)) {
    Object.defineProperty(fake, name, { configurable: true, get });
  }
  undo = () => {
    for (const name of Object.keys(sizes)) Reflect.deleteProperty(fake, name);
  };
});
afterEach(() => undo());

async function drawn(path: string, first: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  const draw = (children: ReactNode) =>
    act(async () =>
      root.render(
        createElement(MemoryRouter, { initialEntries: [path] }, children),
      ),
    );
  await draw(first);
  const lens = () =>
    box.querySelectorAll('div').find((one) => has(one, 'origin-top-left'))!;
  return {
    box,
    draw,
    /** What the content is drawn in. */
    area: () => lens().parentNode as FakeElement,
    /** How far down the content starts. */
    pan: () =>
      Number(/, ([-\d.]+)px\)/.exec(lens().style.transform ?? '')?.[1]),
    done: () => act(async () => root.unmount()),
  };
}

const files = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    kind: 'saved-file',
    token: `file-${at}`,
    name: `Picture ${at}.png`,
    size: 1000,
    type: 'image/png',
  }));

describe('an ordinary tool’s page', () => {
  // Its content's height in Chromium, where its button ends too, with where
  // that is in the window.
  for (const [window, count, height, ends] of [
    ['1220 × 800', 5, 608, 785],
    ['940 × 640', 1, 448, 596],
  ] as const) {
    test(`at ${window} with ${count} files, shows its button whole`, async () => {
      tall = Number(window.split('× ')[1]);
      content = height;
      const { default: Page } =
        await import('../../tools/images/compress-images/page');
      const { seedTab } = await import('../../renderer/tabState');
      seedTab('', '/compress-images', {
        items: files(count),
        // As far down as it goes: not scrolled.
        camera: { x: 0, y: tall, z: 1 },
      });
      const tool = { id: 'compress-images', name: 'Compress Images' } as Tool;
      const shown = await drawn(
        '/compress-images',
        createElement(Page as never, { tool } as never),
      );
      const button = shown.box
        .querySelectorAll('button')
        .find((one) => one.textContent.startsWith('Compress'))!;
      assert.ok(shown.area().contains(button));
      // The content fills the window, with nothing cut off or faded.
      assert.equal(shown.area().getAttribute('class'), 'absolute inset-0');
      assert.equal(shown.area().hasAttribute('data-whole'), false);
      // It opens, and pans, by the window's whole height.
      assert.equal(shown.pan(), (tall - TABS) * 0.18);
      const end = TABS + shown.pan() + height;
      assert.equal(Math.round(end), ends);
      const seen = shown.area() as unknown as { clientHeight: number };
      assert.ok(end <= TABS + seen.clientHeight);
      await shown.done();
    });
  }

  test('what takes the focus comes 48 clear of the window’s foot', async () => {
    tall = 800;
    content = 608;
    const { Canvas, useCanvas } = await import('../../renderer/toolkit/Canvas');
    const { seedTab } = await import('../../renderer/tabState');
    seedTab('', '/focus', { camera: { x: 0, y: tall, z: 1 } });
    let canvas: ReturnType<typeof useCanvas> = null;
    const Reach = () => {
      canvas = useCanvas();
      return null;
    };
    const shown = await drawn(
      '/focus',
      createElement(Canvas, null, createElement(Reach)),
    );
    Object.assign(shown.area(), {
      getBoundingClientRect: () => ({
        top: TABS,
        bottom: tall,
        left: 220,
        right: 1220,
        width: 1000,
        height: tall - TABS,
      }),
    });
    const before = shown.pan();
    pannedTo = before;
    const button = {
      getBoundingClientRect: () => ({
        top: 749,
        bottom: 785,
        left: 616,
        right: 824,
        width: 208,
        height: 36,
      }),
    };
    await act(async () => canvas!.reveal(button));
    // From 785 to 752, as Chromium has it.
    assert.equal(Math.round(before - shown.pan()), 33);
    await shown.done();
  });
});

test('the content is cut off while there is a held foot, and only then', async () => {
  tall = 560;
  content = 300;
  const { Canvas, CanvasFoot } = await import('../../renderer/toolkit/Canvas');
  const canvas = (feet: string[]) =>
    createElement(
      Canvas,
      null,
      'A page',
      ...feet.map((key) =>
        createElement('div', { key }, createElement(CanvasFoot, null, key)),
      ),
    );
  const shown = await drawn('/feet', canvas([]));
  const area = shown.area();
  const isCut = () => {
    // The same element throughout, or the page in it would start again.
    assert.equal(shown.area(), area);
    const cut = has(area, 'bottom-13');
    assert.equal(has(area, 'overflow-hidden'), cut);
    assert.equal(/\bmask-\[/.test(area.getAttribute('class')!), cut);
    assert.equal(has(area, 'inset-0'), !cut);
    if (!cut) assert.equal(area.hasAttribute('data-whole'), false);
    return cut;
  };
  assert.equal(isCut(), false);
  // Files added to an empty page bring its foot.
  await shown.draw(canvas(['one']));
  assert.equal(isCut(), true);
  // With two, the first to go leaves it.
  await shown.draw(canvas(['one', 'two']));
  await shown.draw(canvas(['two']));
  assert.equal(isCut(), true);
  // Starting over takes the last away.
  await shown.draw(canvas([]));
  assert.equal(isCut(), false);
  await shown.draw(canvas(['three']));
  assert.equal(isCut(), true);
  await shown.done();
});
