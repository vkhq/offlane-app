// SPDX-License-Identifier: GPL-3.0-or-later
// Every tool's page, drawn as the app draws it in a tab, into the small fake
// page: for a test that asks something of all of them. The bridges to main
// answer nothing, but for what a test gives them. Load it before anything
// else of the page's.
import { readdirSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import path from 'node:path';

import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { catalog } from 'offlane-core/shared';

import { offeredCatalog, withAppTools } from '../../renderer/tools/appTools';
import type { StandardToolPage } from '../../renderer/toolkit/standardTool';
import type { Tool } from '../../renderer/toolkit/types';
import {
  FakeDocument,
  FakeElement,
  FakeEvent,
  FakeNode,
} from './fakeEventPage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// nor are the fonts' styles.
const list = require.resolve('../../renderer/tools');
const none = new Module(list);
none.filename = list;
none.loaded = true;
none.exports = { tools: [] };
require.cache[list] = none;
require.extensions['.css'] = (module) => void (module.exports = {});

/** A bridge to main that says nothing: what listens is let go of when
 *  asked, and what asks waits. `given` answers in its place, by name. */
export function quiet(given: Record<string, unknown> = {}, name = ''): unknown {
  return new Proxy(() => {}, {
    get: (_, key) => {
      if (typeof key !== 'string' || key === 'then') return undefined;
      return Object.hasOwn(given, key) ? given[key] : quiet({}, key);
    },
    apply: () => {
      if (/^on[A-Z]/.test(name)) return () => {};
      return answers[name]?.() ?? new Promise<never>(() => {});
    },
  });
}

/** The window, which hears what its page doesn't stop. */
class FakeWindow extends FakeNode {
  [key: string]: unknown;
}

export const page = new FakeDocument();
export const view = new FakeWindow(0, '#window', page);
page.parentNode = view;
page.defaultView = view;
Object.assign(page, { fonts: { load: async () => [] }, oninput: null });

/** What the file menu, a native one, is answered with. */
export const menu = { choose: (_ids: string[]): string | null => null };
/** Every session saved, as History keeps it. */
export const saved: { id: string; state: Record<string, unknown> }[] = [];

/** What main answers with, by the name of what it is asked, where a test
 *  says so. */
export const answers: Record<string, () => Promise<unknown>> = {};

let tokens = 0;
Object.assign(view, {
  window: view,
  document: page,
  HTMLElement: FakeElement,
  HTMLIFrameElement: class {},
  HTMLVideoElement: class {},
  setTimeout,
  clearTimeout,
  innerWidth: 1400,
  innerHeight: 900,
  devicePixelRatio: 2,
  usage: {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  dispatchEvent() {},
  app: quiet({
    contextMenu: async (lines: ({ id: string } | null)[]) =>
      menu.choose(lines.flatMap((line) => (line ? [line.id] : []))),
  }),
  sessions: quiet({
    saveFile: async (file: File) => ({
      kind: 'saved-file',
      token: `dropped-${++tokens}`,
      name: file.name,
      size: file.size,
      type: file.type,
    }),
    preview: async () => ({ thumbnail: null, duration: null }),
    save: async (session: { id: string; state: string }) =>
      void saved.push({ id: session.id, state: JSON.parse(session.state) }),
  }),
});
view.media = quiet({ play: async () => ({ url: 'film:' }) });
for (const name of [
  'tools pdf downloader toolkits externalTools engines mac results',
  'engineDownloads recipes recordings recordScreen pageInput savesTo',
  'signatures cutWords launcher launcherSettings connectedApps speech',
].flatMap((names) => names.split(' '))) {
  view[name] ??= quiet();
}
Object.assign(FakeElement.prototype, {
  getBoundingClientRect: () => ({
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
  }),
  checkVisibility: () => true,
  toggleAttribute(this: FakeElement, name: string, on: boolean) {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
  },
  setPointerCapture() {},
  releasePointerCapture() {},
  hasPointerCapture: () => false,
  scrollIntoView() {},
  scrollTo() {},
  getContext: () => null,
  pause() {},
  load() {},
  offsetWidth: 0,
  offsetHeight: 0,
  clientWidth: 0,
});
// React sets an input's type on the element itself, as a page allows.
Object.defineProperty(FakeElement.prototype, 'type', {
  get(this: FakeElement) {
    return this.getAttribute('type') ?? '';
  },
  set(this: FakeElement, type: string) {
    this.setAttribute('type', type);
  },
});
class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, {
  window: view,
  document: page,
  HTMLElement: FakeElement,
  Element: FakeElement,
  HTMLVideoElement: view.HTMLVideoElement,
  Node: FakeNode,
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: Watcher,
  IntersectionObserver: Watcher,
  MutationObserver: Watcher,
  Image: class {},
  DOMMatrixReadOnly: class {
    m41 = 0;
    m42 = 0;
    a = 1;
  },
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
});

/** The page's modules, loaded once the fake page is there. */
export const tabState =
  require('../../renderer/tabState') as typeof import('../../renderer/tabState');
const { FreshPage } =
  require('../../renderer/freshPage') as typeof import('../../renderer/freshPage');
const { createRoot } =
  require('react-dom/client') as typeof import('react-dom/client');

const folder = path.join(import.meta.dirname, '../../tools');
const manifests = new Map(
  withAppTools(offeredCatalog(catalog)).map((entry) => [
    `${entry.group}/${entry.manifest.id}`,
    entry,
  ]),
);

/** Every tool with a page here, by its folder, and its page. */
export const toolPages = readdirSync(folder, {
  recursive: true,
  encoding: 'utf8',
})
  .filter((name) => /^[^/]+\/[^/]+\/page\.tsx$/.test(name))
  .sort()
  .map((name) => {
    const entry = manifests.get(path.dirname(name));
    if (!entry) throw new Error(`No tool in the catalogue for ${name}`);
    const { default: Page } = require(path.join(folder, name)) as {
      default: Partial<StandardToolPage> & StandardToolPage;
    };
    const tool = { ...entry.manifest, group: entry.group } as unknown as Tool;
    return { tool, Page, config: Page.config ?? undefined };
  });
export type ToolPageHere = (typeof toolPages)[number];

/** Lets what was started come to rest: promises, frames and draws. */
export const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 4; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  });

/** Draws `Page` for `tool` in the tab `tabId`, holding `values`. */
export async function open(
  { tool, Page }: ToolPageHere,
  tabId: string,
  values: Record<string, unknown> = {},
) {
  const pathname = `/${tool.id}`;
  tabState.seedTab(tabId, pathname, values);
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [pathname] },
        createElement(tabState.TabProvider, {
          id: tabId,
          children: createElement(
            FreshPage,
            null,
            createElement(Page as never, { tool }),
          ),
        }),
      ),
    ),
  );
  await settle();
  return {
    box,
    /** Everything the page keeps with its tab. */
    kept: () => tabState.snapshotTab(tabId, pathname),
    write: (key: string, value: unknown) =>
      tabState.writeTabValue(tabId, pathname, key, value),
    read: (key: string) => tabState.readTabValue(tabId, pathname, key),
    /** Takes the page away, as another tab shown does; `open` with the same
     *  tab, and no values, comes back to it. */
    leave: async () => {
      await act(async () => root.unmount());
      page.body.removeChild(box);
    },
    close: async () => {
      await act(async () => root.unmount());
      if (box.parentNode) page.body.removeChild(box);
      tabState.clearTabState(tabId);
    },
  };
}

/** Fires `type` at `target`, with `more` of the event's own. */
export async function fire(
  target: FakeNode,
  type: string,
  more: Record<string, unknown> = {},
) {
  const event = Object.assign(new FakeEvent(type, target, null), more);
  await act(async () => target.dispatch(event));
  await settle();
  return event;
}

/** The buttons under `box` with these words, or this name. */
export const buttons = (box: FakeElement, words: string | RegExp) =>
  box
    .querySelectorAll('button')
    .filter((button) =>
      [button.textContent, button.getAttribute('aria-label') ?? ''].some(
        (said) =>
          typeof words === 'string' ? said === words : words.test(said),
      ),
    );

/** Presses `button` with the focus on it, as a click does. */
export async function press(button: FakeElement) {
  button.focus();
  return fire(button, 'click', { button: 0, detail: 1 });
}

/** Loads what an editor plays under `box`, `seconds` long; none, if it
 *  plays nothing. */
export async function loadFilm(box: FakeElement, seconds: number) {
  const [film] = [
    ...box.querySelectorAll('video'),
    ...box.querySelectorAll('audio'),
  ];
  if (!film) return null;
  Object.assign(film, { duration: seconds, currentTime: 0, paused: true });
  await fire(film, 'loadedmetadata');
  return film;
}
