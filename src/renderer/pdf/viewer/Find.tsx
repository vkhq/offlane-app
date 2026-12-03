// Finding words in the Viewer. ⌘F, while the Viewer shows, opens a field
// over the top right of the pages; what is typed is looked for in every PDF
// the pages come from, case and accents aside, a moment after typing
// stops. Each find is marked on its page, the one shown more strongly, and
// the pages that have any are marked in the column of thumbnails. ↵ and ⇧↵
// in the field (or ⌘G and ⇧⌘G anywhere in the Viewer) go to the next and
// the last, scrolling each into view; Esc or Done closes the field, and
// the marks with it.
//
// What is found is placed on the Viewer's own pages, which may be in an
// order of their own and turned (see shared/pdf/find.ts).

import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import {
  type Found,
  boxOnView,
  fieldFindKey,
  firstFrom,
  foundOn,
  foundWords,
  isCapped,
  placesFound,
  revealScroll,
  stepFound,
  viewerFindKey,
} from '../../../shared/pdf/find';
import { type Hit, MAX_QUERY, around } from 'offlane-core/shared/pdf/text';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';
import { ChevronDown, Search } from '../../components/icons';
import type { Viewer } from './usePages';

/** How long typing stops before what is typed is looked for. */
const SEARCH_AFTER = 200;

/** Said when no PDF could be searched. */
const NOT_SEARCHED = 'This PDF couldn’t be searched.';

export interface Finder {
  open: boolean;
  query: string;
  setQuery: (query: string) => void;
  /** What is found, on the Viewer's pages, in their order. */
  found: Found[];
  /** The find shown now, or -1. */
  at: number;
  /** A search stopped at the most it finds. */
  capped: boolean;
  /** What is typed has been looked for. */
  searched: boolean;
  /** Looking for what is typed now. */
  busy: boolean;
  failed: string | null;
  /** The places of the pages with finds, for the column of thumbnails. */
  marked: ReadonlySet<number>;
  field: RefObject<HTMLInputElement | null>;
  show: () => void;
  close: () => void;
  step: (by: 1 | -1) => void;
}

/** Whether the Viewer's pages are on screen: a tab kept but not shown
 *  doesn't take the keys. */
const isShowing = (element: HTMLElement | null) =>
  element !== null &&
  element.isConnected &&
  element.getClientRects().length > 0;

export function useFind({
  viewer,
  pages,
  docs,
}: {
  viewer: Viewer;
  pages: readonly BoardPage[];
  docs: ReadonlyMap<PdfId, PdfInfo>;
}): Finder {
  const [open, setOpen] = useState(false);
  const [query, setTyped] = useState('');
  const [hits, setHits] = useState<{
    query: string;
    ids: string;
    hits: Map<PdfId, Hit[]>;
  } | null>(null);
  const [at, setAt] = useState(-1);
  const [failed, setFailed] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const wanted = query.trim() ? query : '';

  // The PDFs the pages come from, each at the version shown, in order.
  const ids = useMemo(() => {
    const seen = new Set<PdfId>();
    for (const page of pages) if (page.doc !== null) seen.add(page.doc);
    return [...seen].filter((id) => docs.has(id));
  }, [pages, docs]);
  const idsKey = ids.map((id) => `${id}@${docs.get(id)?.version}`).join();

  const found = useMemo(
    () =>
      open && hits && hits.query === wanted ? foundOn(pages, hits.hits) : [],
    [open, hits, wanted, pages],
  );
  const capped =
    hits !== null && [...hits.hits.values()].some((list) => isCapped(list));
  const searched =
    open && wanted !== '' && hits?.query === wanted && hits.ids === idsKey;
  const busy = open && wanted !== '' && !searched && failed === null;

  // What the handlers act on: always the latest.
  const latest = useRef({ viewer, pages, found, at });
  useLayoutEffect(() => {
    latest.current = { viewer, pages, found, at };
  });

  /** Brings the find `index` into view. */
  const reveal = useCallback((index: number) => {
    const { viewer: now, pages: shown, found: list } = latest.current;
    const one = list[index];
    const element = now.element;
    const page = one ? shown[one.place] : undefined;
    const box = one ? now.layout.boxes[one.place] : undefined;
    if (!one || !element || !page || !box || one.boxes.length === 0) return;
    const rect = boxOnView(
      around(one.boxes),
      page.size,
      page.turn,
      box,
      now.layout.scale,
    );
    const to = revealScroll(
      now.layout,
      { top: element.scrollTop, left: element.scrollLeft },
      rect,
    );
    element.scrollTop = to.top;
    element.scrollLeft = to.left;
  }, []);

  // What is typed is looked for a moment after typing stops, in every PDF
  // shown, nearest the page in view first; an answer to an older search
  // is let go of.
  useEffect(() => {
    if (!open || wanted === '' || ids.length === 0) return;
    let live = true;
    const timer = setTimeout(() => {
      const { viewer: now, pages: shown } = latest.current;
      const here = shown[now.page];
      Promise.allSettled(
        ids.map((id) =>
          window.pdf.search(
            id,
            wanted.slice(0, MAX_QUERY),
            here?.doc === id ? here.page : 0,
          ),
        ),
      )
        .then((answers) => {
          if (!live) return;
          const got = new Map<PdfId, Hit[]>();
          answers.forEach((answer, i) => {
            if (answer.status === 'fulfilled') got.set(ids[i], answer.value);
          });
          setFailed(got.size === 0 ? NOT_SEARCHED : null);
          setHits({ query: wanted, ids: idsKey, hits: got });
          const list = foundOn(latest.current.pages, got);
          const first = firstFrom(list, latest.current.viewer.page);
          setAt(first);
          latest.current = { ...latest.current, found: list, at: first };
          reveal(first);
        })
        // Each search's own failure is taken above; nothing else rejects.
        .catch(() => {});
    }, SEARCH_AFTER);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, wanted, ids, idsKey, reveal]);

  const setQuery = (next: string) => {
    setTyped(next.slice(0, MAX_QUERY));
    setFailed(null);
  };

  // The find shown stays within what is found as pages change.
  const shownAt = at < found.length ? at : found.length > 0 ? 0 : -1;

  const step = useCallback(
    (by: 1 | -1) => {
      const { found: list, at: now } = latest.current;
      if (list.length === 0) return;
      const next = stepFound(now < list.length ? now : -1, list.length, by);
      setAt(next);
      latest.current = { ...latest.current, at: next };
      reveal(next);
    },
    [reveal],
  );

  const show = useCallback(() => {
    setOpen(true);
    // The field is there after this draw.
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.select();
    });
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setHits(null);
    setAt(-1);
    setFailed(null);
    latest.current.viewer.element?.focus({ preventScroll: true });
  }, []);

  // ⌘F, ⌘G and ⇧⌘G, while the Viewer is on screen.
  const element = viewer.element;
  useEffect(() => {
    if (!element) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isShowing(element)) return;
      const action = viewerFindKey(event);
      if (!action) return;
      if (action === 'open') {
        event.preventDefault();
        show();
      } else if (latest.current.found.length > 0) {
        event.preventDefault();
        step(action === 'next' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [element, show, step]);

  const marked = useMemo(() => placesFound(found), [found]);

  return {
    open,
    query,
    setQuery,
    found,
    at: shownAt,
    capped,
    searched,
    busy,
    failed,
    marked,
    field,
    show,
    close,
    step,
  };
}

const barButton =
  'grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:text-ink-faint/60 disabled:hover:bg-transparent';

/** The field, the count and the buttons, over the top right of the pages. */
export function FindBar({ finder }: { finder: Finder }) {
  const { found, at, capped, searched, busy, failed } = finder;
  if (!finder.open) return null;
  const count = found.length;
  const words = failed ?? foundWords(at, count, capped, searched);

  return (
    <div
      role="search"
      aria-label="Find in PDF"
      className="absolute top-3 right-5 z-20 flex items-center gap-1 rounded-lg border border-line bg-canvas py-1 pr-1 pl-2 shadow-float"
    >
      <Search size={14} className="shrink-0 text-ink-faint" />
      <input
        ref={finder.field}
        type="search"
        aria-label="Find"
        placeholder="Find"
        value={finder.query}
        maxLength={MAX_QUERY}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => finder.setQuery(event.target.value)}
        onKeyDown={(event) => {
          const action = fieldFindKey(event);
          if (!action) return;
          event.preventDefault();
          event.stopPropagation();
          if (action === 'close') finder.close();
          else finder.step(action === 'next' ? 1 : -1);
        }}
        className="h-6.5 w-44 min-w-0 rounded-md bg-field px-2 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-accent [&::-webkit-search-cancel-button]:hidden"
      />
      <span
        role="status"
        aria-live="polite"
        className={`min-w-16 shrink-0 px-1 text-right text-[12px] tabular-nums ${
          failed || (searched && count === 0) ? 'text-red-600' : 'text-ink-soft'
        }`}
      >
        {busy ? 'Finding…' : words}
      </span>
      <button
        type="button"
        title="Previous (⇧↵)"
        aria-label="Previous"
        disabled={count === 0}
        onClick={() => finder.step(-1)}
        className={barButton}
      >
        <ChevronDown size={14} className="rotate-180" />
      </button>
      <button
        type="button"
        title="Next (↵)"
        aria-label="Next"
        disabled={count === 0}
        onClick={() => finder.step(1)}
        className={barButton}
      >
        <ChevronDown size={14} />
      </button>
      <button
        type="button"
        title="Done (Esc)"
        onClick={finder.close}
        className="h-6.5 shrink-0 cursor-pointer rounded-md px-2 text-[12px] font-medium text-ink hover:bg-ink/5"
      >
        Done
      </button>
    </div>
  );
}

/** The marks over what is found on the pages drawn now, placed in what the
 *  Viewer scrolls. They take no clicks: the words under them can still be
 *  selected. */
export function FindMarks({
  finder,
  viewer,
  pages,
}: {
  finder: Finder;
  viewer: Viewer;
  pages: readonly BoardPage[];
}) {
  const { found, at } = finder;
  const { layout, drawn } = viewer;
  if (found.length === 0) return null;
  const marks: ReactNode[] = [];
  found.forEach((one, index) => {
    if (one.place < drawn.first || one.place >= drawn.last) return;
    const page = pages[one.place];
    const box = layout.boxes[one.place];
    if (!page || !box) return;
    const current = index === at;
    one.boxes.forEach((each, line) => {
      const rect = boxOnView(each, page.size, page.turn, box, layout.scale);
      marks.push(
        <div
          key={`${index}-${line}`}
          className={`absolute rounded-[2px] mix-blend-multiply ${
            current
              ? 'bg-amber-400/80 outline-2 outline-amber-500'
              : 'bg-amber-300/50'
          }`}
          style={{
            left: rect.x - 1,
            top: rect.y - 1,
            width: rect.w + 2,
            height: rect.h + 2,
          }}
        />,
      );
    });
  });
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {marks}
    </div>
  );
}
