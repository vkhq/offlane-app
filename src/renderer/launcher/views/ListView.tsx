import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';

import { SECONDARY_ACTION } from '../../../shared/launcher/commands';
import type { ActionId, LauncherItem } from '../../../shared/launcher/types';
import {
  filterSections,
  type ListView as List,
  type ViewSection,
} from '../../../shared/launcher/views';
import { Footer } from '../Footer';
import { keyStep } from '../keys';
import { ResultList, RESULTS_ID, resultId } from '../ResultList';
import { ViewHeader } from './ViewHeader';

type ListViewProps = {
  viewId: string;
  view: List;
  query: string;
  selectedId: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  toast: string | null;
  aliases: Readonly<Record<string, string>>;
  onQuery: (query: string) => void;
  onSelect: (itemId: string | null) => void;
  onRun: (item: LauncherItem, action?: ActionId) => void;
  /** ⌘K. */
  onActions: (item: LauncherItem) => void;
  onBack: () => void;
};

/** A list with a search field of its own, which filters it: here, or in main
 *  for a view that asks for that. */
export function ListView({
  viewId,
  view,
  query,
  selectedId,
  inputRef,
  toast,
  aliases,
  onQuery,
  onSelect,
  onRun,
  onActions,
  onBack,
}: ListViewProps) {
  const { sections, pending } = useSections(viewId, view, query);
  const listed = useMemo(
    () =>
      sections.map(({ title, items }) => ({
        heading: title ?? view.title,
        items,
      })),
    [sections, view.title],
  );
  const rows = useMemo(
    () => sections.flatMap(({ items }) => items),
    [sections],
  );
  const selected = Math.max(
    0,
    rows.findIndex(({ id }) => id === selectedId),
  );
  const item: LauncherItem | undefined = rows[selected];

  return (
    <>
      <ViewHeader onBack={onBack}>
        <input
          ref={inputRef}
          autoFocus
          aria-label={view.title}
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={RESULTS_ID}
          aria-activedescendant={item ? resultId(selected) : undefined}
          placeholder={view.searchPlaceholder ?? `Search ${view.title}…`}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            const step = keyStep(event);
            if (step !== 0) {
              event.preventDefault();
              const count = rows.length;
              if (count > 0)
                onSelect(rows[(selected + step + count) % count].id);
            } else if (
              event.key === 'k' &&
              event.metaKey &&
              !event.ctrlKey &&
              !event.altKey
            ) {
              event.preventDefault();
              if (item && item.actions.length > 0) onActions(item);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              if (!item) return;
              if (!event.metaKey) onRun(item);
              else {
                const secondary = SECONDARY_ACTION[item.source];
                if (secondary) onRun(item, secondary);
              }
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[17px] font-medium text-white caret-white outline-none select-text placeholder:text-launcher-faint"
        />
      </ViewHeader>
      <div className="min-h-0 flex-1 scroll-pb-14 overflow-y-auto overscroll-none mask-b-from-85% pb-14">
        <ResultList
          sections={listed}
          selected={selected}
          aliases={aliases}
          onSelect={(index) => onSelect(rows[index]?.id ?? null)}
          onRun={(row) => onRun(row)}
        />
        {rows.length === 0 && !pending && (
          <p className="pt-3 pb-6 text-center text-[13px] font-medium text-launcher-soft">
            {query.trim() ? 'No results' : 'Nothing here yet'}
          </p>
        )}
      </div>
      <Footer item={item} toast={toast} />
    </>
  );
}

/** The rows to show: filtered here, or as main found them. Until main's
 *  answer to what is typed now, the last one stands. */
function useSections(viewId: string, view: List, query: string) {
  const inMain = view.search === 'main' && query.trim() !== '';
  const [found, setFound] = useState<ViewSection[] | null>(null);
  const [pending, setPending] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    if (!inMain) {
      setFound(null);
      setPending(false);
      return;
    }
    setPending(true);
    window.launcher
      .viewSearch(viewId, query)
      .then((sections) => {
        if (request === latest.current) setFound(sections);
      })
      .catch((error) => console.error('[launcher] view search failed:', error))
      .finally(() => {
        if (request === latest.current) setPending(false);
      });
  }, [inMain, viewId, query]);

  const sections = useMemo(
    () =>
      view.search === 'main'
        ? ((inMain ? found : null) ?? view.sections)
        : filterSections(view.sections, query),
    [view, inMain, found, query],
  );
  return { sections, pending };
}
