// What a Viewer is showing, shared by the pages, the column of thumbnails
// and the controls in the Desk's bar: the zoom, the page the view is on,
// and the way to go to another. Where everything goes is worked out in
// `offlane-core/shared/pdf/view.ts`; this follows the view's size and scrolling, keeps
// the place when the zoom or the window changes, and tells the tool how
// the view was left so its tab can open there again.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type ViewLayout,
  type ViewPage,
  type ViewPlace,
  type ViewWindow,
  type ViewerView,
  type WentTo,
  type ZoomChoice,
  layoutOf,
  maxScroll,
  pageShown,
  pinched,
  placeAt,
  readView,
  scaleFor,
  scaleLimit,
  scrollTo,
  scrollToPage,
  stepZoom,
  windowOf,
  zoomAbout,
} from 'offlane-core/shared/pdf/view';
import type { BoardPage } from 'offlane-core/shared/pdf/board';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';

export interface Viewer {
  /** The Viewer's scroller, given as its ref: a tool makes its Viewer's
   *  state before the Viewer is first drawn, so the scroller is taken when
   *  it comes, and let go when it goes. */
  scroller: (element: HTMLDivElement | null) => void;
  /** The scroller while it is there. */
  element: HTMLDivElement | null;
  layout: ViewLayout;
  /** The pages to draw. */
  drawn: ViewWindow;
  /** The scale pictures are asked at: the zoom's, once it has settled, so
   *  a pinch doesn't ask for a picture at every size it passes. 0 before
   *  the view has a size. */
  sharp: number;
  zoom: ZoomChoice;
  /** What the zoom comes to, in CSS pixels to a point. */
  scale: number;
  /** The largest scale these pages can be shown at. */
  most: number;
  /** The page the view is on, from 0. */
  page: number;
  count: number;
  /** Whether the column of thumbnails shows. */
  strip: boolean;
  setStrip: (show: boolean) => void;
  /** Brings a page to the top. */
  go: (page: number) => void;
  /** Zooms to a choice, keeping `about` (a point in the view; its middle
   *  if not given) over the same spot of the page. */
  zoomTo: (zoom: ZoomChoice, about?: { x: number; y: number }) => void;
  /** One step larger or smaller. */
  zoomBy: (by: 1 | -1) => void;
  /** A pinch's scroll, at a point in the view. */
  pinch: (delta: number, about: { x: number; y: number }) => void;
}

/** How long the zoom stays still before sharp pictures are asked for. */
const SETTLE = 150;

/** How long the view stays still before the tool is told where it is. */
const TELL_AFTER = 300;

export function usePages({
  pages,
  saved,
  onView,
}: {
  pages: readonly ViewPage[];
  /** How the view was left, as `onView` gave it, from the tab: read
   *  once, as the Viewer first draws. */
  saved?: unknown;
  /** Told how the view is left, a moment after it stops changing. */
  onView?: (view: ViewerView) => void;
}): Viewer {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((given: HTMLDivElement | null) => {
    scroller.current = given;
    setElement(given);
  }, []);
  // The pages may not have come yet: a page kept past their end is
  // brought back within them when they are laid out.
  const [start] = useState(() => readView(saved, Number.MAX_SAFE_INTEGER));
  const [zoom, setZoom] = useState<ZoomChoice>(start.zoom);
  const [strip, setStrip] = useState(start.strip);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  // The page last gone to, while the view stays where going took it.
  const [went, setWent] = useState<WentTo | null>(null);

  const scale = scaleFor(pages, zoom, view);
  const layout = useMemo(
    () => layoutOf(pages, scale, view),
    [pages, scale, view],
  );

  // The place the view shows, read as it scrolls; the layout it was last
  // shown in; and a zoom about a point waiting for its layout.
  const kept = useRef<ViewPlace>(start.place);
  const shown = useRef<ViewLayout>(layout);
  const anchor = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    // With no scroller there is no view: one that comes is measured anew,
    // and scrolled to the place kept.
    if (!element) {
      setView({ width: 0, height: 0 });
      return;
    }
    const measure = () =>
      setView((was) =>
        was.width === element.clientWidth && was.height === element.clientHeight
          ? was
          : { width: element.clientWidth, height: element.clientHeight },
      );
    const scrolled = () => {
      const now = { top: element.scrollTop, left: element.scrollLeft };
      // The place is read from the layout the scroll was made in.
      kept.current = placeAt(shown.current, now);
      setScroll(now);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    element.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      watcher.disconnect();
      element.removeEventListener('scroll', scrolled);
    };
  }, [element]);

  // A new layout (a zoom, a new width, pages changed) is scrolled to keep
  // what was in view: the spot under a pinch, or the place at the top.
  useLayoutEffect(() => {
    const element = scroller.current;
    const before = shown.current;
    if (!element || before === layout || layout.view.width <= 0) {
      shown.current = layout;
      return;
    }
    const from = { top: element.scrollTop, left: element.scrollLeft };
    const point = anchor.current;
    anchor.current = null;
    const to =
      point && before.view.width > 0 && before.boxes.length > 0
        ? zoomAbout(before, from, point, layout)
        : scrollTo(layout, kept.current);
    shown.current = layout;
    // The scroller has its new size from this draw; the scroll is set to
    // it now, and read back as the browser has it.
    element.scrollTop = to.top;
    element.scrollLeft = to.left;
    const now = { top: element.scrollTop, left: element.scrollLeft };
    kept.current = placeAt(layout, now);
    setScroll(now);
    setWent(null);
  }, [layout]);

  // Pictures are asked at the zoom once it stops changing; at first, as
  // soon as the view has a size. 0 until then.
  const [sharp, setSharp] = useState(0);
  useEffect(() => {
    if (view.width <= 0 || sharp === scale) return;
    const timer = setTimeout(() => setSharp(scale), sharp === 0 ? 0 : SETTLE);
    return () => clearTimeout(timer);
  }, [scale, sharp, view.width]);

  const drawn = useMemo(
    () => windowOf(layout, scroll.top),
    [layout, scroll.top],
  );
  const page = pageShown(layout, scroll.top, went);

  // What the handlers act on: always the latest, so keys and a pinch
  // between two draws act on what is there now.
  const latest = useRef({ layout, scale, zoom, pages });
  useLayoutEffect(() => {
    latest.current = { layout, scale, zoom, pages };
  });

  const middle = () => ({
    x: latest.current.layout.view.width / 2,
    y: latest.current.layout.view.height / 2,
  });

  const zoomTo = (next: ZoomChoice, about?: { x: number; y: number }) => {
    anchor.current = about ?? middle();
    // A fit keeps the place at the top: it is a new view, not a closer one.
    if (typeof next !== 'number') anchor.current = null;
    // Kept now, so a second pinch before the next draw starts from it.
    latest.current = {
      ...latest.current,
      zoom: next,
      scale: scaleFor(latest.current.pages, next, latest.current.layout.view),
    };
    setZoom(next);
  };

  // The same function on every draw, so thumbnails given it aren't drawn
  // again for it.
  const go = useCallback((to: number) => {
    const element = scroller.current;
    const now = latest.current.layout;
    if (!element || to < 0 || to >= now.boxes.length) return;
    element.scrollTop = scrollToPage(now, to);
    const top = element.scrollTop;
    kept.current = placeAt(now, { top, left: element.scrollLeft });
    setScroll({ top, left: element.scrollLeft });
    setWent({ page: to, top });
  }, []);

  // How the view is left, told a moment after it stops changing, and
  // when the Viewer goes.
  const tell = useRef(onView);
  useLayoutEffect(() => {
    tell.current = onView;
  });
  const telling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const said = useRef<() => void>(() => {});
  useEffect(() => {
    if (layout.view.width <= 0) return;
    const say = () => {
      said.current = () => {};
      tell.current?.({ zoom, place: kept.current, strip });
    };
    said.current = say;
    clearTimeout(telling.current);
    telling.current = setTimeout(say, TELL_AFTER);
  }, [zoom, strip, scroll, layout.view.width]);
  useEffect(
    () => () => {
      clearTimeout(telling.current);
      said.current();
    },
    [],
  );

  return {
    scroller: attach,
    element,
    layout,
    drawn,
    sharp,
    zoom,
    scale,
    most: scaleLimit(pages),
    page,
    count: pages.length,
    strip,
    setStrip,
    go,
    zoomTo,
    zoomBy: (by) => zoomTo(stepZoom(latest.current.scale, by)),
    pinch: (delta, about) =>
      zoomTo(pinched(latest.current.scale, delta), about),
  };
}

/** Whether the pages are wider than the view, so ← and → scroll across. */
export const isWide = (layout: ViewLayout) => maxScroll(layout).left > 0;

/** What a page is called to a screen reader: "Page 3 of 12", with the
 *  PDF's own number for it when it has one ("Page iv, 4 of 12"). */
export function pageWords(
  place: number,
  count: number,
  docs: ReadonlyMap<PdfId, PdfInfo>,
  pages: readonly BoardPage[],
): string {
  const each = pages[place];
  const own =
    each && each.doc !== null
      ? docs.get(each.doc)?.pages[each.page]?.label
      : undefined;
  const number = place + 1;
  return own && own !== String(number)
    ? `Page ${own}, ${number} of ${count}`
    : `Page ${number} of ${count}`;
}
