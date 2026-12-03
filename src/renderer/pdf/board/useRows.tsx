// The Board's rows, measured from the pages' shapes and the Board's width,
// and which of them are near enough to the view to be drawn. Where the
// rows go is worked out in `gridOf`; this follows the Board's size and
// scrolling, and keeps the page at the top in place when the pages change
// size or the Board changes width.

import {
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import {
  type Grid,
  type GridWindow,
  gridOf,
  pageAtTop,
  scrollToShow,
  topOfPage,
  windowOf,
} from '../../../shared/pdf/grid';
import type { ThumbHeight } from '../../../shared/pdf/thumb';

export interface Rows {
  grid: Grid;
  /** The pages to draw. */
  drawn: GridWindow;
  /** Scrolls just far enough to show the page at `place` whole. */
  reveal: (place: number) => void;
}

export function useRows(
  scroller: RefObject<HTMLElement | null>,
  pages: readonly BoardPage[],
  height: ThumbHeight,
): Rows {
  const [view, setView] = useState({ width: 0, height: 0 });
  const [top, setTop] = useState(0);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () =>
      setView((was) =>
        was.width === element.clientWidth && was.height === element.clientHeight
          ? was
          : { width: element.clientWidth, height: element.clientHeight },
      );
    const scrolled = () => setTop(element.scrollTop);
    measure();
    scrolled();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    element.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      watcher.disconnect();
      element.removeEventListener('scroll', scrolled);
    };
  }, [scroller]);

  const grid = useMemo(
    () => gridOf(pages, view.width, height),
    [pages, view.width, height],
  );

  // The page at the top of the view, and the size and width it was found
  // at. When either changes the rows are laid out again, and the view goes
  // back to that page, rather than to wherever its old scroll now lands.
  const kept = useRef({ width: view.width, height, page: 0 });
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const was = kept.current;
    // Where the view is scrolled to, as the last scroll said: reading it
    // from the element would make the browser lay out the page again at
    // once, on every frame of a scroll.
    let at = top;
    if (
      (was.width !== view.width || was.height !== height) &&
      element.scrollTop > 0
    ) {
      element.scrollTop = topOfPage(grid, was.page);
      at = element.scrollTop;
      setTop(at);
    }
    kept.current = { width: view.width, height, page: pageAtTop(grid, at) };
  }, [scroller, grid, view.width, height, top]);

  const drawn = useMemo(
    () => windowOf(grid, top, view.height),
    [grid, top, view.height],
  );

  const reveal = (place: number) => {
    const element = scroller.current;
    if (!element) return;
    const to = scrollToShow(
      grid,
      place,
      element.scrollTop,
      element.clientHeight,
    );
    if (to !== element.scrollTop) element.scrollTop = to;
  };

  return { grid, drawn, reveal };
}
