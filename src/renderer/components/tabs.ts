import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { flushSync } from 'react-dom';

import { basename } from '../app/basename';
import {
  type PagePlace,
  clearTabPage,
  clearTabState,
  seedTab,
  snapshotTab,
} from '../tabState';
import { keepDrafts } from '../drafts';
import { saveAllNow, saveTabNow } from '../sessions';
import { tools } from '../tools';
import { pages } from './Sidebar';
import { isEmptyPage, reusableTab, tabHolding } from './tabWork';

/** A tab is its own browsing history: the pages it has visited and where it is. */
export type Tab = {
  id: string;
  entries: string[];
  index: number;
  /** Kept at the left as just its icon, like Home. */
  pinned?: boolean;
  /** Bumped to reload the tab, which starts its page afresh. */
  reloads?: number;
};

/** A closed tab and where it stood, so it can be put back. */
type ClosedTab = { tab: Tab; at: number };

type TabsState = {
  tabs: Tab[];
  activeId: string;
  /** Recently closed tabs, the latest last. */
  closed: ClosedTab[];
};

/** How many closed tabs are remembered for reopening, as in Chrome. */
const closedLimit = 25;

export const pathOf = (tab: Tab) => tab.entries[tab.index];

/** Whether the tab has a page to go back (-1) or forward (1) to. */
export const canStep = ({ entries, index }: Tab, delta: 1 | -1) =>
  entries[index + delta] !== undefined;

/** The pinned first tab. It always shows Home and cannot be closed. */
export const homeId = 'home';

const homeTab: Tab = { id: homeId, entries: ['/'], index: 0 };

/** Home, and any tab the user pinned: shown as icons, ahead of the others. */
export const isPinned = (tab: Tab) => tab.id === homeId || !!tab.pinned;

/** How many tabs lead the strip as pinned ones. */
const pinnedCount = (tabs: Tab[]) => tabs.filter(isPinned).length;

/**
 * Inserts `tab` just after the tab `afterId`, or at the end without one. An
 * unpinned tab never goes among the pinned ones.
 */
function insertAfter(tabs: Tab[], tab: Tab, afterId?: string) {
  const anchor = afterId ? tabs.findIndex((other) => other.id === afterId) : -1;
  const at = anchor < 0 ? tabs.length : Math.max(anchor + 1, pinnedCount(tabs));
  return [...tabs.slice(0, at), tab, ...tabs.slice(at)];
}

/** Forgets what a tab held, once its page has saved it to its session. */
function forget(id: string) {
  saveTabNow(id);
  clearTabState(id);
}

/**
 * Closes the given tabs and remembers them for reopening. If the active one
 * goes, the tab `fallbackId` is shown, or else the active tab's right-hand
 * neighbour, else its left one.
 */
function closeTabs(
  current: TabsState,
  shut: (tab: Tab) => boolean,
  fallbackId?: string,
): TabsState {
  const closing = (tab: Tab) => tab.id !== homeId && shut(tab);
  const tabs = current.tabs.filter((tab) => !closing(tab));
  // Right to left, so reopening them one by one puts each back in its place.
  const shutNow = current.tabs
    .map((tab, at) => ({ tab, at }))
    .filter(({ tab }) => closing(tab))
    .reverse();
  const closed = [...current.closed, ...shutNow].slice(-closedLimit);
  // A reopened tab gets a new id and starts afresh, so their pages' state goes.
  shutNow.forEach(({ tab }) => forget(tab.id));
  if (tabs.some((tab) => tab.id === current.activeId)) {
    return { tabs, activeId: current.activeId, closed };
  }
  if (fallbackId && tabs.some((tab) => tab.id === fallbackId)) {
    return { tabs, activeId: fallbackId, closed };
  }
  const at = current.tabs.findIndex((tab) => tab.id === current.activeId);
  const after = current.tabs.slice(at + 1).find((tab) => !closing(tab));
  return { tabs, activeId: (after ?? tabs[tabs.length - 1]).id, closed };
}

/**
 * A tab's page without its query: a tool page may carry the session it
 * shows, as /download-video?session_id=… (see sessions.ts).
 */
export const pagePath = (path: string) => path.split('?')[0];

/** The name and icon a tab shows for the page it is on. */
export function describe(entry: string) {
  const path = pagePath(entry);
  const tool = tools.find((candidate) => `/${candidate.id}` === path);
  if (tool) return { name: tool.name, icon: tool.icon };
  const page = pages.find((candidate) => candidate.to === path) ?? pages[0];
  return { name: page.name, icon: page.icon };
}

const isPage = (entry: string) => {
  const path = pagePath(entry);
  return (
    pages.some((page) => page.to === path) ||
    tools.some((tool) => `/${tool.id}` === path)
  );
};

/** Pages that are only ever open in one tab; going there again selects it. */
export const singlePages = ['/today', '/history', '/recordings', '/recipes'];

/** The tab already showing `path`, if it is a single-tab page. */
const singleTab = (tabs: Tab[], path: string) =>
  singlePages.includes(path)
    ? tabs.find((tab) => pathOf(tab) === path)
    : undefined;

/**
 * The tab already on `to` whose page is empty (see isEmptyPage), for a
 * tool opened again to go into rather than adding another; else null.
 */
const emptyTabAt = (current: TabsState, to: string) =>
  reusableTab(
    current.tabs.map((tab) => ({ id: tab.id, path: pathOf(tab) })),
    to,
    current.activeId,
    (id) => isEmptyPage(snapshotTab(id, pagePath(to))),
  );

/** The tab of `to`'s tool already holding just the files `values` adds,
 *  by their tokens (see tabHolding), or null. */
const tabHoldingAt = (
  current: TabsState,
  to: string,
  values: Record<string, unknown>,
) => {
  const items = Array.isArray(values.items) ? values.items : [];
  const tokens = items.flatMap((item: unknown) => {
    const token = (item as { token?: unknown } | null)?.token;
    return typeof token === 'string' ? [token] : [];
  });
  if (tokens.length === 0 || tokens.length !== items.length) return null;
  const page = pagePath(to);
  return tabHolding(
    current.tabs.map((tab) => ({ id: tab.id, path: pathOf(tab) })),
    page,
    tokens,
    current.activeId,
    (id) => snapshotTab(id, page).items,
  );
};

const createTab = (path: string): Tab => ({
  id: crypto.randomUUID(),
  entries: [path],
  index: 0,
});

// The tabs outlast a reload of the page, as a browser window's do, but not
// the window: session storage goes when it closes, so a launch starts afresh.
const savedKey = 'tabs';

const isTab = (tab: Partial<Tab> | undefined): tab is Tab =>
  typeof tab?.id === 'string' &&
  Array.isArray(tab.entries) &&
  tab.entries.length > 0 &&
  tab.entries.every((path) => path === '/' || isPage(path)) &&
  Number.isInteger(tab.index) &&
  tab.index! >= 0 &&
  tab.index! < tab.entries.length;

/** The tabs as they were before the page reloaded, if they were saved. */
function savedTabs(): TabsState | null {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(savedKey) ?? 'null',
    ) as Partial<TabsState> | null;
    const tabs = (saved?.tabs ?? []).filter(isTab);
    // Home always leads; without it, the save is not one of ours.
    if (!saved || tabs[0]?.id !== homeId) return null;
    const closed = (saved.closed ?? []).filter(
      (entry) => isTab(entry?.tab) && Number.isInteger(entry.at),
    );
    const activeId = tabs.some((tab) => tab.id === saved.activeId)
      ? saved.activeId!
      : homeId;
    return { tabs, activeId, closed };
  } catch {
    return null;
  }
}

function saveTabs(state: TabsState) {
  try {
    sessionStorage.setItem(savedKey, JSON.stringify(state));
  } catch {
    // Storage is unavailable; a reload will start from the page it is on.
  }
}

/**
 * The tabs with `to` opened: Home and a single-tab page selected where they
 * are, anything else in a new tab after all the others, or just after the
 * tab `afterId`. `background` leaves the current tab showing.
 */
function openIn(
  current: TabsState,
  to: string,
  background: boolean,
  afterId?: string,
): TabsState {
  if (to === '/') {
    return background ? current : { ...current, activeId: homeId };
  }
  const single = singleTab(current.tabs, to);
  if (single) {
    return background ? current : { ...current, activeId: single.id };
  }
  const tab = createTab(to);
  return {
    ...current,
    tabs: insertAfter(current.tabs, tab, afterId),
    activeId: background ? current.activeId : tab.id,
  };
}

/**
 * Where a link to `to` lands, followed in the tab `fromId`: Home lives only
 * in the pinned tab, so going there selects it, as going to a single-tab
 * page already open does; a page picked from the pinned tab opens in a new
 * tab; anything else goes in the tab itself, dropping its forward history.
 * From a tab that isn't showing, only that tab changes, if anything does:
 * no other tab is opened or shown.
 */
function follow(
  current: TabsState,
  to: string,
  fromId = current.activeId,
): TabsState {
  if (to !== '/' && !isPage(to)) return current;
  const single = singleTab(current.tabs, to);
  if (to === '/' || single || fromId === homeId) {
    if (fromId !== current.activeId) return current;
    if (to === '/') return { ...current, activeId: homeId };
    if (single) return { ...current, activeId: single.id };
    const tab = createTab(to);
    return { ...current, tabs: [...current.tabs, tab], activeId: tab.id };
  }
  return {
    ...current,
    tabs: current.tabs.map((tab) =>
      tab.id !== fromId || pathOf(tab) === to
        ? tab
        : {
            ...tab,
            entries: [...tab.entries.slice(0, tab.index + 1), to],
            index: tab.index + 1,
          },
    ),
  };
}

/** The window's address for a page. */
export const addressOf = (path: string) =>
  path === '/' ? basename : `${basename}${path}`;

/** The page such an address is for; Home for any other. */
export const pageAt = (address: string) =>
  address.startsWith(`${basename}/`) ? address.slice(basename.length) : '/';

/** A page of a tab: which tab, where in its history, and since which
 *  reload of it. */
type Place = { tabId: string; at: number; reloads: number; page: string };

/** The tab a page belongs to, while it is open, hasn't been reloaded since,
 *  and still has the page in its history; else undefined. */
const tabOf = (current: TabsState, { tabId, at, reloads, page }: Place) =>
  current.tabs.find(
    (tab) =>
      tab.id === tabId &&
      (tab.reloads ?? 0) === reloads &&
      tab.entries[at] !== undefined &&
      pagePath(tab.entries[at]) === page,
  );

/**
 * Which entry of its tab's history a page's address is: its own, unless the
 * tab has since visited the same page again. Its visits share one set of
 * values, so the one nearest to where the tab is now speaks for them all.
 */
function entryOf(tab: Tab, page: string) {
  const visits = tab.entries.flatMap((entry, index) =>
    pagePath(entry) === page ? [index] : [],
  );
  const away = (index: number) => Math.abs(index - tab.index);
  return visits.reduce((best, index) =>
    away(index) < away(best) ? index : best,
  );
}

/**
 * The open tabs and which one is showing. They are the one owner of what
 * page the app is on: a link, `go`, and a page changing its own address
 * each change the tabs, and the router's location (see TabsRouter) and the
 * window's address only follow. Each tab keeps a history of its own, which
 * one window's history cannot, so Back and Forward step through it.
 */
export function useTabs() {
  const [state, setState] = useState<TabsState>(() => {
    const saved = savedTabs();
    if (saved) return saved;
    const start = pageAt(window.location.pathname + window.location.search);
    if (start === '/' || !isPage(start)) {
      return { tabs: [homeTab], activeId: homeId, closed: [] };
    }
    const tab = createTab(start);
    return { tabs: [homeTab, tab], activeId: tab.id, closed: [] };
  });

  // The tabs as they are now, every change made so far included, drawn yet
  // or not: what is asked of them late is answered by these.
  const latest = useRef(state);
  const change = useCallback((next: (current: TabsState) => TabsState) => {
    latest.current = next(latest.current);
    setState(latest.current);
  }, []);

  // Draws what the page has been told and not yet drawn, so it is all there
  // to save before the page goes.
  const [, redraw] = useState(0);
  const drawNow = useCallback(
    () => flushSync(() => redraw((count) => count + 1)),
    [],
  );
  /** Has the page showing take what is typed in a field of it, and draws
   *  that, before another page is shown in its place. */
  const keepTyped = useCallback(() => {
    if (keepDrafts()) drawNow();
  }, [drawNow]);
  // The window is to close, and waits for this.
  useEffect(() => window.app.onSaveNow(() => saveAllNow(drawNow)), [drawNow]);

  useEffect(() => saveTabs(state), [state]);

  const active =
    state.tabs.find((tab) => tab.id === state.activeId) ?? state.tabs[0];
  const path = pathOf(active);

  // Replaced, as tab history lives in the tabs, not the window's.
  useEffect(() => {
    window.history.replaceState(null, '', addressOf(path));
  }, [path]);

  /** Opens a page, in the active tab or the one it belongs in (see `follow`). */
  const go = useCallback(
    (to: string) => {
      keepTyped();
      change((current) => follow(current, to));
    },
    [change, keepTyped],
  );

  // The page showing, for it to change its own tab by, now or later. Its
  // address may change under it, as its session starts: it is the same page.
  const { id: tabId, index: at, reloads = 0 } = active;
  const page = pagePath(path);
  const place = useMemo<PagePlace>(() => {
    const own: Place = { tabId, at, reloads, page };
    /** Its tab, while the page is the one the tab is on. */
    const ownTab = () => {
      const tab = tabOf(latest.current, own);
      return tab?.index === at ? tab : undefined;
    };
    return {
      open: () => tabOf(latest.current, own) !== undefined,
      showing: () =>
        ownTab() !== undefined && latest.current.activeId === tabId,
      inView: () => {
        const tab = tabOf(latest.current, own);
        return (
          tab !== undefined &&
          latest.current.activeId === tabId &&
          pagePath(pathOf(tab)) === page
        );
      },
      point: (to) => {
        const its = tabOf(latest.current, own);
        if (pagePath(to) !== page || !its) return false;
        const pointed = entryOf(its, page);
        change((current) => ({
          ...current,
          tabs: current.tabs.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  entries: tab.entries.map((entry, index) =>
                    index === pointed ? to : entry,
                  ),
                }
              : tab,
          ),
        }));
        return true;
      },
      go: (to, values) => {
        if (!ownTab()) return;
        if (latest.current.activeId === tabId) keepTyped();
        if (values) {
          clearTabPage(tabId, pagePath(to));
          seedTab(tabId, pagePath(to), values);
        }
        change((current) => follow(current, to, tabId));
      },
    };
  }, [tabId, at, reloads, page, change, keepTyped]);

  /** Moves back (-1) or forward (1) through the active tab's history. */
  const step = useCallback(
    (delta: number) => {
      keepTyped();
      change((current) => ({
        ...current,
        tabs: current.tabs.map((tab) =>
          tab.id === current.activeId
            ? {
                ...tab,
                index: Math.min(
                  Math.max(tab.index + delta, 0),
                  tab.entries.length - 1,
                ),
              }
            : tab,
        ),
      }));
    },
    [change, keepTyped],
  );

  /**
   * Adds a tab after all the others, or just after the tab `afterId`.
   * `background` leaves the current tab showing.
   */
  const open = useCallback(
    (to: string, background = false, afterId?: string) => {
      if (!background) keepTyped();
      change((current) => openIn(current, to, background, afterId));
    },
    [change, keepTyped],
  );

  /**
   * Opens a page holding `values` (by tab-state key), and shows it: a tool
   * with a file added, say. As History fills a session's tab, the page
   * finds them there when it is first shown. It goes into an empty tab of
   * the same tool if there is one (see emptyTabAt), else a new tab. With
   * `holding`, a tab of that tool that already holds just those files
   * (see tabHolding) is shown instead, as it is: a link that names the
   * same file again shouldn't add a tab each time.
   */
  const openSeeded = useCallback(
    (
      to: string,
      values: Record<string, unknown>,
      { holding = false }: { holding?: boolean } = {},
    ) => {
      if (!isPage(to)) return;
      keepTyped();
      const held = holding ? tabHoldingAt(latest.current, to, values) : null;
      if (held) {
        change((current) => ({ ...current, activeId: held }));
        return;
      }
      const reuse = emptyTabAt(latest.current, to);
      if (reuse) {
        // Filled afresh, and drawn again from the start (`reloads`), as its
        // page may be the one showing.
        clearTabPage(reuse, pagePath(to));
        seedTab(reuse, pagePath(to), values);
        change((current) => ({
          ...current,
          tabs: current.tabs.map((tab) =>
            tab.id === reuse
              ? { ...tab, reloads: (tab.reloads ?? 0) + 1 }
              : tab,
          ),
          activeId: reuse,
        }));
        return;
      }
      const tab = createTab(to);
      seedTab(tab.id, pagePath(to), values);
      change((current) => ({
        ...current,
        tabs: insertAfter(current.tabs, tab),
        activeId: tab.id,
      }));
    },
    [change, keepTyped],
  );

  /**
   * Opens a tool picked in the launcher: an empty tab already on it (see
   * emptyTabAt) is shown, else it opens as `open` does. "New tab" and ⌘T
   * always add one.
   */
  const openTool = useCallback(
    (to: string, background = false) => {
      if (!background) keepTyped();
      change((current) => {
        const reuse = emptyTabAt(current, to);
        if (!reuse) return openIn(current, to, background);
        return background ? current : { ...current, activeId: reuse };
      });
    },
    [change, keepTyped],
  );

  /** A copy of the tab, history and all, opened and shown just after it. */
  const duplicate = useCallback(
    (id: string) => {
      keepTyped();
      change((current) => {
        const source = current.tabs.find((tab) => tab.id === id);
        if (!source || source.id === homeId) return current;
        const copy: Tab = {
          id: crypto.randomUUID(),
          entries: source.entries,
          index: source.index,
        };
        return {
          ...current,
          tabs: insertAfter(current.tabs, copy, id),
          activeId: copy.id,
        };
      });
    },
    [change, keepTyped],
  );

  /**
   * Reloads the tab's page, as a browser's reload does: what it held in
   * memory goes, and it starts afresh, unless it was showing a saved
   * session, which is filled in again from History (see useRestoredSession).
   */
  const reload = useCallback(
    (id: string) => {
      keepTyped();
      drawNow();
      forget(id);
      change((current) => ({
        ...current,
        tabs: current.tabs.map((tab) =>
          tab.id === id ? { ...tab, reloads: (tab.reloads ?? 0) + 1 } : tab,
        ),
      }));
    },
    [change, drawNow, keepTyped],
  );

  /**
   * Pinning moves a tab to the end of the pinned ones; unpinning moves it to
   * just after them. Home is always pinned.
   */
  const togglePin = useCallback(
    (id: string) => {
      change((current) => {
        const tab = current.tabs.find((other) => other.id === id);
        if (!tab || tab.id === homeId) return current;
        const rest = current.tabs.filter((other) => other.id !== id);
        const moved = { ...tab, pinned: !tab.pinned };
        const at = pinnedCount(rest);
        return {
          ...current,
          tabs: [...rest.slice(0, at), moved, ...rest.slice(at)],
        };
      });
    },
    [change],
  );

  /**
   * Moves a tab to the place `to` in the strip. Home stays first, other
   * pinned tabs stay among the pinned ones, and the rest stay after them.
   */
  const move = useCallback(
    (id: string, to: number) => {
      change((current) => {
        const tab = current.tabs.find((other) => other.id === id);
        if (!tab || tab.id === homeId) return current;
        const rest = current.tabs.filter((other) => other.id !== id);
        const pinned = pinnedCount(rest);
        const [lowest, highest] = isPinned(tab)
          ? [1, pinned]
          : [pinned, rest.length];
        const at = Math.max(Math.min(to, highest), lowest);
        return {
          ...current,
          tabs: [...rest.slice(0, at), tab, ...rest.slice(at)],
        };
      });
    },
    [change],
  );

  /** Closes every tab but this one and the pinned ones, and shows this one. */
  const closeOthers = useCallback(
    (id: string) => {
      drawNow();
      change((current) =>
        // The tab may have gone while its menu was open.
        current.tabs.some((tab) => tab.id === id)
          ? closeTabs(current, (tab) => tab.id !== id && !isPinned(tab), id)
          : current,
      );
    },
    [change, drawNow],
  );

  /** Closes the unpinned tabs to the right of this one. */
  const closeToRight = useCallback(
    (id: string) => {
      drawNow();
      change((current) => {
        const at = current.tabs.findIndex((tab) => tab.id === id);
        if (at < 0) return current;
        const right = new Set(current.tabs.slice(at + 1).map((tab) => tab.id));
        return closeTabs(
          current,
          (tab) => right.has(tab.id) && !isPinned(tab),
          id,
        );
      });
    },
    [change, drawNow],
  );

  const select = useCallback(
    (id: string) => {
      keepTyped();
      change((current) =>
        current.tabs.some((tab) => tab.id === id)
          ? { ...current, activeId: id }
          : current,
      );
    },
    [change, keepTyped],
  );

  /**
   * Closing the active tab shows its right-hand neighbour, else the left one,
   * which is at worst the pinned Home tab. That tab cannot be closed.
   */
  const close = useCallback(
    (id: string) => {
      drawNow();
      change((current) => closeTabs(current, (tab) => tab.id === id));
    },
    [change, drawNow],
  );

  /**
   * Brings back the most recently closed tab, history and all, where it was,
   * and shows it. A pinned tab returns among the pinned ones, any other after
   * them.
   */
  const reopen = useCallback(() => {
    keepTyped();
    change((current) => {
      const last = current.closed[current.closed.length - 1];
      if (!last) return current;
      // A new id, so it is a new tab to the tab bar and its page starts afresh.
      const tab = { ...last.tab, id: crypto.randomUUID() };
      const pinned = pinnedCount(current.tabs);
      const at = Math.min(
        tab.pinned ? Math.min(last.at, pinned) : Math.max(last.at, pinned),
        current.tabs.length,
      );
      return {
        tabs: [...current.tabs.slice(0, at), tab, ...current.tabs.slice(at)],
        activeId: tab.id,
        closed: current.closed.slice(0, -1),
      };
    });
  }, [change, keepTyped]);

  return {
    tabs: state.tabs,
    activeId: active.id,
    /** The page of the active tab. */
    path,
    place,
    keepTyped,
    go,
    step,
    open,
    openSeeded,
    openTool,
    select,
    close,
    reopen,
    duplicate,
    reload,
    togglePin,
    move,
    closeOthers,
    closeToRight,
  };
}
