import {
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Route, Routes, useParams } from 'react-router-dom';

import { basename } from '../app/basename';
import {
  OpenSessionContext,
  sessionUrl,
  useSessionRoute,
  useSessions,
} from '../sessions';
import { FreshPage } from '../freshPage';
import { watchFocus } from '../toolkit/spaceKey';
import { OpenSeededContext, PlaceContext, TabProvider } from '../tabState';
import { pageOf, preloadPages, tools } from '../tools';
import { HistoryPage } from './HistoryPage';
import { RecipesRoute } from '../recipes/route';
import { playFromSoon } from '../recordings/moments';
import { RecordingsPage } from '../recordings/RecordingsPage';
import { TodayPage } from '../today/TodayPage';
import { HomePage } from './HomePage';
import {
  openSettings,
  openSettingsPath,
  settingsPath,
  useSettingsModal,
} from '../settingsModal';
import { askedVia, linkVia, pageShown, toolOpened } from '../usage/track';
import { SettingsModal } from './SettingsModal';
import { DownloadSheetHost } from '../engines/DownloadSheet';
import { LanguageSheetHost } from '../engines/LanguageSheet';
import {
  type BusyRun,
  stopRuns,
  useBusyTabs,
  useUnsavedTabs,
} from '../busyTabs';
import { useFinishedTabs, useTabNames } from '../tabNames';
import { StopRunsDialog } from './StopRunsDialog';
import { CoreAwayBar } from './CoreAwayBar';
import { PageBoundary } from './PageBoundary';
import { hasModifier } from './keys';
import { QuickSearch } from './QuickSearch';
import { useOpenLauncher } from './useOpenLauncher';
import { Sidebar } from './Sidebar';
import { TabBar } from './TabBar';
import { reusesHoldingTab } from './tabWork';
import { ToolkitGate, ToolkitSplash } from './Toolkits';
import { FolderSteps, useFolderKnown } from '../settings/folder/FolderSteps';
import { SettingsFolderSteps } from '../settings/folder/SettingsSteps';
import { firstStep } from '../settings/folder/steps';
import { ExternalGate } from './ExternalTools';
import { UnknownTool } from './UnknownTool';
import { isToolOn, useExternalTools } from '../externalTools';
import { sharing } from '../settings/privacy/useSharing';
import { AskStep } from '../usage/AskCard';
import { useMissingToolkits, useToolkits } from '../toolkits';
import {
  type Tab,
  canStep,
  homeId,
  isPinned,
  pathOf,
  singlePages,
  type useTabs,
} from './tabs';

type Shortcuts = Record<
  | 'back'
  | 'forward'
  | 'sidebar'
  | 'search'
  | 'newTab'
  | 'closeTab'
  | 'reopenTab'
  | 'history'
  | 'settings'
  | 'home',
  () => void
>;

/** Where quick search opens its pick: the current tab, or a new one. */
type SearchMode = 'current' | 'new-tab';

/**
 * App-wide keyboard shortcuts: Cmd+[ goes back and Cmd+] goes forward, as in a
 * browser, Cmd+\ shows or hides the rail, Cmd+P opens quick search, and
 * Cmd+T opens it to pick a page for a new tab. Cmd+W closes the current tab,
 * or the app when only the pinned Home tab is left, and Cmd+Shift+T reopens
 * the last tab closed. Cmd+Y shows History, in its tab if one is open, else
 * in a new one, as in Chrome; Cmd+, opens Settings, as in any Mac app. Cmd+H
 * shows Home, in place of the macOS Hide shortcut.
 */
function useShortcuts(shortcuts: Shortcuts) {
  // Always the latest handlers, so the listener is attached only once.
  const latest = useRef(shortcuts);
  latest.current = shortcuts;

  useEffect(() => {
    // `code` is the physical key, so these work on any keyboard layout.
    const keys: Record<string, keyof Shortcuts> = {
      BracketLeft: 'back',
      BracketRight: 'forward',
      Backslash: 'sidebar',
      KeyP: 'search',
      KeyT: 'newTab',
      KeyW: 'closeTab',
      KeyY: 'history',
      Comma: 'settings',
      KeyH: 'home',
    };
    const shiftKeys: Record<string, keyof Shortcuts> = {
      KeyT: 'reopenTab',
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!hasModifier(event) || event.altKey) return;
      const shortcut = (event.shiftKey ? shiftKeys : keys)[event.code];
      if (!shortcut) return;
      event.preventDefault();
      // Holding the keys down should not flip the sidebar back and forth.
      if (!event.repeat) latest.current[shortcut]();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

/**
 * Cmd+Click on an in-app link opens its page in a new background tab, as in a
 * browser, and a link to Settings opens its modal. Any other plain click is
 * the link's own, and changes the tabs (see TabsRouter).
 */
function useLinkClicks(open: (path: string, background: boolean) => void) {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const href = (event.target as Element)
        .closest?.('a[href]')
        ?.getAttribute('href');
      if (href !== basename && !href?.startsWith(`${basename}/`)) return;
      const path = href.slice(basename.length) || '/';
      const settings =
        path === settingsPath || path.startsWith(`${settingsPath}/`);
      if (!settings && !hasModifier(event)) return;
      // Handled here, before the link or the browser can act on it.
      event.preventDefault();
      event.stopPropagation();
      // Settings is a modal, not a page, so its links never open a tab.
      if (!openSettingsPath(path)) open(path, true);
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, [open]);
}

/**
 * Counts a tool opened by one of the window's own links, for anonymous
 * usage data: a click, ⌘Click or ↵ on a link to a tool's page, in a part of
 * the window that says which it is (Home, the sidebar). Only the tool's id
 * and that part are reported.
 */
function useToolLinkReports() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const link = (event.target as Element).closest?.('a[href]');
      const href = link?.getAttribute('href');
      if (!link || !href?.startsWith(`${basename}/`)) return;
      const via = linkVia(
        link.closest('[data-opens-via]')?.getAttribute('data-opens-via'),
      );
      if (via) toolOpened(href.slice(basename.length), via);
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);
}

/**
 * A tab's right-click menu, laid out like Chrome's: the same items in the same
 * order, less the ones for features this app does not have.
 */
function tabMenu(tabs: Tab[], id: string): MenuLine[] {
  const at = tabs.findIndex((tab) => tab.id === id);
  const tab = tabs[at];
  const home = id === homeId;
  const closable = (other: Tab) => other.id !== id && !isPinned(other);
  return [
    { id: 'new-right', label: 'New tab to the right' },
    null,
    { id: 'reload', label: 'Reload' },
    { id: 'duplicate', label: 'Duplicate', enabled: !home },
    { id: 'pin', label: isPinned(tab) ? 'Unpin' : 'Pin', enabled: !home },
    null,
    { id: 'close', label: 'Close', enabled: !home },
    {
      id: 'close-others',
      label: 'Close other tabs',
      enabled: tabs.some(closable),
    },
    {
      id: 'close-right',
      label: 'Close tabs to the right',
      enabled: tabs.slice(at + 1).some(closable),
    },
  ];
}

/** Shows Home in place of a page that isn't there, unless the person has
 *  gone to another tab by then. */
function GoHome() {
  const place = useContext(PlaceContext);
  useEffect(() => place.go('/'), [place]);
  return null;
}

/**
 * A tool's page, at `/<tool id>`. Each tool's page is loaded the first time
 * it is opened; until then the page area stays blank.
 */
function ToolRoute() {
  const { toolId } = useParams();
  const tool = tools.find((candidate) => candidate.id === toolId);
  // The page shows the session its address names, filled in from History
  // first when the tab doesn't hold it (see useSessionRoute).
  const ready = useSessionRoute();
  // A toolkit it needs that isn't installed takes the page's place, with a
  // way to install it; null while the toolkits' state is still loading.
  const missing = useMissingToolkits(tool);
  // A tool that runs a program the person installs stays off until they
  // turn it on (see externalTools); null while that is still loading.
  const external = useExternalTools();
  // A tool this app doesn't have says so, rather than sending what was
  // opened in it to Home without a word.
  if (!tool) return <UnknownTool />;
  if (!ready || !missing) return null;
  if (tool.enabledBy) {
    if (!external) return null;
    if (!isToolOn(tool, external)) {
      const { found } = external.ytdlp;
      // Still looking: wait, rather than send the page away too soon.
      if (!found && external.scanning) return null;
      // Without the program the tool doesn't exist here: off to Home.
      if (!found) return <GoHome />;
      return <ExternalGate tool={tool} found={found} />;
    }
  }
  if (missing.length > 0) return <ToolkitGate tool={tool} missing={missing} />;
  const Page = pageOf(tool);
  return (
    <Suspense fallback={null}>
      <FreshPage key={tool.id}>
        <Page tool={tool} />
      </FreshPage>
    </Suspense>
  );
}

/** Which first-launch screen to show: the Offlane folder's, then the
 *  toolkits', until it is closed. */
function useToolkitSplash() {
  const toolkits = useToolkits();
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  // A new install is asked for its folder first. Once those screens are
  // over, chosen or left for later, the toolkits follow.
  const [folder] = useFolderKnown();
  const [folderAsked, setFolderAsked] = useState(false);
  const step = folderAsked ? 'toolkits' : firstStep(onboarded, folder);
  useEffect(() => {
    void window.downloader
      .getSettings()
      .then((settings) => setOnboarded(settings.toolkitsOnboarded));
  }, []);
  // The question about usage data waits its turn: a new install is asked
  // in a step of its own once this screen closes, any other on Home.
  useEffect(() => {
    if (onboarded !== null) sharing.launched(!onboarded);
  }, [onboarded]);
  const done = () => {
    setOnboarded(true);
    void window.downloader.updateSettings({ toolkitsOnboarded: true });
    sharing.toolkitsChosen();
  };
  // Shown until it has been closed once (and again after Settings › Storage
  // erases everything), whether or not anything is left to download: a
  // development checkout's vendor/ toolkits, say, already count as there.
  // Waits for the toolkits' state, so it never opens empty.
  return {
    folder: step === 'folder',
    folderDone: () => setFolderAsked(true),
    show: onboarded === false && step === 'toolkits' && toolkits !== null,
    done,
  };
}

/** The window: the sidebar, the tab bar and the active tab's page. */
export function AppShell({ tabbed }: { tabbed: ReturnType<typeof useTabs> }) {
  // The rail starts shown; Cmd+\ or the tab bar's toggle hides it. Its
  // floating tool panel starts hidden, and hovering or clicking a tool group
  // in the rail shows it.
  const [railShown, setRailShown] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState<SearchMode | null>(null);
  const {
    tabs,
    activeId,
    place,
    keepTyped,
    go,
    step,
    open,
    openSeeded,
    openTool,
    select,
    close: closeNow,
    reopen,
    duplicate,
    reload,
    togglePin,
    move,
    closeOthers: closeOthersNow,
    closeToRight: closeToRightNow,
  } = tabbed;
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const sessionList = useSessions();
  const splash = useToolkitSplash();

  // Tabs whose tool is at work (downloading, compressing), any tool alike:
  // their tab shows how it is going, and closing one asks first, as it
  // stops the work.
  const busy = useBusyTabs(tabs);
  // Tabs holding changes not yet saved (a PDF's pages put in order) ask
  // before closing too, as closing loses them.
  const unsaved = useUnsavedTabs(tabs);
  // Tabs named after their file, and a dot on one whose run ended while
  // another tab was in front, until it is shown.
  const names = useTabNames(tabs);
  const dots = useFinishedTabs(tabs, activeId, busy);
  /** Closing tabs that are at work or hold changes, once confirmed. */
  const [stopping, setStopping] = useState<{
    runs: BusyRun[];
    tabs: number;
    unsaved: string[];
    close: () => void;
  } | null>(null);
  /** Closes the tabs `ids` at once, or asks first, once, if any is at work
   *  or holds changes not yet saved. */
  const closeOrAsk = (ids: string[], close: () => void) => {
    const working = ids.flatMap((id) => busy.get(id) ?? []);
    const changed = ids.flatMap((id) => unsaved.get(id) ?? []);
    const asking = ids.filter((id) => busy.has(id) || unsaved.has(id));
    if (asking.length === 0) close();
    else {
      setStopping({
        runs: working.flatMap((work) => work.runs),
        tabs: asking.length,
        unsaved: changed,
        close,
      });
    }
  };
  const latestAsk = useRef(closeOrAsk);
  latestAsk.current = closeOrAsk;
  /** The same, once what is typed in a field is taken: that may be a
   *  change to ask about too, known when it has been drawn. */
  const guard = (ids: string[], close: () => void) => {
    keepTyped();
    latestAsk.current(ids, close);
  };
  const close = (id: string) => guard([id], () => closeNow(id));
  const unpinned = (list: Tab[]) =>
    list.filter((tab) => !isPinned(tab)).map((tab) => tab.id);
  const closeOthers = (id: string) =>
    guard(unpinned(tabs.filter((tab) => tab.id !== id)), () =>
      closeOthersNow(id),
    );
  const closeToRight = (id: string) =>
    guard(
      unpinned(tabs.slice(tabs.findIndex((tab) => tab.id === id) + 1)),
      () => closeToRightNow(id),
    );

  /**
   * Opens a saved session (from History) as it was: the tab already showing
   * it, else a new tab at its address, which fills itself in from it (see
   * useSessionRoute).
   */
  const openSession = useCallback(
    (id: string) => {
      const session = sessionList.find((candidate) => candidate.id === id);
      if (!session || !tools.some((tool) => tool.id === session.toolId)) {
        return;
      }
      const url = sessionUrl(session.toolId, id);
      toolOpened(url, 'history');
      const showing = tabs.find((tab) => pathOf(tab) === url);
      if (showing) select(showing.id);
      else open(url);
    },
    [sessionList, tabs, select, open],
  );
  // What a page opens in another tab, it opens only while it is the page
  // showing: an answer that comes once the person has gone elsewhere never
  // takes them away from there.
  const openSeededHere = useCallback<typeof openSeeded>(
    (...given) => {
      if (place.showing()) openSeeded(...given);
    },
    [place, openSeeded],
  );
  const openSessionHere = useCallback(
    (id: string) => {
      if (place.showing()) openSession(id);
    },
    [place, openSession],
  );
  // Tool pages load on first use; this fetches them while the app is idle.
  useEffect(preloadPages, []);
  // Whether Space is a tab's or the film's goes by how the tab was reached.
  useEffect(() => watchFocus(window), []);
  // A page picked in the launcher: Settings opens its modal; anything else
  // opens as a link does (a tool in a new tab, History in its own tab, Home
  // on the pinned tab). One picked for a file or a link opens with it added,
  // and one picked to start does so as it first shows. A route the tabs
  // don't know is ignored. A tool goes into an empty tab of it, if there
  // is one, rather than adding another (see tabWork.ts).
  useEffect(
    () =>
      window.app.onOpen(
        ({
          path,
          background,
          items,
          values,
          link,
          start,
          from,
          via,
          moment,
        }) => {
          if (openSettingsPath(path)) return;
          // A passage found by Search Recordings: its recording opens in
          // the Recordings Library, or the run that transcribed its file in
          // the tab History opens it in, and plays from that moment.
          if (moment) {
            playFromSoon(moment);
            if ('recording' in moment) {
              openSeeded('/recordings', { opened: moment.recording });
              return;
            }
            const session = sessionList.find(
              ({ meta }) =>
                meta.jobs !== undefined && Object.hasOwn(meta.jobs, moment.job),
            );
            if (session) openSession(session.id);
            else open('/history');
            return;
          }
          // Counted as opened from the launcher or by a link, as main says.
          const asked = askedVia(via);
          if (asked) toolOpened(path, asked);
          // A tool opened from another app offers to go back to it once
          // it has run (not kept with History's sessions).
          const back =
            from !== undefined && tools.some(({ id }) => path === `/${id}`)
              ? { 'view:handBack': from }
              : null;
          // With the values main worked out for them (a choice picked in
          // the launcher), checked there against the tool's options.
          if (items) {
            // A link that names files a tab of the tool already holds
            // shows that tab, rather than adding one each time; not one
            // that offers to go back to another app, which that tab
            // wouldn't.
            openSeeded(
              path,
              {
                items,
                opened: true,
                ...(values && { values }),
                ...back,
              },
              { holding: reusesHoldingTab(via, !!values, back !== null) },
            );
          } else if (link) {
            openSeeded(path, { link, ...(start && { start }), ...back });
          } else if (back && !background) openSeeded(path, back);
          else openTool(path, background === true);
        },
      ),
    [openTool, openSeeded, openSession, sessionList, open],
  );
  // The tab "New tab to the right" was picked on, so the new tab lands there.
  const newTabAfter = useRef<string | undefined>(undefined);

  // Hiding the rail takes its tool panel with it.
  const toggleRail = () => {
    setSidebarOpen(false);
    setRailShown((shown) => !shown);
  };
  // Pressing a mode's shortcut again closes it; the other one switches mode.
  const toggleSearch = (mode: SearchMode) => {
    newTabAfter.current = undefined;
    setSearch((current) => (current === mode ? null : mode));
  };

  const showTabMenu = async (id: string) => {
    // Only the desktop app has native menus; a plain browser has no bridge.
    const choice = await window.app?.contextMenu(tabMenu(tabs, id));
    if (choice === 'new-right') {
      newTabAfter.current = id;
      setSearch('new-tab');
    } else if (choice === 'reload') reload(id);
    else if (choice === 'duplicate') duplicate(id);
    else if (choice === 'pin') togglePin(id);
    else if (choice === 'close') close(id);
    else if (choice === 'close-others') closeOthers(id);
    else if (choice === 'close-right') closeToRight(id);
  };

  useLinkClicks(open);
  useToolLinkReports();
  // The screen showing, for anonymous usage data: Settings while its modal
  // is open, else the active tab's page. Reported when it changes, and not
  // while the window is hidden; see `pageViews`.
  const settings = useSettingsModal();
  const screen = !settings.open
    ? pathOf(active)
    : settings.group
      ? `${settingsPath}/${settings.group}`
      : settingsPath;
  useEffect(() => {
    const say = () => pageShown(screen, document.visibilityState === 'visible');
    say();
    document.addEventListener('visibilitychange', say);
    return () => document.removeEventListener('visibilitychange', say);
  }, [screen]);
  useOpenLauncher({ id: active.id, path: pathOf(active) });
  useShortcuts({
    back: () => step(-1),
    forward: () => step(1),
    sidebar: toggleRail,
    search: () => toggleSearch('current'),
    newTab: () => toggleSearch('new-tab'),
    // The pinned Home tab never closes; on its own, it closes the app.
    closeTab: () => {
      if (activeId !== homeId) close(activeId);
      else if (tabs.length === 1) window.app.quit();
    },
    reopenTab: reopen,
    // History is a single-tab page, so this selects its tab if it has one.
    history: () => open('/history'),
    // Settings is a modal over whatever is showing.
    settings: () => openSettings(),
    // Home lives only in the pinned tab, so this selects it.
    home: () => go('/'),
  });

  return (
    // The sidebar runs down the window's left side, with the tab bar and the
    // page beside it, or they fill the window when it is hidden. The tool
    // panel floats over the page, so it never moves it.
    <div className="relative flex h-full text-ink">
      {/* Behind the translucent sidebar and the tab bar: the sidebar's wash,
          then the tab bar's colours fading down from the top to the middle.
          It spans the whole window, so the sidebar and the tab bar are one
          surface; the page covers the rest. The wash stays clear on macOS,
          where the window's own material shows instead. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="sidebar-gradient absolute inset-0" />
        <div className="sidebar-glow absolute inset-x-0 top-0 h-1/2" />
      </div>
      <Sidebar
        shown={railShown}
        onHide={toggleRail}
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        onSearch={() => setSearch('current')}
        onNew={() => toggleSearch('new-tab')}
        onStep={step}
        canBack={canStep(active, -1)}
        canForward={canStep(active, 1)}
      />

      {/* Raised over the sidebar, so the page card's shadow falls on it; the
          sidebar's tool panel floats above it in turn. */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <TabBar
          tabs={tabs}
          activeId={activeId}
          busy={busy}
          names={names}
          dots={dots}
          onSelect={(id) => {
            // Home closes the tool panel, as the rail's Home link does, so
            // Home is the page marked in the rail.
            if (id === homeId) setSidebarOpen(false);
            select(id);
          }}
          onClose={close}
          onMove={move}
          onMenu={showTabMenu}
          onNew={() => toggleSearch('new-tab')}
          sidebarShown={railShown}
          onToggleSidebar={toggleRail}
        />
        <CoreAwayBar />
        {/* The page area. Every page (Home, History, the tools) has no
            card: it runs to the window's edges, clear, on the same wash and
            veil as the sidebar, so the sidebar's and the tab bar's colours
            flow on across it. */}
        <div className="absolute top-10 right-0 bottom-0 left-0 flex overflow-hidden bg-veil">
          {/* Only the active tab's page is mounted; what the others were
              showing waits in the tab store (see `useTabState`). The page is
              the active tab's, which the router's location follows. */}
          <div
            // Reloading a tab gives it a new key, so its page starts afresh.
            key={`${active.id}:${active.reloads ?? 0}`}
            className="flex min-h-0 min-w-0 flex-1"
          >
            <TabProvider id={active.id}>
              <PlaceContext value={place}>
                <OpenSessionContext value={openSessionHere}>
                  <OpenSeededContext value={openSeededHere}>
                    <PageBoundary
                      path={pathOf(active)}
                      onReload={() => reload(active.id)}
                    >
                      <Routes>
                        <Route path="/" element={<HomePage />} />
                        <Route path="/today" element={<TodayPage />} />
                        <Route path="/history" element={<HistoryPage />} />
                        <Route
                          path="/recordings"
                          element={<RecordingsPage />}
                        />
                        <Route path="/recipes" element={<RecipesRoute />} />
                        <Route path="/:toolId" element={<ToolRoute />} />
                        <Route path="*" element={<GoHome />} />
                      </Routes>
                    </PageBoundary>
                  </OpenSeededContext>
                </OpenSessionContext>
              </PlaceContext>
            </TabProvider>
          </div>
        </div>
      </div>

      {search && (
        <QuickSearch
          // Switching mode starts the search afresh.
          key={search}
          hint={search === 'new-tab' ? '⌘T' : '⌘P'}
          onClose={() => setSearch(null)}
          onOpen={(path, background) => {
            // Settings opens its modal. Home only ever selects the pinned
            // Home tab, and History selects its tab, or opens one if none is
            // showing it, as Cmd+Y does.
            if (openSettingsPath(path)) return;
            toolOpened(path, 'search');
            if (path === '/') go(path);
            else if (singlePages.includes(path)) open(path);
            // From the + button or Cmd+T the pick always gets a new tab, and
            // that tab is shown. Otherwise Cmd+Click opens one in the
            // background and a plain pick replaces the current page.
            else if (search === 'new-tab')
              open(path, false, newTabAfter.current);
            else if (background) open(path, true);
            else go(path);
          }}
        />
      )}

      <SettingsModal />
      {/* Settings › Offlane Folder's screens, held by the window so that
          Settings drawing its page afresh never takes them away. */}
      <SettingsFolderSteps />
      {/* Over a tool's page or Settings, before any engine downloads. */}
      <LanguageSheetHost />
      <DownloadSheetHost />

      {splash.folder && (
        <FolderSteps keepsResults={false} onDone={splash.folderDone} />
      )}
      {splash.show && <ToolkitSplash onDone={splash.done} />}
      <AskStep />

      {stopping && (
        <StopRunsDialog
          runs={stopping.runs}
          tabs={stopping.tabs}
          unsaved={stopping.unsaved}
          onCancel={() => setStopping(null)}
          onConfirm={() => {
            const { runs, close: closeTabs } = stopping;
            setStopping(null);
            closeTabs();
            void stopRuns(runs);
          }}
        />
      )}
    </div>
  );
}
