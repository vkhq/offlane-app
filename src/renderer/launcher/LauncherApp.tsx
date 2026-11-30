import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { ExternalToolId } from '../../shared/externalTools';
import { actionTitle, SECONDARY_ACTION } from '../../shared/launcher/commands';
import type {
  ActionDescriptor,
  ActionId,
  LauncherItem,
} from '../../shared/launcher/types';
import { Search } from '../components/icons';
import { ActionPanel } from './ActionPanel';
import { commandItems } from './providers/commands';
import { featuredToolItems, listedToolItems } from './providers/tools';
import { ResultList, RESULTS_ID, resultId } from './ResultList';
import {
  type Learnt,
  useMainResults,
  useSearch,
  useSuggestions,
} from './useSearch';

/** Runs `fn` after the next two animation frames: by then what React last
 *  rendered has been drawn. */
const afterPaint = (fn: () => void) =>
  requestAnimationFrame(() => requestAnimationFrame(fn));

/**
 * The launcher panel's page: the search row, styled as Quick Search's in the
 * main window so the two read as one app, and the matching tools under it.
 */
export function LauncherApp() {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [enabledExternal, setEnabledExternal] = useState<ExternalToolId[]>([]);
  const [learnt, setLearnt] = useState<Learnt>({ frecency: {}, affinity: {} });
  /** The ⌘K panel, while open: for which item, and its actions. */
  const [actionPanel, setActionPanel] = useState<{
    item: LauncherItem;
    actions: ActionDescriptor[];
  } | null>(null);
  /** A short note of what an action did, shown in the footer for a moment. */
  const [toast, setToast] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo(
    () => [...listedToolItems(enabledExternal), ...commandItems],
    [enabledExternal],
  );
  // Apps, which only main knows, ranked there and merged in by score.
  const fromMain = useMainResults(query, learnt);
  const results = useSearch(query, items, learnt, fromMain);
  // Where main's apps don't fill the list: the pinned tools, then Settings.
  const defaults = useMemo(
    () => [
      ...featuredToolItems(enabledExternal),
      ...commandItems.filter((item) => item.id === 'command:settings'),
    ],
    [enabledExternal],
  );
  const suggestions = useSuggestions(items, learnt, defaults, fromMain);
  // Before anything is typed, the suggestions; then what matches.
  const searching = query.trim() !== '';
  const rows = searching ? results : suggestions;

  /** Asks main to do `action` (by default what ↵ does) to an item. Most
   *  actions hide the panel; one that doesn't (Reset Ranking) leaves a note,
   *  and the list re-ranks with what main now knows. */
  const run = (item: LauncherItem | undefined, action?: ActionId) => {
    const chosen = action ?? item?.actions[0];
    if (!item || !chosen) return;
    setActionPanel(null);
    window.launcher
      .run({ itemId: item.id, action: chosen, query })
      .then((result) => {
        if (result.hide) return;
        if (result.toast) setToast(result.toast);
        void refreshState();
        inputRef.current?.focus();
      })
      .catch((error) => console.error('[launcher] run failed:', error));
  };

  /** Opens the ⌘K panel for the selected item, or closes it. */
  const toggleActionPanel = () => {
    if (actionPanel) {
      setActionPanel(null);
      inputRef.current?.focus();
      return;
    }
    const item = rows[selected];
    if (!item) return;
    window.launcher
      .actions(item.id)
      .then((actions) => setActionPanel({ item, actions }))
      .catch((error) => console.error('[launcher] actions failed:', error));
  };

  // A note fades after two seconds.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** What main knows now: which hidden-until-enabled tools are on, and
   *  what use has taught it, for ranking. */
  const refreshState = () =>
    window.launcher
      .state()
      .then((state) => {
        setEnabledExternal(state.enabledExternal);
        setLearnt({ frecency: state.frecency, affinity: state.affinity });
      })
      .catch((error) => console.error('[launcher] state failed:', error));

  // Which hidden-until-enabled tools to list: asked at start and on every
  // show, as they may have been turned on in Settings since.
  // On start and on every show (refreshState only calls stable setters, so
  // the first render's will do).
  useEffect(() => {
    const refresh = refreshState;
    void refresh();
    return window.launcher.onShown(() => {
      // Showing: the cursor goes to the search box. Main keeps the panel
      // transparent until a fresh frame is drawn, then reveals it.
      inputRef.current?.focus();
      afterPaint(() => window.launcher.painted());
      void refresh();
    });
  }, []);

  // Hiding: clear the page first, and tell main once that is drawn, so the
  // next show never flashes the old query.
  useEffect(
    () =>
      window.launcher.onWillHide(() => {
        flushSync(() => {
          setQuery('');
          setSelected(0);
          setActionPanel(null);
          setToast(null);
        });
        afterPaint(() => window.launcher.ready());
      }),
    [],
  );

  // The panel is as tall as the page: its height goes to main as it
  // changes, at most once an animation frame.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        // Its layout height: unlike its drawn size, unaffected by the
        // scale it grows in from.
        window.launcher.resize(root.offsetHeight);
      });
    });
    observer.observe(root);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    // While the ⌘K panel is open the launcher is at least tall enough to
    // hold it over the list.
    <div ref={rootRef} className={`relative ${actionPanel ? 'min-h-72' : ''}`}>
      <label className="flex h-16 shrink-0 items-center gap-3 px-4">
        <Search size={22} className="shrink-0 text-white opacity-40" />
        <input
          ref={inputRef}
          autoFocus
          aria-label="Search Offlane"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={RESULTS_ID}
          aria-activedescendant={
            rows.length > 0 ? resultId(selected) : undefined
          }
          placeholder="Search for apps and tools…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            // Keys that build a character in an input method (Japanese,
            // Chinese) belong to it, not to the list.
            if (event.nativeEvent.isComposing) return;
            const step = keyStep(event);
            const item = rows[selected];
            const commandOnly =
              event.metaKey && !event.ctrlKey && !event.altKey;
            if (step !== 0) {
              event.preventDefault();
              const count = rows.length;
              if (count > 0) {
                setSelected((current) => (current + step + count) % count);
              }
            } else if (commandOnly && event.key === 'k') {
              event.preventDefault();
              toggleActionPanel();
            } else if (commandOnly && /^[1-9]$/.test(event.key)) {
              // ⌘1…⌘9: what ↵ does, on the Nth row.
              event.preventDefault();
              run(rows[Number(event.key) - 1]);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              if (!item) return;
              if (!event.metaKey) run(item);
              else {
                // ⌘↵: the item's secondary action, if it has one.
                const secondary = SECONDARY_ACTION[item.source];
                if (secondary) run(item, secondary);
              }
            } else if (event.key === 'Escape') {
              // Esc: the action panel first (handled there), then the
              // query, then the launcher itself.
              event.preventDefault();
              if (query) {
                setQuery('');
                setSelected(0);
              } else void window.launcher.hide();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[17px] font-medium text-white caret-white outline-none select-text placeholder:text-launcher-faint"
        />
      </label>
      <ResultList
        heading={searching ? 'Top Hits' : 'Suggestions'}
        items={rows}
        selected={selected}
        onSelect={setSelected}
        onRun={run}
      />
      {searching && results.length === 0 && (
        <p className="pt-3 pb-6 text-center text-[13px] font-medium text-launcher-soft">
          No results
        </p>
      )}
      {(rows[selected] || toast) && (
        // A note of what an action did, at the left; what ↵ does with the
        // selected item and the ⌘K panel, in a bar at the right.
        <div className="flex items-center justify-between gap-3 px-2 pt-1 pb-2">
          <span
            role="status"
            className="truncate pl-2.5 text-[12px] text-launcher-soft"
          >
            {toast}
          </span>
          {rows[selected] && (
            <div className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-launcher-line bg-launcher-bar pr-2.5 pl-3.5 text-[12px] font-medium text-white">
              <span className="mr-1">
                {actionTitle(rows[selected].actions[0], rows[selected].source)}
              </span>
              <Kbd>↵</Kbd>
              <span className="mr-1 ml-3 text-launcher-soft">Actions</span>
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </div>
          )}
        </div>
      )}
      {actionPanel && (
        <ActionPanel
          title={actionPanel.item.title}
          actions={actionPanel.actions}
          onRun={(action) => run(actionPanel.item, action.id)}
          onClose={() => {
            setActionPanel(null);
            inputRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** A key, as the footer shows it. */
function Kbd({ children }: { children: string }) {
  return (
    <kbd className="flex size-4.5 items-center justify-center rounded-[5px] border border-launcher-line font-sans text-[11px] text-launcher-soft">
      {children}
    </kbd>
  );
}

/** How far a key moves the selection: ↑/↓, or Ctrl-P/Ctrl-N as in Emacs and
 *  macOS text fields. Wraps around at either end. */
function keyStep(event: React.KeyboardEvent): number {
  const plain = !event.metaKey && !event.altKey && !event.shiftKey;
  if (!plain) return 0;
  if (event.ctrlKey) {
    if (event.key === 'n') return 1;
    if (event.key === 'p') return -1;
    return 0;
  }
  if (event.key === 'ArrowDown') return 1;
  if (event.key === 'ArrowUp') return -1;
  return 0;
}
