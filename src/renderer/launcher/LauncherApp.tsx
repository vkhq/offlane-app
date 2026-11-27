import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { ExternalToolId } from '../../shared/externalTools';
import type { LauncherItem } from '../../shared/launcher/types';
import { Search } from '../components/icons';
import { listedToolItems } from './providers/tools';
import { ResultList, RESULTS_ID, resultId } from './ResultList';
import { useSearch } from './useSearch';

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
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo(
    () => listedToolItems(enabledExternal),
    [enabledExternal],
  );
  const results = useSearch(query, items);

  /** Opens the item in the main window (main hides the panel). */
  const run = (item: LauncherItem | undefined) => {
    if (!item) return;
    window.launcher
      .run(item.id)
      .catch((error) => console.error('[launcher] run failed:', error));
  };

  // Which hidden-until-enabled tools to list: asked at start and on every
  // show, as they may have been turned on in Settings since.
  useEffect(() => {
    const refresh = () =>
      window.launcher
        .state()
        .then((state) => setEnabledExternal(state.enabledExternal))
        .catch((error) => console.error('[launcher] state failed:', error));
    void refresh();
    return window.launcher.onShown(() => {
      // Showing: the cursor goes to the search box, and the page fades and
      // grows in (launcher.css; not with Reduce Motion on).
      inputRef.current?.focus();
      const root = rootRef.current;
      if (root) {
        root.classList.remove('launcher-enter');
        // Reading the layout restarts the animation for this showing.
        void root.offsetWidth;
        root.classList.add('launcher-enter');
      }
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
    <div ref={rootRef}>
      <label className="flex h-14 shrink-0 items-center gap-3 pr-5 pl-5.5">
        <Search size={19} className="shrink-0 text-ink-soft" />
        <input
          ref={inputRef}
          autoFocus
          aria-label="Search Offlane"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={RESULTS_ID}
          aria-activedescendant={
            results.length > 0 ? resultId(selected) : undefined
          }
          placeholder="Search"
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
            if (step !== 0) {
              event.preventDefault();
              const count = results.length;
              if (count > 0) {
                setSelected((current) => (current + step + count) % count);
              }
            } else if (event.key === 'Enter') {
              event.preventDefault();
              run(results[selected]);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              void window.launcher.hide();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[17px] caret-accent outline-none select-text placeholder:text-ink-faint"
        />
      </label>
      <ResultList
        items={results}
        selected={selected}
        onSelect={setSelected}
        onRun={run}
      />
      {query.trim() !== '' && results.length === 0 && (
        <p className="border-t border-ink/10 py-5 text-center text-[15px] text-ink-soft">
          No results
        </p>
      )}
      {results[selected] && (
        // What ↵ does with the selected item.
        <div className="flex h-9 items-center justify-end gap-2 border-t border-ink/10 px-4 text-[13px] text-ink-soft">
          <span>Open Tool</span>
          <kbd className="rounded-md bg-ink/8 px-1.5 font-sans text-ink-soft">
            ↵
          </kbd>
        </div>
      )}
    </div>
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
