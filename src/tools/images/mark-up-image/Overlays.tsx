import type { PointerEvent } from 'react';

import type { Box, Mark, Measure } from 'offlane-core/shared/images/markup';
import {
  frameOf,
  type HandleId,
  handlesOf,
  sidesOf,
} from '../../../shared/markup/geometry';

/** Where a handle sits on a frame, as shares across and down it. */
const at = (handle: HandleId): [number, number] => {
  const [sx, sy] = sidesOf(handle);
  return [(sx + 1) / 2, (sy + 1) / 2];
};

/** A handle's cursor, by the sides it moves. */
const cursors: Record<string, string> = {
  n: 'cursor-ns-resize',
  s: 'cursor-ns-resize',
  e: 'cursor-ew-resize',
  w: 'cursor-ew-resize',
  ne: 'cursor-nesw-resize',
  sw: 'cursor-nesw-resize',
  nw: 'cursor-nwse-resize',
  se: 'cursor-nwse-resize',
  from: 'cursor-move',
  to: 'cursor-move',
};

/** A handle: a small round knob, the brand's colour round white, with a
 *  larger unseen area to grab it by. */
const knob =
  'absolute size-3 -translate-1/2 rounded-full border-2 border-accent bg-white shadow-sm before:absolute before:-inset-2 before:content-[""]';

/**
 * The mark picked, outlined at the zoom shown, with its handles: a line's
 * two ends, or its frame's corners and sides (only corners for text and
 * steps, which keep their shape). Pressing a handle starts a resize; the
 * keyboard resizes with Option and the arrow keys, so the handles are for
 * the pointer only and a screen reader skips them.
 */
export function Picked({
  mark,
  zoom,
  measure,
  onHandle,
}: {
  mark: Mark;
  zoom: number;
  measure: Measure;
  onHandle: (handle: HandleId, event: PointerEvent<HTMLElement>) => void;
}) {
  const [x, y, w, h] = frameOf(mark, measure);
  const ends = mark.kind === 'arrow' || mark.kind === 'line';
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {!ends && (
        <div
          className="absolute rounded-xs outline-[1.5px] outline-offset-2 outline-accent outline-dashed"
          style={{
            left: x * zoom,
            top: y * zoom,
            width: w * zoom,
            height: h * zoom,
          }}
        />
      )}
      {handlesOf(mark.kind).map((handle) => {
        const place = ends
          ? (mark as Extract<Mark, { from: unknown }>)[handle as 'from' | 'to']
          : [x + at(handle)[0] * w, y + at(handle)[1] * h];
        return (
          <div
            key={handle}
            onPointerDown={(event) => onHandle(handle, event)}
            className={`pointer-events-auto ${knob} ${cursors[handle]}`}
            style={{ left: place[0] * zoom, top: place[1] * zoom }}
          />
        );
      })}
    </div>
  );
}

/**
 * The crop being set: what is left out dimmed, the part kept clear with a
 * handle at each corner and side. Dragging inside it moves it; dragging
 * elsewhere draws a new one (the stage does that).
 */
export function CropFrame({
  crop,
  zoom,
  onHandle,
}: {
  crop: Box;
  zoom: number;
  onHandle: (
    handle: HandleId | 'move',
    event: PointerEvent<HTMLElement>,
  ) => void;
}) {
  const [x, y, w, h] = crop;
  const handles: HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div
        onPointerDown={(event) => onHandle('move', event)}
        className="pointer-events-auto absolute cursor-move shadow-[0_0_0_9999px_rgb(0_0_0/0.45)] outline-2 outline-white"
        style={{
          left: x * zoom,
          top: y * zoom,
          width: w * zoom,
          height: h * zoom,
        }}
      >
        {/* Thirds, to help place what is kept. */}
        <div className="absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="border-[0.5px] border-white/40" />
          ))}
        </div>
        {handles.map((handle) => (
          <div
            key={handle}
            onPointerDown={(event) => {
              event.stopPropagation();
              onHandle(handle, event);
            }}
            className={`${knob} ${cursors[handle]}`}
            style={{
              left: `${at(handle)[0] * 100}%`,
              top: `${at(handle)[1] * 100}%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
