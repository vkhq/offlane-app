// The Viewer: a PDF's pages one under another, to read, at the zoom the
// person picks, with a column of thumbnails at its left. Only the pages
// near the view are drawn, so a long PDF opens and scrolls as a short one.
// A page shows the picture it has, scaled, until the sharp one for its size
// comes; past the largest picture there is, the largest is shown scaled.
//
// The zoom, the page field and the column's switch sit in the Desk's bar
// (see Zoom.tsx); all of them share one `usePages`, which the tool makes
// and gives to each. A pinch on a trackpad zooms about the fingers. While
// the Viewer has the keys, the page keys, Home and End go through the
// pages, and +, − and 0 zoom; ⌘+ and ⌘− stay the app's own. The words on
// each page lie clear over its picture, to be selected (see TextLayer.tsx).
// ⌘F finds words in the pages (Find.tsx), the column can show the PDF's
// bookmarks (Outline.tsx), and links on the pages can be followed
// (Links.tsx).

import {
  type ReactNode,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import type { PagePriority } from 'offlane-core/shared/pdf/pageUrl';
import type { PdfId, PdfInfo, Turn } from 'offlane-core/shared/pdf/types';
import {
  type ViewBox,
  pictureFor,
  viewerKey,
} from 'offlane-core/shared/pdf/view';
import { numberUnder } from '../../../shared/pdf/grid';
import { CircleAlert } from '../../components/icons';
import { smallButton } from '../../toolkit/styles';
import { stopLoading, usePagePicture } from '../usePagePicture';
import { FindBar, FindMarks, useFind } from './Find';
import { LinkAsk, LinkBack, LinkLayer, useLinks } from './Links';
import { SideColumn } from './Outline';
import { TextLayer } from './TextLayer';
import { type Viewer as ViewerState, isWide, pageWords } from './usePages';

export interface ViewerProps {
  viewer: ViewerState;
  /** The pages to show, in order: the same as the Board's. */
  pages: readonly BoardPage[];
  /** The open PDFs the pages come from, by id: their versions and the
   *  numbers they give their pages. */
  docs: ReadonlyMap<PdfId, PdfInfo>;
  /** What a screen reader calls the pages: "Pages of Lease.pdf". */
  label: string;
  /** Drawn over the pages, in what the Viewer scrolls: things a tool puts
   *  on them (see Things.tsx). */
  layer?: ReactNode;
}

/** How long after going to a page a screen reader is told of it. */
const HEARD_AFTER = 100;

export function Viewer({ viewer, pages, docs, label, layer }: ViewerProps) {
  const { element, layout, drawn, sharp, scale, page, count } = viewer;
  const [heard, setHeard] = useState('');
  const finder = useFind({ viewer, pages, docs });
  const links = useLinks({ viewer, pages, docs });
  // What the page at a place is numbered as, under its thumbnail.
  const numberOf = (place: number) => {
    const each = pages[place];
    if (!each) return String(place + 1);
    const info = each.doc === null ? undefined : docs.get(each.doc);
    return numberUnder(info?.pages[each.page]?.label, each.page, place);
  };

  // A pinch on the trackpad comes as a scroll with ⌃ held. A wheel
  // listener React adds can't stop the page zooming, so this one is added
  // here.
  const pinchRef = useRef(viewer.pinch);
  useLayoutEffect(() => {
    pinchRef.current = viewer.pinch;
  });
  useEffect(() => {
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      pinchRef.current(event.deltaY, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [element]);

  // Going to a page by a key is told a moment later, so what the scroll
  // makes a screen reader say doesn't cut it off.
  const hearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hearTimer.current), []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Keys typed into anything on a page (a field, later) are its own.
    const target = event.target as HTMLElement;
    if (target !== event.currentTarget && isTyping(target)) return;
    const action = viewerKey(event, {
      page,
      count,
      wide: isWide(layout),
    });
    if (!action) return;
    event.preventDefault();
    if (action.do === 'go') {
      viewer.go(action.page);
      const words = pageWords(action.page, count, docs, pages);
      clearTimeout(hearTimer.current);
      hearTimer.current = setTimeout(() => setHeard(words), HEARD_AFTER);
    } else if (action.do === 'zoom') viewer.zoomBy(action.by);
    else viewer.zoomTo(action.zoom);
  };

  // Drawn at the zoom pictures were last asked at, scaled to the zoom now.
  const ratio = sharp > 0 ? sharp / scale : 1;

  const shown: number[] = [];
  if (sharp > 0) for (let i = drawn.first; i < drawn.last; i++) shown.push(i);

  return (
    <div className="flex h-full min-h-0">
      {viewer.strip && count > 0 && (
        <SideColumn
          viewer={viewer}
          pages={pages}
          docs={docs}
          marked={finder.marked}
        />
      )}
      <div className="relative min-w-0 flex-1">
        <div
          ref={viewer.scroller}
          role="region"
          aria-label={label}
          aria-roledescription="pages"
          tabIndex={0}
          onKeyDown={onKeyDown}
          className="h-full overflow-auto bg-group outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <div
            className="relative"
            style={{ width: layout.width, height: layout.height }}
          >
            {shown.map((place) => {
              const each = pages[place];
              const info = each.doc === null ? undefined : docs.get(each.doc);
              return (
                <Page
                  key={each.key}
                  box={layout.boxes[place]}
                  doc={each.doc}
                  page={each.page}
                  turn={each.turn}
                  version={info?.version ?? 0}
                  scale={layout.scale}
                  copyLimited={info?.limits.copy ?? false}
                  fileTurn={info?.pages[each.page]?.turn ?? 0}
                  ratio={ratio}
                  priority={
                    place >= drawn.seenFirst && place < drawn.seenLast
                      ? 'visible'
                      : 'near'
                  }
                  heard={pageWords(place, count, docs, pages)}
                />
              );
            })}
            <FindMarks finder={finder} viewer={viewer} pages={pages} />
            <LinkLayer
              links={links}
              viewer={viewer}
              pages={pages}
              docs={docs}
            />
            {layer}
          </div>
        </div>
        <FindBar finder={finder} />
        <LinkBack links={links} viewer={viewer} labels={numberOf} />
        <LinkAsk links={links} />
        <div role="status" aria-live="polite" className="sr-only">
          {heard}
        </div>
      </div>
    </div>
  );
}

const isTyping = (element: HTMLElement) =>
  element.isContentEditable ||
  element instanceof HTMLInputElement ||
  element instanceof HTMLTextAreaElement ||
  element instanceof HTMLSelectElement;

/** Classes that turn a picture by a quarter turn clockwise. */
const turned: Record<Turn, string> = {
  0: '',
  90: 'rotate-90',
  180: 'rotate-180',
  270: '-rotate-90',
};

/** One page: white, in its place, with its picture over it. */
const Page = memo(function Page({
  box,
  doc,
  page,
  turn,
  version,
  scale,
  copyLimited,
  fileTurn,
  ratio,
  priority,
  heard,
}: {
  box: ViewBox;
  doc: PdfId | null;
  page: number;
  turn: Turn;
  version: number;
  /** CSS pixels to a point, as the page is laid out. */
  scale: number;
  /** The PDF asks not to have its text copied. */
  copyLimited: boolean;
  /** The page's own turn, as the file gives it. */
  fileTurn: Turn;
  /** The zoom pictures are asked at, to the zoom now. */
  ratio: number;
  priority: PagePriority;
  heard: string;
}) {
  const shown = pictureFor(box, turn);
  const asked = pictureFor(
    { w: box.w * ratio, h: box.h * ratio },
    turn,
    window.devicePixelRatio,
  );
  const picture = usePagePicture({
    doc,
    page,
    version,
    width: asked.ask,
    priority,
  });
  const size = { width: shown.width, height: shown.height };

  return (
    <div
      role="group"
      aria-label={heard}
      className="absolute overflow-hidden bg-white shadow-float"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    >
      {picture.standIn && (
        <img
          key="stand-in"
          ref={stopLoading}
          src={picture.standIn}
          alt=""
          draggable={false}
          decoding="async"
          className={`${pictureClass} ${turned[turn]}`}
          style={size}
        />
      )}
      {picture.url && picture.state !== 'failed' && (
        <img
          key={picture.attempt}
          ref={stopLoading}
          src={picture.url}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={picture.onLoad}
          onError={picture.onError}
          className={`${pictureClass} ${turned[turn]} ${
            picture.state === 'ready' ? '' : 'opacity-0'
          }`}
          style={size}
        />
      )}
      {picture.state === 'failed' ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-2 text-center">
          <CircleAlert size={18} className="text-ink-faint" />
          <span className="text-[12px] text-ink-soft">
            Page couldn’t be drawn
          </span>
          <button type="button" onClick={picture.retry} className={smallButton}>
            Try Again
          </button>
        </div>
      ) : (
        <TextLayer
          doc={doc}
          page={page}
          version={version}
          scale={scale}
          width={shown.width}
          height={shown.height}
          copyLimited={copyLimited}
          fileTurn={fileTurn}
          className={`${layerClass} ${turned[turn]}`}
        />
      )}
    </div>
  );
});

/** The words over a picture: placed and turned as the picture is. */
const layerClass =
  'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';

const pictureClass =
  'absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 select-none';
