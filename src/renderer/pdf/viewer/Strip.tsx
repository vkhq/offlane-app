// The column of thumbnails at the Viewer's left: every page small, the one
// the view is on marked, and a click on one going there. Only the
// thumbnails near the column's view are drawn. The column follows the
// Viewer, scrolling just far enough to keep the page shown in sight.
//
// To a screen reader and the keys it is one list: ↑ and ↓, Home and End go
// through the pages, as clicks do. Pages with something found on them are
// marked with a dot.

import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { numberUnder } from '../../../shared/pdf/grid';
import type { PagePriority } from 'offlane-core/shared/pdf/pageUrl';
import {
  ASPECT_LIMIT,
  CAPTION_HEIGHT,
  THUMB_PAD,
} from '../../../shared/pdf/thumb';
import type { PdfId, PdfInfo, Turn } from 'offlane-core/shared/pdf/types';
import {
  type StripCell,
  stripOf,
  stripScrollToShow,
  stripWindow,
} from 'offlane-core/shared/pdf/view';
import { PageThumb } from '../PageThumb';
import { type Viewer, pageWords } from './usePages';

/** A cell's whole height from how tall its page is drawn. */
const cellOf = (height: number) => height + 2 * THUMB_PAD + CAPTION_HEIGHT;

export function Strip({
  viewer,
  pages,
  docs,
  marked,
}: {
  viewer: Viewer;
  pages: readonly BoardPage[];
  docs: ReadonlyMap<PdfId, PdfInfo>;
  /** The places of the pages with something found on them. */
  marked?: ReadonlySet<number>;
}) {
  const id = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0 });
  const strip = useMemo(() => stripOf(pages, cellOf, ASPECT_LIMIT), [pages]);
  const { page, count } = viewer;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () =>
      setView({ top: element.scrollTop, height: element.clientHeight });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    return () => {
      watcher.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, []);

  // The page the Viewer is on stays in sight as it changes.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const to = stripScrollToShow(
      strip,
      page,
      element.scrollTop,
      element.clientHeight,
    );
    if (to !== element.scrollTop) element.scrollTop = to;
  }, [strip, page]);

  const drawn = stripWindow(strip, view.top, view.height);
  const shown: number[] = [];
  for (let i = drawn.first; i < drawn.last; i++) shown.push(i);
  // The page the list says is current is always there for it to name.
  if (page < count && (page < drawn.first || page >= drawn.last))
    shown.push(page);

  const optionId = (place: number) => `${id}-page-${place}`;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const to =
      event.key === 'ArrowDown'
        ? page + 1
        : event.key === 'ArrowUp'
          ? page - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? count - 1
              : null;
    if (to === null) return;
    event.preventDefault();
    viewer.go(Math.max(0, Math.min(count - 1, to)));
  };

  return (
    <div
      ref={scroller}
      role="listbox"
      aria-label="Pages"
      aria-activedescendant={page < count ? optionId(page) : undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="h-full w-full overflow-x-hidden overflow-y-auto outline-none select-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <div className="relative" style={{ height: strip.height }}>
        {shown.map((place) => {
          const each = pages[place];
          const info = each.doc === null ? undefined : docs.get(each.doc);
          return (
            <Thumb
              key={each.key}
              id={optionId(place)}
              place={place}
              cell={strip.cells[place]}
              doc={each.doc}
              page={each.page}
              size={each.size}
              turn={each.turn}
              version={info?.version ?? 0}
              number={numberUnder(
                info?.pages[each.page]?.label,
                each.page,
                place,
              )}
              heard={pageWords(place, count, docs, pages)}
              current={place === page}
              marked={marked?.has(place) ?? false}
              priority={
                place >= drawn.first && place < drawn.last ? 'near' : 'rest'
              }
              onGo={viewer.go}
            />
          );
        })}
      </div>
    </div>
  );
}

const Thumb = memo(function Thumb({
  id,
  place,
  cell,
  doc,
  page,
  size,
  turn,
  version,
  number,
  heard,
  current,
  marked,
  priority,
  onGo,
}: {
  id: string;
  place: number;
  cell: StripCell;
  doc: PdfId | null;
  page: number;
  size: readonly [number, number];
  turn: Turn;
  version: number;
  number: string;
  heard: string;
  current: boolean;
  marked: boolean;
  priority: PagePriority;
  onGo: (place: number) => void;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={current}
      aria-label={marked ? `${heard}, has finds` : heard}
      className="absolute inset-x-0 flex cursor-pointer justify-center"
      style={{ top: cell.y }}
      onClick={() => onGo(place)}
    >
      {marked && (
        <span className="absolute top-1 right-3 z-10 size-2.5 rounded-full bg-amber-500 ring-2 ring-canvas" />
      )}
      <PageThumb
        doc={doc}
        page={page}
        version={version}
        size={size}
        turn={turn}
        height={cell.height}
        label={number}
        priority={priority}
        selected={current}
      />
    </div>
  );
});
