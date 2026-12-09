// SPDX-License-Identifier: GPL-3.0-or-later
// ⌘P: every page, pinned first, then the latest changed, narrowed by what
// is typed. ↑ and ↓ move, ↵ opens, Esc goes back to the page. The list is
// the core's, a part at a time.
import { useEffect, useRef, useState } from 'react';

import type { PadSummary } from 'offlane-core/shared/launcher/pad';
import type { PadApi } from '../../shared/pad/api';
import { Pin } from '../components/icons';

/** How many pages one part of the list holds. */
const PART = 50;

export function Switcher({
  api,
  current,
  onOpen,
  onClose,
}: {
  api: Pick<PadApi, 'list' | 'search'>;
  /** The page shown now, marked in the list. */
  current: string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<PadSummary[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Only the answer to what was typed last is shown.
  const asked = useRef(0);

  const fetchPart = (typed: string, cursor: string | null) =>
    typed.trim()
      ? api.search({ query: typed.trim(), cursor, limit: PART })
      : api.list({ cursor, limit: PART });

  useEffect(() => {
    const ask = ++asked.current;
    fetchPart(query, null).then(
      (part) => {
        if (ask !== asked.current) return;
        setPages(part.pages);
        setNext(part.next);
        setSelected(0);
        setProblem(null);
      },
      (error: unknown) => {
        if (ask !== asked.current) return;
        setProblem(error instanceof Error ? error.message : String(error));
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const more = () => {
    if (next === null) return;
    const ask = asked.current;
    fetchPart(query, next).then(
      (part) => {
        if (ask !== asked.current) return;
        setPages((shown) => [...shown, ...part.pages]);
        setNext(part.next);
      },
      (error: unknown) => {
        setProblem(error instanceof Error ? error.message : String(error));
      },
    );
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (selected === pages.length - 1) more();
      setSelected((at) => Math.min(at + 1, Math.max(pages.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((at) => Math.max(at - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const page = pages[selected];
      if (page) onOpen(page.id);
    }
  };

  const optionId = (id: string) => `pad-page-${id}`;

  return (
    <div
      className="absolute inset-0 z-10 flex items-start justify-center bg-ink/10 px-3 pt-12 pb-3"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Switch Page"
        className="flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-canvas shadow-popup"
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="pad-pages"
          aria-activedescendant={
            pages[selected] ? optionId(pages[selected].id) : undefined
          }
          aria-label="Find a Page"
          placeholder="Find a Page"
          value={query}
          maxLength={500}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          className="border-b border-hairline bg-transparent px-4 py-3 text-[15px] text-ink outline-none placeholder:text-ink-faint"
        />
        <ul
          id="pad-pages"
          ref={listRef}
          role="listbox"
          aria-label="Pages"
          className="min-h-0 flex-1 overflow-y-auto p-1.5"
        >
          {pages.map((page, index) => (
            <li
              key={page.id}
              id={optionId(page.id)}
              role="option"
              aria-selected={index === selected}
              onMouseMove={() => setSelected(index)}
              onClick={() => onOpen(page.id)}
              className="flex cursor-default items-start gap-2 rounded-lg px-3 py-2 aria-selected:bg-field"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[14px] font-medium text-ink">
                    {page.title}
                  </span>
                  {page.id === current && (
                    <span className="shrink-0 text-[12px] text-ink-soft">
                      Open
                    </span>
                  )}
                </div>
                {page.preview && (
                  <div className="truncate text-[12px] text-ink-soft">
                    {page.preview}
                  </div>
                )}
              </div>
              {page.pinned && (
                <>
                  <Pin
                    size={14}
                    filled
                    className="mt-1 shrink-0 text-ink-soft"
                  />
                  <span className="sr-only">Pinned</span>
                </>
              )}
            </li>
          ))}
          {pages.length === 0 && !problem && (
            <li className="px-3 py-6 text-center text-[13px] text-ink-soft">
              {query.trim() ? 'No Pages Match' : 'No Pages Yet'}
            </li>
          )}
          {next !== null && (
            <li>
              <button
                type="button"
                onClick={more}
                className="w-full rounded-lg px-3 py-2 text-left text-[13px] text-ink-soft hover:bg-field"
              >
                Show More Pages
              </button>
            </li>
          )}
        </ul>
        {problem && (
          <p role="alert" className="px-4 py-3 text-[13px] text-red-600">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}
