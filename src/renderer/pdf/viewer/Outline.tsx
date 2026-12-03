// A PDF's bookmarks, in the Viewer's column at the left, where the
// thumbnails are. When any PDF shown has bookmarks, the top of the column
// switches between Thumbnails and Bookmarks; without any, the column is
// only thumbnails, as before.
//
// The bookmarks are a tree: a part with bookmarks under it opens and
// closes, a click goes to a bookmark's page, and the one the view is in is
// marked. To the keys and a screen reader it is a tree as any on a Mac: ↑
// and ↓ go through what shows, → opens and ← closes or goes up, ↵ goes to
// the page. A bookmark whose page isn't shown here is dimmed and goes
// nowhere.

import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import {
  type Bookmark,
  type OutlineRow,
  bookmarksFor,
  currentRow,
  openAtFirst,
  outlineKey,
  outlineRows,
  placesOf,
} from '../../../shared/pdf/outlineView';
import type { OutlineItem } from 'offlane-core/shared/pdf/text';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';
import { ChevronRight } from '../../components/icons';
import { Strip } from './Strip';
import type { Viewer } from './usePages';

/** What the column shows. */
export type ColumnShows = 'pages' | 'bookmarks';

/**
 * The column at the Viewer's left: the thumbnails, or the bookmarks of the
 * PDFs shown when there are any, with a switch between them at its top.
 * `marked` are the places of pages with something found on them.
 */
export function SideColumn({
  viewer,
  pages,
  docs,
  marked,
}: {
  viewer: Viewer;
  pages: readonly BoardPage[];
  docs: ReadonlyMap<PdfId, PdfInfo>;
  marked?: ReadonlySet<number>;
}) {
  const [shows, setShows] = useState<ColumnShows>('pages');
  const outline = useBookmarks(pages, docs);
  const bookmarks = outline.items.length > 0 || outline.failed;
  const showing = bookmarks ? shows : 'pages';

  return (
    <div
      className={`flex h-full shrink-0 flex-col border-r border-line bg-canvas ${
        showing === 'bookmarks' ? 'w-56' : 'w-38'
      }`}
    >
      {bookmarks && (
        <div
          role="tablist"
          aria-label="Show in Column"
          className="m-2 mb-1 flex shrink-0 rounded-md bg-ink/5 p-0.5"
        >
          {(
            [
              ['pages', 'Thumbnails'],
              ['bookmarks', 'Bookmarks'],
            ] as const
          ).map(([value, words]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={showing === value}
              onClick={() => setShows(value)}
              className={`h-5.5 min-w-0 flex-1 cursor-pointer truncate rounded-[5px] px-1 text-[11.5px] font-medium ${
                showing === value
                  ? 'bg-canvas text-ink shadow-sm'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {words}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {showing === 'bookmarks' ? (
          outline.failed && outline.items.length === 0 ? (
            <p className="px-3 py-2 text-[12px] text-ink-soft">
              The bookmarks couldn’t be read.
            </p>
          ) : (
            <OutlineTree viewer={viewer} pages={pages} items={outline.items} />
          )
        ) : (
          <Strip viewer={viewer} pages={pages} docs={docs} marked={marked} />
        )}
      </div>
    </div>
  );
}

/** The bookmarks of the PDFs the pages come from, once main has told them;
 *  `failed` when some PDF's couldn't be read. */
function useBookmarks(
  pages: readonly BoardPage[],
  docs: ReadonlyMap<PdfId, PdfInfo>,
): { items: Bookmark[]; failed: boolean } {
  // The PDFs shown that say they have bookmarks, each at its version, in
  // the order they are first shown.
  const wanted = useMemo(() => {
    const seen = new Set<PdfId>();
    for (const page of pages) if (page.doc !== null) seen.add(page.doc);
    return [...seen]
      .map((id) => docs.get(id))
      .filter((info): info is PdfInfo => info?.outline === true);
  }, [pages, docs]);
  const key = wanted.map((info) => `${info.id}@${info.version}`).join();

  const [read, setRead] = useState<{
    key: string;
    items: Bookmark[];
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (wanted.length === 0) return;
    let live = true;
    Promise.allSettled(wanted.map((info) => window.pdf.outline(info.id)))
      .then((answers) => {
        if (!live) return;
        const got: { doc: PdfId; name: string; items: OutlineItem[] }[] = [];
        answers.forEach((answer, i) => {
          if (answer.status === 'fulfilled') {
            got.push({
              doc: wanted[i].id,
              name: wanted[i].name,
              items: answer.value,
            });
          }
        });
        setRead({
          key,
          items: bookmarksFor(got),
          failed: got.length < answers.length,
        });
      })
      // Each PDF's own failure is taken above; nothing else rejects.
      .catch(() => {});
    return () => {
      live = false;
    };
    // `key` names what `wanted` holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return read?.key === key && wanted.length > 0
    ? { items: read.items, failed: read.failed }
    : noBookmarks;
}

const noBookmarks = { items: [] as Bookmark[], failed: false };

/** The tree of bookmarks, scrolling in the column. */
export function OutlineTree({
  viewer,
  pages,
  items,
}: {
  viewer: Viewer;
  pages: readonly BoardPage[];
  items: readonly Bookmark[];
}) {
  const id = useId();
  const [opened, setOpened] = useState(() => openAtFirst(items));
  const [focus, setFocus] = useState(0);
  const tree = useRef<HTMLDivElement>(null);

  // New bookmarks start as their PDFs say.
  const [shownItems, setShownItems] = useState(items);
  if (shownItems !== items) {
    setShownItems(items);
    setOpened(openAtFirst(items));
    setFocus(0);
  }

  const places = useMemo(() => placesOf(pages), [pages]);
  const rows = useMemo(
    () => outlineRows(items, opened, places),
    [items, opened, places],
  );
  const current = currentRow(rows, viewer.page);
  const focused = Math.min(focus, rows.length - 1);
  const rowId = (at: number) => `${id}-row-${at}`;

  // The line with the keys stays in sight.
  useLayoutEffect(() => {
    document
      .getElementById(rowId(focused))
      ?.scrollIntoView({ block: 'nearest' });
    // `rowId` is made from `id`, which doesn't change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  const toggle = (key: string, open: boolean) =>
    setOpened((was) => {
      const next = new Set(was);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const action = outlineKey(event.key, rows, focused);
    if (!action) return;
    event.preventDefault();
    if (action.do === 'focus') setFocus(action.at);
    else if (action.do === 'go') viewer.go(action.place);
    else toggle(action.key, action.do === 'open');
  };

  return (
    <div
      ref={tree}
      role="tree"
      aria-label="Bookmarks"
      aria-activedescendant={rows.length > 0 ? rowId(focused) : undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="group h-full overflow-x-hidden overflow-y-auto px-1.5 pt-1 pb-3 outline-none select-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      {rows.map((row, at) => (
        <Row
          key={row.key}
          id={rowId(at)}
          row={row}
          current={at === current}
          focused={at === focused}
          onPick={() => {
            setFocus(at);
            if (row.place !== null) viewer.go(row.place);
          }}
          onToggle={() => {
            setFocus(at);
            toggle(row.key, !row.open);
            tree.current?.focus({ preventScroll: true });
          }}
        />
      ))}
    </div>
  );
}

/** How far each level is set in, in CSS pixels. */
const INDENT = 14;

const Row = memo(function Row({
  id,
  row,
  current,
  focused,
  onPick,
  onToggle,
}: {
  id: string;
  row: OutlineRow;
  current: boolean;
  focused: boolean;
  onPick: () => void;
  onToggle: () => void;
}) {
  const away = row.place === null;
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={row.parent ? row.open : undefined}
      aria-selected={current}
      aria-disabled={away || undefined}
      title={away ? `${row.title} (not shown here)` : row.title}
      onClick={onPick}
      className={`flex h-6.5 items-center gap-0.5 rounded-md pr-2 text-[12px] ${
        away ? 'cursor-default' : 'cursor-pointer'
      } ${
        current
          ? 'bg-brand-soft font-medium text-ink'
          : away
            ? 'text-ink-faint'
            : 'text-ink hover:bg-ink/5'
      } ${focused ? 'group-focus-visible:ring-1 group-focus-visible:ring-accent group-focus-visible:ring-inset' : ''}`}
      style={{ paddingLeft: row.depth * INDENT }}
    >
      {row.parent ? (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-ink-soft hover:text-ink"
        >
          <ChevronRight
            size={12}
            className={`transition-transform duration-100 motion-reduce:transition-none ${
              row.open ? 'rotate-90' : ''
            }`}
          />
        </button>
      ) : (
        <span className="size-5 shrink-0" />
      )}
      <span className="min-w-0 truncate">{row.title}</span>
    </div>
  );
});
