// SPDX-License-Identifier: GPL-3.0-or-later
// The whole window as the app draws it, tab bar and all, with three small
// tools of its own whose pages hand the tests what they were given: for what
// happens to the tabs as pages answer late and tabs are switched quickly.
// React works here as it does in the app, not under `act`, which would let
// everything come to rest between two clicks.
import { createRequire } from 'node:module';

import { createElement, useContext } from 'react';

import type { StartAfresh } from '../../renderer/freshPage';
import type { Tool } from '../../renderer/toolkit/types';
import type { PagePlace } from '../../renderer/tabState';
import type { Tab } from '../../renderer/components/tabs';
import { type ToolPageHere, page, quiet, view } from './toolPages';
import { type FakeElement, FakeEvent } from './fakeEventPage';

const require = createRequire(import.meta.filename);
const base = '/main_window';

/** What the window keeps while it is open, a reload of its page included. */
const storage = new Map<string, string>();
const address = {
  protocol: 'app:',
  host: 'offlane',
  origin: 'app://offlane',
  pathname: base,
  search: '',
  hash: '',
  get href() {
    return this.origin + this.pathname + this.search;
  },
};
const moveTo = (_state: unknown, _title: string, url?: unknown) => {
  if (url === undefined) return;
  const to = new URL(String(url), address.origin + address.pathname);
  address.pathname = to.pathname;
  address.search = to.search;
};
const sessionStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
};
Object.assign(view, {
  location: address,
  history: { state: null, pushState: moveTo, replaceState: moveTo },
  sessionStorage,
  usage: quiet(),
  account: quiet(),
});
Object.assign(page, { visibilityState: 'visible' });
Object.assign(globalThis, {
  sessionStorage,
  location: address,
  history: view.history,
});
Object.assign(Object.getPrototypeOf(page.createElement('i')), {
  animate: () => ({ finish() {}, cancel() {} }),
  getAnimations: () => [],
});

const toolOf = (id: string, name: string) =>
  ({
    id,
    name,
    group: 'video',
    icon: () => null,
    description: '',
    accepts: ['video'],
  }) as unknown as Tool;
const tools = [
  toolOf('trim', 'Trim'),
  toolOf('crop', 'Crop'),
  toolOf('mute', 'Mute'),
];

/** What a tab's page was given when it was last drawn. */
export type Given = {
  tabId: string;
  toolId: string;
  record: () => void;
  reset: () => void;
  startAfresh: StartAfresh;
  openSeeded: (path: string, values: Record<string, unknown>) => void;
  place: PagePlace;
  /** What the page keeps, as last drawn, and changing it. */
  note: string;
  setNote: (note: string) => void;
};
/** The newest given to each tool's page. */
export const given: Record<string, Given> = {};

const list = require('../../renderer/tools') as Record<string, unknown>;
Object.assign(list, {
  tools,
  toolGroups: [{ id: 'video', name: 'Video', icon: () => null, tools }],
  featuredTools: [],
  preloadPages() {},
  configOf: async () => null,
  pageOf: (tool: Tool) => real.get(tool.id) ?? ProbePage,
});

/** The app's own pages put beside the small ones, by tool. */
const real = new Map<string, unknown>();
export function withPage({ tool, Page }: ToolPageHere) {
  // Without the toolkits and the program it needs, which aren't here.
  tools.push({
    ...tool,
    icon: () => null,
    requires: [],
    needs: [],
    enabledBy: undefined,
  } as unknown as Tool);
  real.set(tool.id, Page);
}

const {
  OpenSeededContext,
  PlaceContext,
  TabContext,
  clearTabState,
  readTabValue,
  useTabState,
} =
  require('../../renderer/tabState') as typeof import('../../renderer/tabState');
const { StartAfreshContext } =
  require('../../renderer/freshPage') as typeof import('../../renderer/freshPage');
const { saveTabNow, useSession } =
  require('../../renderer/sessions') as typeof import('../../renderer/sessions');
const { App } =
  require('../../renderer/app/App') as typeof import('../../renderer/app/App');
const { createRoot } =
  require('react-dom/client') as typeof import('react-dom/client');

function ProbePage({ tool }: { tool: Tool }) {
  const session = useSession(tool.id, () => ({
    title: tool.name,
    summary: '',
    doing: 'Doing',
    done: 'Done',
  }));
  const [note, setNote] = useTabState('note', '');
  given[tool.id] = {
    note,
    setNote,
    tabId: useContext(TabContext),
    toolId: tool.id,
    record: session.record,
    reset: session.reset,
    startAfresh: useContext(StartAfreshContext)!,
    openSeeded: useContext(OpenSeededContext),
    place: useContext(PlaceContext),
  };
  return createElement('main', null, tool.name);
}

/** Lets everything started come to rest, transitions too. */
export const rest = async () => {
  for (let turn = 0; turn < 12; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
};
/** Lets React draw what a click changed, and nothing it can put off. */
export const drawn = async () => {
  for (let turn = 0; turn < 6; turn++) await Promise.resolve();
};

const saved = () =>
  JSON.parse(storage.get('tabs') ?? 'null') as {
    tabs: Tab[];
    activeId: string;
    closed: unknown[];
  };

/** The window, opened with these tabs, each on its first page unless it says
 *  another, with the first of them showing unless `activeId` does. */
export async function openWindow(
  tabs: { id: string; entries: string[]; index?: number }[],
  activeId = tabs[0]!.id,
) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  for (const name of Object.keys(given)) delete given[name];
  storage.set(
    'tabs',
    JSON.stringify({
      tabs: [
        { id: 'home', entries: ['/'], index: 0 },
        ...tabs.map((tab) => ({ index: 0, ...tab })),
      ],
      activeId,
      closed: [],
    }),
  );
  // Its address is the active tab's, as after a reload.
  const first = tabs.find(({ id }) => id === activeId)!;
  moveTo(null, '', base + first.entries[first.index ?? 0]);
  const box = page.createElement('div');
  page.body.appendChild(box);
  let root = createRoot(box as never);
  root.render(createElement(App));
  await rest();

  const strip = () =>
    box
      .querySelectorAll('[data-tab-id]')
      .filter((tab) => tab.querySelector('[role="tab"]'));
  const click = (target: FakeElement) =>
    target.dispatch(
      Object.assign(new FakeEvent('click', target, null), {
        button: 0,
        detail: 1,
      }),
    );
  return {
    box,
    /** Clicks the tab `id`, and lets nothing else happen. */
    select(id: string) {
      const tab = strip().find((one) => one.dataset.tabId === id);
      if (!tab) throw new Error(`No tab ${id}`);
      click(tab.querySelector('[role="tab"]')!);
    },
    /** Opens the menu of the tab `id`, which the test's menu answers. */
    menuOf(id: string) {
      const tab = strip().find((one) => one.dataset.tabId === id);
      if (!tab) throw new Error(`No tab ${id}`);
      const target = tab.querySelector('[role="tab"]')!;
      target.dispatch(new FakeEvent('contextmenu', target, null));
    },
    /** Clicks `target`, and lets what comes of it come to rest. */
    async press(target: FakeElement) {
      click(target);
      await rest();
    },
    /** Clicks the first link to `to`. */
    link(to: string) {
      const found = box.querySelector(`a[href="${base}${to}"]`);
      if (!found) throw new Error(`No link to ${to}`);
      click(found);
    },
    /** Presses ⌘ and the key `code`. */
    key(code: string, shiftKey = false) {
      view.dispatch(
        Object.assign(new FakeEvent('keydown', page.body, null), {
          code,
          metaKey: true,
          // Which of the two counts goes by the machine this runs on.
          ctrlKey: true,
          altKey: false,
          shiftKey,
          repeat: false,
        }),
      );
    },
    /** Each tab's pages and which it is on, as they were saved. */
    tabs: () =>
      Object.fromEntries(
        saved()
          .tabs.filter(({ id }) => id !== 'home')
          .map(({ id, entries, index }) => [
            id,
            entries.map((entry, at) => (at === index ? `>${entry}` : entry)),
          ]),
      ),
    active: () => saved().activeId,
    /** What is on the screen: the tab lit, the page, and the address. */
    shown: () => ({
      strip: strip().map((tab) => tab.dataset.tabId),
      lit:
        strip().find((tab) => tab.querySelector('[aria-selected="true"]'))
          ?.dataset.tabId ?? 'home',
      page: box.querySelector('main')?.textContent ?? '',
      address: address.pathname.slice(base.length) + address.search || '/',
    }),
    held: (id: string, path: string) =>
      (readTabValue(id, path, 'session') as string | null) ?? null,
    /** The window's page drawn again from what was saved, as a reload is. */
    async again() {
      root.unmount();
      await rest();
      root = createRoot(box as never);
      root.render(createElement(App));
      await rest();
    },
    async close() {
      root.unmount();
      await rest();
      page.body.removeChild(box);
      for (const { id } of saved().tabs) {
        // As the app does before it forgets one.
        saveTabNow(id);
        clearTabState(id);
      }
      await rest();
      storage.clear();
      Object.assign(address, { pathname: base, search: '' });
    },
  };
}
