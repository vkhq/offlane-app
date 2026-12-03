// Choosing pages by drawing a rectangle on the Board's background. The
// rectangle is in the Board's own pixels, so it stays on the pages it
// started on while the Board scrolls under it; held near the top or bottom
// of the view, it scrolls the Board, faster nearer the edge. A press on the
// background that doesn't move chooses nothing, as in the Finder.

import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { Board, Box } from 'offlane-core/shared/pdf/board';
import { edgeSpeed } from '../../../shared/pdf/grid';
import {
  type Rect,
  marquee,
  rectFrom,
  selectNone,
} from '../../../shared/pdf/select';

/** How far the pointer moves before a press becomes a marquee. */
const START_DISTANCE = 4;

interface Drawing {
  pointer: number;
  /** The Board as the marquee began. */
  start: Board;
  /** Where it began, in the Board's pixels. */
  from: { x: number; y: number };
  /** Where the pointer is now, in the window's pixels. */
  at: { x: number; y: number };
  add: boolean;
  moved: boolean;
  frame: number;
}

export interface Marquee {
  /** The rectangle being drawn, in the Board's pixels. */
  rect: Rect | null;
  handlers: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: () => void;
    onLostPointerCapture: () => void;
  };
  /** Esc while drawing: puts the choice back as it was. True if a
   *  marquee was being drawn. */
  cancel: () => boolean;
}

export function useMarquee({
  scroller,
  board,
  boxes,
  onBoard,
  adds = false,
}: {
  scroller: RefObject<HTMLElement | null>;
  board: Board;
  boxes: readonly Box[];
  onBoard: (board: Board) => void;
  /** A rectangle always adds to what is chosen, and a press on the
   *  background clears nothing, as when choosing is marking. */
  adds?: boolean;
}): Marquee {
  const [rect, setRect] = useState<Rect | null>(null);
  const drawing = useRef<Drawing | null>(null);
  // What the pointer's handlers and the scrolling frames work with: always
  // the latest, so a marquee that outlives a draw never chooses from an
  // old Board.
  const latest = useRef({ board, boxes, onBoard, adds });
  useLayoutEffect(() => {
    latest.current = { board, boxes, onBoard, adds };
  });

  /** A point in the window, in the Board's own pixels. */
  const inBoard = (x: number, y: number) => {
    const element = scroller.current;
    if (!element) return { x, y };
    const edge = element.getBoundingClientRect();
    return {
      x: x - edge.left + element.scrollLeft,
      y: y - edge.top + element.scrollTop,
    };
  };

  const update = (now: Drawing) => {
    // The pages changed while drawing (a key removed some, say): the
    // marquee ends, as choosing from the Board it began on would bring
    // back what was changed.
    if (latest.current.board.pages !== now.start.pages) {
      stop();
      return;
    }
    const to = inBoard(now.at.x, now.at.y);
    const drawn = rectFrom(now.from, to);
    setRect(drawn);
    latest.current.onBoard(
      marquee(now.start, drawn, latest.current.boxes, now.add),
    );
  };

  const stop = () => {
    const now = drawing.current;
    if (!now) return null;
    cancelAnimationFrame(now.frame);
    drawing.current = null;
    setRect(null);
    const element = scroller.current;
    if (element?.hasPointerCapture(now.pointer))
      element.releasePointerCapture(now.pointer);
    return now;
  };

  // Each frame while drawing, the Board scrolls if the pointer is near an
  // edge, and the rectangle follows the pages under it.
  const tick = () => {
    const now = drawing.current;
    const element = scroller.current;
    if (!now || !element) return;
    if (now.moved) {
      const edge = element.getBoundingClientRect();
      const speed = edgeSpeed(now.at.y, edge.top, edge.bottom);
      if (speed !== 0) {
        const before = element.scrollTop;
        element.scrollTop += speed;
        if (element.scrollTop !== before) update(now);
      }
    }
    now.frame = requestAnimationFrame(tick);
  };

  // Leaving the window, or the Board going, ends a marquee; nothing is
  // left half drawn.
  useEffect(() => {
    const end = () => void stop();
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('blur', end);
      end();
    };
    // `stop` reads only refs, so the one from the first draw is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlers: Marquee['handlers'] = {
    onPointerDown: (event) => {
      const element = scroller.current;
      if (event.button !== 0 || event.ctrlKey || !element) return;
      // Pages and their buttons are clicked, not drawn round.
      if ((event.target as Element).closest('[data-page]')) return;
      // A press on the scroll bar scrolls.
      const edge = element.getBoundingClientRect();
      if (event.clientX >= edge.left + element.clientWidth) return;
      stop();
      element.setPointerCapture(event.pointerId);
      const now: Drawing = {
        pointer: event.pointerId,
        start: latest.current.board,
        from: inBoard(event.clientX, event.clientY),
        at: { x: event.clientX, y: event.clientY },
        add: latest.current.adds || event.metaKey || event.shiftKey,
        moved: false,
        frame: 0,
      };
      now.frame = requestAnimationFrame(tick);
      drawing.current = now;
    },
    onPointerMove: (event) => {
      const now = drawing.current;
      if (!now || event.pointerId !== now.pointer) return;
      now.at = { x: event.clientX, y: event.clientY };
      if (!now.moved) {
        const from = inBoard(event.clientX, event.clientY);
        if (
          Math.hypot(from.x - now.from.x, from.y - now.from.y) < START_DISTANCE
        )
          return;
        now.moved = true;
      }
      update(now);
    },
    onPointerUp: (event) => {
      const now = drawing.current;
      if (!now || event.pointerId !== now.pointer) return;
      stop();
      if (!now.moved && !now.add) {
        const none = selectNone(latest.current.board);
        if (none !== latest.current.board) latest.current.onBoard(none);
      }
    },
    onPointerCancel: () => void stop(),
    onLostPointerCapture: () => void stop(),
  };

  const cancel = () => {
    const now = stop();
    if (!now) return false;
    if (now.moved && latest.current.board.pages === now.start.pages)
      latest.current.onBoard(now.start);
    return true;
  };

  return { rect, handlers, cancel };
}
