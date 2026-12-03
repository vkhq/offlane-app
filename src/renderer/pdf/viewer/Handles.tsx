// The frame round a chosen thing on a page, with grips at its corners to
// resize it (and at its sides, for a box, which may change shape), and the
// pointer gesture that moving and resizing share. A drag snaps to the
// page's edges and middles and to the tool's targets; holding ⌘ while
// dragging places it freely. Esc during a drag puts it back.
//
// Grips are for the pointer only: the keys resize with ⌥ and the arrows
// (see `thingKey`), so they are hidden from screen readers.

import { useEffect, useLayoutEffect, useRef } from 'react';

import type { Box } from 'offlane-core/shared/pdf/jobs';
import { MIN_SIDE, type Size } from 'offlane-core/shared/pdf/place';
import {
  type Grip,
  SNAP_PIXELS,
  type SnapTarget,
  type Snapped,
  snapResize,
} from 'offlane-core/shared/pdf/snap';

/** How far, in CSS pixels, a pointer must go before a press is a drag:
 *  less is a click, and moves nothing. */
export const DRAG_START = 3;

export interface Drag<T> {
  /** Starts a drag from a press, with what it needs to remember; or null
   *  when this press isn't one. */
  start: (event: React.PointerEvent) => T | null;
  /** The pointer is `dx`, `dy` CSS pixels from where it was pressed. */
  move: (state: T, dx: number, dy: number, event: PointerEvent) => void;
  /** It was let go there. Not called for a press that never became a
   *  drag. */
  end: (state: T, dx: number, dy: number, event: PointerEvent) => void;
  /** It was put back: Esc, the pointer taken by the system, or the
   *  screen going. */
  cancel: (state: T) => void;
}

/**
 * A press that may become a drag: its `onPointerDown`. While it lasts, the
 * pointer and Esc are followed on the window, so a drag that leaves the
 * page or the window still ends. Only one at a time.
 */
export function useDrag<T>(drag: Drag<T>) {
  const latest = useRef(drag);
  useLayoutEffect(() => {
    latest.current = drag;
  });
  const stop = useRef<(() => void) | null>(null);
  // A drag under way when the screen goes is put back.
  useEffect(() => () => stop.current?.(), []);

  return (event: React.PointerEvent) => {
    if (event.button !== 0 || stop.current) return;
    const state = latest.current.start(event);
    if (state === null) return;
    event.stopPropagation();
    const { pointerId, clientX: x0, clientY: y0 } = event;
    let dragging = false;
    const finish = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onCancel);
      stop.current = null;
    };
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      const dx = move.clientX - x0;
      const dy = move.clientY - y0;
      if (!dragging && Math.hypot(dx, dy) < DRAG_START) return;
      dragging = true;
      move.preventDefault();
      latest.current.move(state, dx, dy, move);
    };
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      finish();
      if (dragging)
        latest.current.end(state, up.clientX - x0, up.clientY - y0, up);
    };
    const onCancel = () => {
      finish();
      if (dragging) latest.current.cancel(state);
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return;
      // Esc puts the drag back, and does nothing else.
      key.preventDefault();
      key.stopPropagation();
      onCancel();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onCancel);
    stop.current = onCancel;
  };
}

/** How near a drag snaps, in points, at `scale`: none with ⌘ held. */
export const snapNear = (scale: number, free: boolean) =>
  free ? 0 : SNAP_PIXELS / (scale > 0 ? scale : 1);

const CORNERS: readonly Grip[] = ['nw', 'ne', 'sw', 'se'];
const SIDES: readonly Grip[] = ['n', 'e', 's', 'w'];

/** Where each grip sits on the frame, and the pointer it shows. */
const GRIP_CLASS: Record<Grip, string> = {
  nw: '-top-2 -left-2 cursor-nwse-resize',
  ne: '-top-2 -right-2 cursor-nesw-resize',
  sw: '-bottom-2 -left-2 cursor-nesw-resize',
  se: '-right-2 -bottom-2 cursor-nwse-resize',
  n: '-top-2 left-1/2 -translate-x-1/2 cursor-ns-resize',
  s: '-bottom-2 left-1/2 -translate-x-1/2 cursor-ns-resize',
  e: 'top-1/2 -right-2 -translate-y-1/2 cursor-ew-resize',
  w: 'top-1/2 -left-2 -translate-y-1/2 cursor-ew-resize',
};

export interface HandlesProps {
  /** The thing's box, in points, as it is before this resize. */
  box: Box;
  /** Its page's size as seen, in points. */
  size: Size;
  scale: number;
  keepShape: boolean;
  targets: readonly SnapTarget[];
  /** Told the box while a grip is dragged, and null when it ends. */
  onLive: (snapped: Snapped | null) => void;
  /** Told the box a grip was let go at. */
  onDone: (box: Box) => void;
}

/**
 * The frame round a chosen thing and its grips, drawn inside the thing's
 * own element so it moves with it. A thing that keeps its shape has a grip
 * at each corner; a box has one on each side too.
 */
export function Handles({
  box,
  size,
  scale,
  keepShape,
  targets,
  onLive,
  onDone,
}: HandlesProps) {
  const last = useRef<Box>(box);
  const press = useDrag<Grip>({
    start: (event) => {
      const grip = (event.currentTarget as HTMLElement).dataset.grip as
        | Grip
        | undefined;
      if (!grip) return null;
      // The press is the grip's: the thing under it doesn't start moving.
      event.preventDefault();
      last.current = box;
      return grip;
    },
    move: (grip, dx, dy, event) => {
      const s = scale > 0 ? scale : 1;
      const snapped = snapResize(
        box,
        grip,
        [dx / s, dy / s],
        size,
        targets,
        snapNear(scale, event.metaKey),
        keepShape,
        MIN_SIDE,
      );
      last.current = snapped.box;
      onLive(snapped);
    },
    end: () => {
      onLive(null);
      onDone(last.current);
    },
    cancel: () => onLive(null),
  });

  const grips = keepShape ? CORNERS : [...CORNERS, ...SIDES];
  return (
    <div className="pointer-events-none absolute inset-0 ring-2 ring-brand">
      {grips.map((grip) => (
        <span
          key={grip}
          data-grip={grip}
          aria-hidden="true"
          onPointerDown={press}
          className={`pointer-events-auto absolute grid size-4 place-items-center ${GRIP_CLASS[grip]}`}
        >
          <span className="size-2.5 rounded-full bg-white shadow-float ring-2 ring-brand" />
        </span>
      ))}
    </div>
  );
}
