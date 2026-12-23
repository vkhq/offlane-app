// SPDX-License-Identifier: GPL-3.0-or-later
// Batch Rename's button is in view in any window, before anything is
// scrolled, with any number of files and in every mode: its list's foot is
// held above the zoom buttons, and what takes the focus stays clear of it.
//
// There is no browser here, so the real list is drawn on the real canvas in
// a small fake page, whose sizes are those Chromium gives them.
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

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
/** The strip the zoom buttons float in, and the fade above it. */
const STRIP = 52;
const FADE = 24;
/** From the content's top to the list's card, and to its rows by mode. */
const CARD = 122;
const ROWS = { 'Replace Text': 241, 'Add Text': 215, Format: 251 };
const FOOT = 57;
/** From the button's foot to that of what holds it. */
const UNDER = 10;

type Mode = keyof typeof ROWS;

let page: FakeDocument;
let tall = 560;
let mode: Mode = 'Format';
/** How far down the canvas is drawn, as a glide would have it now. */
let pannedTo = 0;
let undo = () => {};

const has = (element: FakeElement, name: string) =>
  (element.getAttribute('class') ?? '').split(' ').includes(name);
const isFoot = (element: FakeElement) =>
  has(element, 'rounded-b-[inherit]') && has(element, 'z-10');
/** How tall the rows are drawn, as the list itself sets it. */
const rowsHeight = () => {
  const box = page.body
    .querySelectorAll('div')
    .find((one) => has(one, 'overscroll-contain'));
  return Number.parseFloat(box?.style.height ?? '0');
};
const footTop = () => ROWS[mode] + rowsHeight();

/** Where an element is and how large, as the browser would lay it out. */
const sizes: Record<string, (this: FakeElement) => unknown> = {
  clientWidth() {
    return 720;
  },
  clientHeight() {
    if (has(this, 'flow-canvas')) return tall - TABS;
    return has(this, 'bottom-13') ? tall - TABS - STRIP : 0;
  },
  offsetWidth() {
    return 624;
  },
  offsetHeight() {
    return isFoot(this) ? FOOT : has(this, 'w-max') ? footTop() + FOOT : 0;
  },
  offsetTop() {
    return isFoot(this) ? footTop() : has(this, 'shadow-card') ? CARD : 0;
  },
  offsetParent() {
    let at = this.parentNode;
    while (at instanceof FakeElement && !has(at, 'w-max')) at = at.parentNode;
    return at;
  },
  parentElement() {
    return this.parentNode;
  },
};

beforeEach(() => {
  page = new FakeDocument();
  const view = {
    document: page,
    usage: {},
    app: { setCanvasShown() {} },
    tools: { renameInfo: () => new Promise(() => {}) },
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    get innerHeight() {
      return tall;
    },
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

/** Batch Rename's list of `count` files on its canvas, not scrolled: with its
 *  title as far down as it goes, as files added to an empty page leave it. */
async function drawn(count: number) {
  const { Canvas, useCanvas } = await import('../../renderer/toolkit/Canvas');
  const { RenameList } =
    await import('../../tools/files/batch-rename/RenameList');
  const { options } =
    await import('offlane-core/tools/files/batch-rename/options');
  const { defaultValues } = await import('offlane-core/shared/tools');
  const items = Array.from({ length: count }, (_, at) => ({
    kind: 'saved-file',
    token: `file-${at}`,
    name: `IMG_${at}.HEIC`,
    size: 1,
    type: '',
  }));
  let canvas: ReturnType<typeof useCanvas> = null;
  const Reach = () => {
    canvas = useCanvas();
    return null;
  };
  const { seedTab } = await import('../../renderer/tabState');
  seedTab('', '/batch-rename', { camera: { x: 0, y: tall, z: 1 } });
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/batch-rename'] },
        createElement(Canvas, {
          children: [
            createElement(Reach, { key: 'reach' }),
            createElement(RenameList, {
              key: 'list',
              items: items as never,
              onItemsChange() {},
              options,
              values: { ...defaultValues(options), mode },
              onChange() {},
              locked: false,
              held: null,
              busy: false,
              onRun() {},
              onHeld() {},
              shortcut: '⌘↵',
              onShown() {},
            }),
          ],
        }),
      ),
    ),
  );
  const all = box.querySelectorAll('div');
  const area = all.find((one) => has(one, 'bottom-13'))!;
  const lens = all.find((one) => has(one, 'origin-top-left'))!;
  const foot = all.find(isFoot)!;
  const button = box.querySelector('[data-run-button]')!;
  /** How far down something is moved by its style. */
  const down = (element: FakeElement) =>
    Number(
      /translate(?:Y)?\((?:[-\d.]+px, )?([-\d.]+)px\)/.exec(
        element.style.transform ?? '',
      )?.[1] ?? 0,
    );
  return {
    foot,
    button,
    canvas: canvas!,
    pan: () => down(lens),
    shift: () => down(foot),
    fades: () => !area.hasAttribute('data-whole'),
    /** Where the button ends, in the window. */
    ends: () => TABS + down(lens) + footTop() + down(foot) + FOOT - UNDER,
    done: () => act(async () => root.unmount()),
  };
}

describe('Batch Rename’s button', () => {
  for (tall of [560, 600, 700, 800, 1000]) {
    const height = tall;
    test(`is in view in a window ${height} high`, async () => {
      tall = height;
      for (const count of [3, 14, 30]) {
        for (mode of Object.keys(ROWS) as Mode[]) {
          const shown = await drawn(count);
          assert.ok(shown.foot.contains(shown.button));
          const strip = tall - STRIP;
          const ends = shown.ends();
          const what = `${mode}, ${count} files: ends at ${ends}`;
          assert.ok(ends <= strip - UNDER + 0.01, what);
          assert.ok(!shown.fades() || ends <= strip - FADE, what);
          await shown.done();
        }
      }
    });
  }

  test('stays in its place where everything fits', async () => {
    tall = 1000;
    mode = 'Format';
    const shown = await drawn(3);
    assert.equal(shown.shift(), 0);
    assert.equal(shown.foot.hasAttribute('data-held'), false);
    assert.equal(shown.fades(), true);
    await shown.done();
  });
});

test('what is behind the foot comes clear of it, and the foot’s own stays', async () => {
  tall = 560;
  mode = 'Format';
  const shown = await drawn(14);
  assert.ok(shown.foot.hasAttribute('data-held'));
  const end = tall - STRIP;
  const boxed = (top: number, bottom: number) => () => ({
    top,
    bottom,
    left: 268,
    right: 892,
    width: 624,
    height: bottom - top,
  });
  const area = page.body
    .querySelectorAll('div')
    .find((one) => has(one, 'bottom-13'))!;
  Object.assign(area, {
    getBoundingClientRect: () => ({
      ...boxed(TABS, end)(),
      left: 220,
      right: 940,
      width: 720,
    }),
  });
  Object.assign(shown.foot, { getBoundingClientRect: boxed(end - FOOT, end) });
  const before = shown.pan();
  pannedTo = before;
  // The button, in the foot, is in view wherever the canvas goes.
  Object.assign(shown.button, { getBoundingClientRect: boxed(462, 498) });
  await act(async () => shown.canvas.reveal(shown.button as never));
  assert.equal(shown.pan(), before);
  // A row drawn behind it comes up, to 48 above it.
  const row = page.body.querySelectorAll('[data-row]')[3]!;
  Object.assign(row, { getBoundingClientRect: boxed(460, 496) });
  await act(async () => shown.canvas.reveal(row as never));
  assert.equal(Math.round(before - shown.pan()), 496 - (end - FOOT - 48));
  await shown.done();
});
