import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { ExternalToolId } from '../../shared/externalTools';
import {
  fallbackItems,
  SEARCH_FILES_ID,
} from '../../shared/launcher/fallbacks';
import { settingItems } from '../../shared/launcher/settingsPanes';
import { actionTitle, SECONDARY_ACTION } from '../../shared/launcher/commands';
import { CONFIRM_MS } from '../../shared/launcher/confirm';
import {
  FINDER_FILES_ID,
  type FinderContext,
  type FinderFiles,
  shortLabel,
} from '../../shared/launcher/finder';
import type {
  ActionDescriptor,
  ActionId,
  LauncherItem,
} from '../../shared/launcher/types';
import { parseScope } from '../../shared/launcher/query';
import { copiedLinkItem, offersLink } from '../../shared/launcher/urls';
import { Search } from '../components/icons';
import { ActionPanel } from './ActionPanel';
import { commandItems } from './providers/commands';
import {
  featuredToolItems,
  finderItems,
  listedToolItems,
} from './providers/tools';
import { fileIcons, ResultList, RESULTS_ID, resultId } from './ResultList';
import {
  type Learnt,
  useMainResults,
  useSearch,
  useSuggestions,
} from './useSearch';

/** How many files are listed among other results. */
const INLINE_FILES = 5;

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
  /** The selected row's item; null, or one no longer listed, is the first. */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [enabledExternal, setEnabledExternal] = useState<ExternalToolId[]>([]);
  const [learnt, setLearnt] = useState<Learnt>({ frecency: {}, affinity: {} });
  /** The site of a web link on the clipboard, noticed as it showed. */
  const [copiedHost, setCopiedHost] = useState<string | null>(null);
  /** What is selected in Finder, if that is turned on. */
  const [finder, setFinder] = useState<FinderContext | null>(null);
  /** The files attached to the search field: then only their tools are
   *  searched. Backspace takes them off. */
  const attached = finder && finder !== 'refused' ? finder : null;
  /** Taken off: what main says of them later in this show is ignored. */
  const detached = useRef(false);
  /** The ⌘K panel, while open: for which item, and its actions. */
  const [actionPanel, setActionPanel] = useState<{
    item: LauncherItem;
    actions: ActionDescriptor[];
  } | null>(null);
  /** The destructive action awaiting its second ↵ in the ⌘K panel. */
  const [confirming, setConfirming] = useState<ActionId | null>(null);
  /** A short note of what an action did, shown in the footer for a moment. */
  const [toast, setToast] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(
    () => [
      ...listedToolItems(enabledExternal),
      ...commandItems,
      ...settingItems,
    ],
    [enabledExternal],
  );
  // Apps, which only main knows, ranked there and merged in by score; and
  // files, which follow in a section of their own.
  const { apps: fromMain, files, outputs } = useMainResults(query, learnt);
  // "o gif" searches only outputs for "gif"; and so on.
  const { scope, text } = parseScope(query);
  const results = useSearch({ scope, text }, items, learnt, fromMain);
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
  // With files attached, the tools that take them. Otherwise a copied link
  // goes before the suggestions.
  const sections = useMemo(() => {
    const item = copiedHost === null ? null : copiedLinkItem(copiedHost);
    const link = item && offersLink(query, item) ? [item] : [];
    const list = searching ? results : suggestions;
    const found = { heading: 'Files', items: files.items };
    if (attached) {
      return [{ heading: 'Open In', items: finderItems(attached, query) }];
    }
    const made = { heading: 'Recent Outputs', items: outputs };
    if (scope === 'outputs') return [made];
    if (scope === 'files') return [found];
    if (scope === 'apps') return [{ heading: 'Apps', items: results }];
    const hits = [...link, ...list];
    // Whatever was typed can be used some other way. Not until files have
    // had their chance, if nothing else matches: the first row is selected.
    const ready = hits.length > 0 || files.items.length > 0 || files.done;
    const fallbacks = {
      heading: `Use “${text.trim()}” with…`,
      items: ready ? fallbackItems : [],
    };
    const suggested = new Set(list.map(({ id }) => id));
    return searching
      ? [
          { heading: 'Results', items: hits },
          // The first few: Search Files lists them all.
          { heading: 'Files', items: files.items.slice(0, INLINE_FILES) },
          fallbacks,
        ]
      : [
          { heading: 'Clipboard', items: link },
          { heading: 'Finder Selection', items: finderItems(finder, query) },
          { heading: 'Suggestions', items: list },
          made,
          {
            heading: 'Commands',
            items: [
              ...commandItems,
              ...listedToolItems(enabledExternal),
            ].filter(({ id }) => !suggested.has(id)),
          },
        ];
  }, [
    searching,
    results,
    suggestions,
    copiedHost,
    finder,
    attached,
    query,
    scope,
    outputs,
    text,
    enabledExternal,
    files.items,
    files.done,
  ]);
  const rows = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections],
  );
  // By item, not by place: rows that arrive late (apps, files) never move
  // the selection to another item.
  const selected = Math.max(
    0,
    rows.findIndex((item) => item.id === selectedId),
  );
  const select = (index: number) => setSelectedId(rows[index]?.id ?? null);

  // At the first row, the list shows its heading too.
  useEffect(() => {
    if (selected === 0) listRef.current?.scrollTo({ top: 0 });
  }, [selected, query]);

  /** Asks main to do `action` (by default what ↵ does) to an item. Most
   *  actions hide the panel; one that doesn't (Reset Ranking) leaves a note,
   *  and the list re-ranks with what main now knows. A destructive one is
   *  asked for again first, the ⌘K panel staying open for it. */
  const run = (
    item: LauncherItem | undefined,
    action?: ActionId,
    toolId?: string,
  ) => {
    const chosen = action ?? item?.actions[0];
    if (!item || !chosen) return;
    // Done here: the launcher itself searches files.
    if (item.id === SEARCH_FILES_ID) {
      setQuery(`f ${text.trim()}`);
      setSelectedId(null);
      return;
    }
    if (chosen !== 'trash') setActionPanel(null);
    window.launcher
      .run({
        itemId: item.id,
        action: chosen,
        // What it was searched by: not the scope.
        query: text,
        ...(chosen === 'open-in-tool' && { toolId }),
      })
      .then((result) => {
        if (result.hide) return;
        setConfirming(result.confirm ? chosen : null);
        if (result.confirm) return;
        setActionPanel(null);
        inputRef.current?.focus();
        if (!result.toast) return;
        setToast(result.toast);
        void refreshState();
      })
      .catch((error) => {
        console.error('[launcher] run failed:', error);
        setActionPanel(null);
        setConfirming(null);
        setToast(error instanceof Error ? error.message : String(error));
        inputRef.current?.focus();
      });
  };

  /** Quick Look on the attached files, or closes it. */
  const previewAttached = () => {
    window.launcher
      .run({ itemId: FINDER_FILES_ID, action: 'quick-look', query })
      .catch((error) =>
        setToast(error instanceof Error ? error.message : String(error)),
      );
  };

  /** Opens the ⌘K panel for the selected item, or closes it. */
  const toggleActionPanel = () => {
    if (actionPanel) {
      setActionPanel(null);
      inputRef.current?.focus();
      return;
    }
    const item = rows[selected];
    if (!item || item.actions.length === 0) return;
    if (item.id === SEARCH_FILES_ID) return;
    window.launcher
      .actions(item.id)
      .then((actions) => setActionPanel({ item, actions }))
      .catch((error) => console.error('[launcher] actions failed:', error));
  };

  // As long as main waits for the second ↵.
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(null), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [confirming]);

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

  // A copied link follows just after showing, usually before it is seen;
  // Finder's selection a moment later.
  useEffect(
    () =>
      window.launcher.onContext((context) => {
        if (context.clipboardHost) setCopiedHost(context.clipboardHost);
        const { finder: selection } = context;
        if (!selection || detached.current) return;
        // Not once typing has begun: that is a search of everything. What
        // follows for files already attached (a picture) is taken.
        const typing = !!inputRef.current?.value;
        setFinder((current) => (current || !typing ? selection : null));
      }),
    [],
  );

  // Hiding: clear the page first, and tell main once that is drawn, so the
  // next show never flashes the old query.
  useEffect(
    () =>
      window.launcher.onWillHide(() => {
        window.launcher.cancel();
        flushSync(() => {
          setQuery('');
          setSelectedId(null);
          setActionPanel(null);
          setConfirming(null);
          setCopiedHost(null);
          setFinder(null);
          detached.current = false;
          setToast(null);
        });
        afterPaint(() => window.launcher.ready());
      }),
    [],
  );

  return (
    <div className="relative flex h-screen flex-col">
      <label className="flex h-16 shrink-0 items-center gap-3 px-4">
        <Search size={22} className="shrink-0 text-white opacity-40" />
        {attached && (
          <Attachment files={attached} onPreview={previewAttached} />
        )}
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
          placeholder={attached ? 'Open in…' : 'Search for apps and commands…'}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedId(null);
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
              if (count > 0) select((selected + step + count) % count);
            } else if (commandOnly && event.key === 'k') {
              event.preventDefault();
              toggleActionPanel();
            } else if (commandOnly && event.key === 'y') {
              // ⌘Y: Quick Look, for a file or what is attached.
              event.preventDefault();
              if (attached) previewAttached();
              else if (item?.actions.includes('quick-look'))
                run(item, 'quick-look');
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
            } else if (event.key === 'Backspace' && attached && !query) {
              // Takes the files off. Not when held down to clear the text.
              event.preventDefault();
              if (event.repeat) return;
              detached.current = true;
              setFinder(null);
              setSelectedId(null);
            } else if (event.key === 'Escape') {
              // Esc: the action panel first (handled there), then the
              // query, then the launcher itself.
              event.preventDefault();
              if (query) {
                setQuery('');
                setSelectedId(null);
              } else void window.launcher.hide();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[17px] font-medium text-white caret-white outline-none select-text placeholder:text-launcher-faint"
        />
      </label>
      {/* The list runs on under the bar, fading out; a selected row always
          stops clear of it. */}
      <div
        ref={listRef}
        className="min-h-0 flex-1 scroll-pb-14 overflow-y-auto overscroll-none mask-b-from-85% pb-14"
      >
        <ResultList
          sections={sections}
          selected={selected}
          onSelect={select}
          onRun={(item) => run(item)}
        />
        {files.note && !attached && (
          <p className="px-4 pt-1 pb-3 text-[12px] text-launcher-soft">
            {files.note}
          </p>
        )}
        {searching &&
          rows.length === 0 &&
          (attached || (files.done && !files.note)) && (
            <p className="pt-3 pb-6 text-center text-[13px] font-medium text-launcher-soft">
              {scope === 'files' && text.trim().length < 2
                ? 'Type part of a file’s name'
                : 'No results'}
            </p>
          )}
      </div>
      {(rows[selected]?.actions[0] || toast) && (
        // A note of what an action did, at the left; what ↵ does with the
        // selected item and the ⌘K panel, in a bar at the right.
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-2 pb-2">
          <span
            role="status"
            className="truncate pl-2.5 text-[12px] text-launcher-soft"
          >
            {toast}
          </span>
          {rows[selected]?.actions[0] && (
            <div className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-[12px] font-medium text-white">
              <span className="mr-1">
                {actionTitle(
                  rows[selected].actions[0],
                  rows[selected].source,
                  rows[selected].id,
                )}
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
          confirming={confirming}
          onRun={(action) => run(actionPanel.item, action.id, action.toolId)}
          onClose={() => {
            setActionPanel(null);
            setConfirming(null);
            inputRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** The files attached from Finder, in the search field before the cursor:
 *  an image as itself, anything else by its kind's icon, and its name.
 *  Clicking it previews it. */
function Attachment({
  files,
  onPreview,
}: {
  files: FinderFiles;
  onPreview: () => void;
}) {
  const Icon = fileIcons[files.kind];
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`Preview ${files.label}`}
      title={files.label}
      // The cursor stays in the search field.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        onPreview();
      }}
      className="flex h-6.5 shrink-0 items-center gap-1.5 rounded-md border border-launcher-line bg-launcher-bar pr-2 pl-1 text-[12px] font-medium text-white hover:bg-launcher-line"
    >
      {files.thumbnail ? (
        <img
          src={files.thumbnail}
          alt=""
          draggable={false}
          className="size-4.5 shrink-0 rounded-sm object-cover"
        />
      ) : (
        <Icon size={14} className="ml-0.5 shrink-0 text-launcher-soft" />
      )}
      {shortLabel(files.label)}
    </button>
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
