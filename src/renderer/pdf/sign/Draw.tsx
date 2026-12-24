// SPDX-License-Identifier: GPL-3.0-or-later
// Drawing a signature: a pad that takes a pointer, a trackpad or a pen, and
// for anyone who can't hold a button down while moving, a way to draw by
// clicking where a line starts and again where it ends. Every event the
// system coalesced is used, so fast lines stay round; the smoothing and the
// width are ink.ts's. The pad's canvas has at least twice as many pixels as
// it shows, so the ink is sharp on any screen.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { smallButton } from '../../toolkit/styles';
import {
  INK,
  type InkColour,
  type InkPoint,
  type InkState,
  type Shape,
  type Stroke,
  addStroke,
  clearInk,
  fitWithin,
  hasInk,
  inkedBox,
  shapesBox,
  strokeShapes,
  undoInk,
  withMargin,
} from './ink';
import { MAX_SIGNATURE_SIDE } from 'offlane-core/shared/pdf/signatures';
import { fitPicture } from '../../../shared/pdf/signatureSize';

/** How many canvas pixels a kept signature has for each pixel of the pad:
 *  enough to print sharply at the size a signature is placed. */
const KEPT_SCALE = 3;

/** The margin of clear space kept round a signature, in pad pixels. */
const MARGIN = 4;

/** A path of every shape, filled as one with the nonzero rule. */
function pathOf(shapes: readonly Shape[], scale: number, at = { x: 0, y: 0 }) {
  const path = new Path2D();
  for (const shape of shapes) {
    shape.forEach(([x, y], index) => {
      const [px, py] = [(x - at.x) * scale, (y - at.y) * scale];
      if (index === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    });
    path.closePath();
  }
  return path;
}

/** A canvas's picture as PNG bytes. */
function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((done, fail) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        fail(new Error('The signature couldn’t be made into a picture.'));
        return;
      }
      blob.arrayBuffer().then((bytes) => done(new Uint8Array(bytes)), fail);
    }, 'image/png');
  });
}

/** A canvas's picture as a PNG small enough to be kept, made smaller for
 *  that if it must be; or an error with the words to say it can't. */
export const fittedPng = (canvas: HTMLCanvasElement): Promise<Uint8Array> =>
  fitPicture(Math.max(canvas.width, canvas.height), (side) => {
    const { width, height } = fitWithin(canvas.width, canvas.height, side);
    if (width === canvas.width && height === canvas.height) {
      return canvasPng(canvas);
    }
    const smaller = document.createElement('canvas');
    smaller.width = width;
    smaller.height = height;
    const context = smaller.getContext('2d');
    if (context) context.imageSmoothingQuality = 'high';
    context?.drawImage(canvas, 0, 0, width, height);
    return canvasPng(smaller);
  });

/**
 * A canvas cut down to the ink on it, with a small margin, or null when
 * nothing on it can be seen. What a page keeps of a signature is only its
 * ink.
 */
export function trimmed(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const context = canvas.getContext('2d');
  if (!context || canvas.width === 0 || canvas.height === 0) return null;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const inked = inkedBox(data, canvas.width, canvas.height);
  if (!inked) return null;
  const box = withMargin(inked, 2, canvas.width, canvas.height);
  const out = document.createElement('canvas');
  out.width = box.width;
  out.height = box.height;
  out.getContext('2d')?.drawImage(canvas, -box.x, -box.y);
  return out;
}

/** The lines drawn, as a PNG in the given ink, cut to the ink; null when
 *  nothing is drawn. */
export async function drawnPng(
  strokes: readonly Stroke[],
  colour: InkColour,
): Promise<Uint8Array | null> {
  const shapes = strokes.flatMap((stroke) => strokeShapes(stroke));
  const box = shapesBox(shapes);
  if (!box) return null;
  const framed = {
    x: box.x - MARGIN,
    y: box.y - MARGIN,
    width: box.width + MARGIN * 2,
    height: box.height + MARGIN * 2,
  };
  const size = fitWithin(
    framed.width * KEPT_SCALE,
    framed.height * KEPT_SCALE,
    MAX_SIGNATURE_SIDE,
  );
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = INK[colour].css;
  context.fill(pathOf(shapes, size.width / framed.width, framed), 'nonzero');
  const cut = trimmed(canvas);
  return cut ? fittedPng(cut) : null;
}

/** Where a pointer event is on the pad, and when. */
function pointOf(event: PointerEvent, pad: DOMRect): InkPoint {
  return {
    x: event.clientX - pad.left,
    y: event.clientY - pad.top,
    t: event.timeStamp,
  };
}

export function Draw({
  ink,
  colour,
  onInk,
  label,
}: {
  ink: InkState;
  colour: InkColour;
  onInk: (next: InkState) => void;
  /** The sheet's name for what is being made, for screen readers:
   *  "signature" or "initials". */
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The pad's size in CSS pixels, and how many canvas pixels each has. */
  const [size, setSize] = useState({ width: 0, height: 0, scale: 2 });
  /** The line being drawn, as it grows; drawn on the next frame. */
  const live = useRef<InkPoint[] | null>(null);
  /** Where the pad was when the line started, so moves are measured from
   *  one place even if something scrolls. */
  const padAt = useRef<DOMRect | null>(null);
  const frame = useRef(0);
  const [drawing, setDrawing] = useState(false);
  const [byClicks, setByClicks] = useState(false);

  // The latest values for the frame callback, which outlives a render.
  const latest = useRef({ ink, colour, onInk });
  latest.current = { ink, colour, onInk };

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const rect = element.getBoundingClientRect();
      setSize({
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        scale: Math.max(2, window.devicePixelRatio || 1),
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** The shapes of every finished line; worked out once per change. */
  const finished = useMemo(
    () => ink.strokes.flatMap((stroke) => strokeShapes(stroke)),
    [ink.strokes],
  );

  const paint = () => {
    frame.current = 0;
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, element.width, element.height);
    context.fillStyle = INK[latest.current.colour].css;
    const shapes = live.current
      ? [...finished, ...strokeShapes(live.current)]
      : finished;
    context.fill(pathOf(shapes, size.scale), 'nonzero');
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;

  const paintSoon = () => {
    if (!frame.current)
      frame.current = requestAnimationFrame(() => paintRef.current());
  };

  // Drawn again whenever the lines, the colour or the pad's size change.
  useEffect(() => {
    paintRef.current();
  }, [finished, colour, size]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const start = (event: PointerEvent) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    padAt.current = rect;
    live.current = [pointOf(event, rect)];
    setDrawing(true);
    paintSoon();
  };

  const extend = (event: ReactPointerEvent) => {
    const points = live.current;
    const rect = padAt.current;
    if (!points || !rect) return;
    const native = event.nativeEvent;
    const all = native.getCoalescedEvents?.() ?? [];
    for (const one of all.length > 0 ? all : [native]) {
      points.push(pointOf(one, rect));
    }
    paintSoon();
  };

  const finish = (event?: PointerEvent) => {
    const points = live.current;
    live.current = null;
    padAt.current = null;
    setDrawing(false);
    if (!points) return;
    if (event && box.current) {
      points.push(pointOf(event, box.current.getBoundingClientRect()));
    }
    const { ink: now, onInk: tell } = latest.current;
    const next = addStroke(now, points);
    if (next !== now) tell(next);
    else paintSoon();
  };

  const cancel = () => {
    live.current = null;
    padAt.current = null;
    setDrawing(false);
    paintSoon();
  };

  // Escape drops the line being drawn, before the sheet sees it and closes.
  useEffect(() => {
    if (!drawing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [drawing]);

  // Turning drawing by clicks off, or switching it on, drops a line that
  // was half drawn the other way.
  useEffect(() => cancel, [byClicks]);

  const empty = !hasInk(ink) && !drawing;

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={box}
        className="relative h-44 w-full cursor-crosshair overflow-hidden rounded-xl bg-paper ring-1 ring-line"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-6 bottom-11 flex items-end gap-1.5 border-b border-paper-ink/15 text-[13px] text-paper-ink/65"
        >
          <span className="pb-0.5">✕</span>
          {empty && (
            <span className="pb-0.5">
              {byClicks
                ? 'Click to start a line, move, and click again to end it.'
                : 'Sign above the line.'}
            </span>
          )}
        </div>
        <canvas
          ref={canvas}
          width={size.width * size.scale}
          height={size.height * size.scale}
          role="img"
          aria-label={
            hasInk(ink)
              ? `Your ${label}, drawn in ${ink.strokes.length === 1 ? 'one line' : `${ink.strokes.length} lines`}.`
              : `A pad to draw your ${label} on. It is empty.`
          }
          className="absolute inset-0 size-full touch-none"
          onPointerDown={(event) => {
            if (byClicks || event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            start(event.nativeEvent);
          }}
          onPointerMove={(event) => {
            if (!live.current) return;
            extend(event);
          }}
          onPointerUp={(event) => {
            if (event.button !== 0) return;
            if (!byClicks) {
              if (live.current) finish(event.nativeEvent);
              return;
            }
            if (live.current) finish(event.nativeEvent);
            else start(event.nativeEvent);
          }}
          onPointerCancel={() => {
            if (!byClicks) cancel();
          }}
          onLostPointerCapture={() => {
            // A line that lost its pointer (the window lost focus, say)
            // keeps what was drawn of it.
            if (!byClicks && live.current) finish();
          }}
        />
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={`${smallButton} disabled:text-ink-faint`}
          disabled={ink.past.length === 0}
          onClick={() => onInk(undoInk(ink))}
          title="Undo (⌘Z)"
        >
          Undo
        </button>
        <button
          type="button"
          className={`${smallButton} disabled:text-ink-faint`}
          disabled={!hasInk(ink)}
          onClick={() => onInk(clearInk(ink))}
        >
          Clear
        </button>
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-ink-soft">
          <input
            type="checkbox"
            className="accent-brand"
            checked={byClicks}
            onChange={(event) => setByClicks(event.target.checked)}
          />
          Draw by Clicking
        </label>
      </div>
    </div>
  );
}
