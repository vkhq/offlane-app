// SPDX-License-Identifier: GPL-3.0-or-later
// Crop Pages' work: the pages to crop laid on each other by their top left
// corners, each drawn so that what is on all of them shows through, and
// one box over them all. The part outside the box is dimmed. The box is
// moved by dragging it, resized by its grips, drawn afresh by dragging
// anywhere else, and set back to the whole page by a double click; with
// the keys, the arrows move it and ⌥ and the arrows resize it. A drag
// snaps to the pages' edges and middles; ⌘ places it freely.

import { useLayoutEffect, useRef, useState } from 'react';

import type { Box } from 'offlane-core/shared/pdf/jobs';
import { widthFor } from 'offlane-core/shared/pdf/pageUrl';
import { snapMove } from 'offlane-core/shared/pdf/snap';
import type { PdfId } from 'offlane-core/shared/pdf/types';
import { Handles, snapNear, useDrag, usePagePicture } from '../../pdfParts';
import {
  MIN_CROP,
  type Size,
  boxKey,
  keptIn,
  marginsOf,
  wholeOf,
} from 'offlane-core/tools/pdf/crop-pdf/work';

/** Room round the pages, in CSS pixels, for the grips and the shadow. */
const ROOM = 32;

export interface StackProps {
  doc: PdfId;
  version: number;
  /** The pages laid on each other, from 0. */
  pages: readonly number[];
  /** Every page's size as seen, by page. */
  sizes: readonly Size[];
  /** How large they are laid on each other. */
  size: Size;
  /** The box, within `size`. */
  box: Box;
  /** The box was changed by something named `words`: "Move Box". */
  onChange: (box: Box, words: string) => void;
  /** What the pages are called, for a screen reader: "Pages 1 to 12". */
  label: string;
  /** Under the pages: "12 of 120 pages, laid on each other". */
  caption: string;
}

export function Stack({
  doc,
  version,
  pages,
  sizes,
  size,
  box,
  onChange,
  label,
  caption,
}: StackProps) {
  const area = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () =>
      setRoom({ width: element.clientWidth, height: element.clientHeight });
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    measure();
    return () => watch.disconnect();
  }, []);

  const [pw, ph] = size;
  const scale = Math.max(
    0.01,
    Math.min((room.width - ROOM * 2) / pw, (room.height - ROOM * 2) / ph),
  );
  const left = (room.width - pw * scale) / 2;
  const top = (room.height - ph * scale) / 2;

  // While a drag goes on, the box it would leave.
  const [live, setLive] = useState<Box | null>(null);
  const shown = live ?? box;

  const moved = (start: Box, dx: number, dy: number, free: boolean) =>
    snapMove(
      [start[0] + dx / scale, start[1] + dy / scale, start[2], start[3]],
      size,
      [],
      snapNear(scale, free),
      false,
    ).box;
  const move = useDrag<Box>({
    start: (event) => {
      event.preventDefault();
      return box;
    },
    move: (start, dx, dy, event) =>
      setLive(moved(start, dx, dy, event.metaKey)),
    end: (start, dx, dy, event) => {
      setLive(null);
      onChange(moved(start, dx, dy, event.metaKey), 'Move Box');
    },
    cancel: () => setLive(null),
  });

  // A drag anywhere off the box draws it afresh, from where it began.
  const pointAt = (x: number, y: number): [number, number] => {
    const rect = area.current?.getBoundingClientRect();
    const px = (x - (rect?.left ?? 0) - left) / scale;
    const py = (y - (rect?.top ?? 0) - top) / scale;
    return [Math.min(pw, Math.max(0, px)), Math.min(ph, Math.max(0, py))];
  };
  const drawn = (from: [number, number], x: number, y: number): Box => {
    const to = pointAt(x, y);
    return keptIn(
      [
        Math.min(from[0], to[0]),
        Math.min(from[1], to[1]),
        Math.abs(to[0] - from[0]),
        Math.abs(to[1] - from[1]),
      ],
      size,
    );
  };
  const draw = useDrag<[number, number]>({
    start: (event) => {
      event.preventDefault();
      return pointAt(event.clientX, event.clientY);
    },
    move: (from, _dx, _dy, event) =>
      setLive(drawn(from, event.clientX, event.clientY)),
    end: (from, _dx, _dy, event) => {
      setLive(null);
      const made = drawn(from, event.clientX, event.clientY);
      // A press that barely moved isn't a box anyone meant.
      if (made[2] > MIN_CROP && made[3] > MIN_CROP) onChange(made, 'Draw Box');
    },
    cancel: () => setLive(null),
  });

  const onKeyDown = (event: React.KeyboardEvent) => {
    const next = boxKey(
      {
        key: event.key,
        shift: event.shiftKey,
        alt: event.altKey,
        meta: event.metaKey,
      },
      box,
      size,
    );
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(next, event.altKey ? 'Resize Box' : 'Move Box');
  };

  const [x, y, w, h] = shown;
  const margins = marginsOf(shown, size);
  const boxWords =
    `Crop box: ${margins.top} mm from the top, ${margins.bottom} from the ` +
    `bottom, ${margins.left} from the left and ${margins.right} from the right.`;
  const ready = room.width > 0 && room.height > 0;

  return (
    <div
      ref={area}
      className="relative h-full min-h-0 overflow-hidden bg-group select-none"
    >
      {ready && (
        <div
          role="group"
          aria-label={label}
          onPointerDown={draw}
          className="absolute cursor-crosshair"
          style={{ left, top, width: pw * scale, height: ph * scale }}
        >
          {sheetsOf(pages, sizes).map((page) => (
            <div
              key={`sheet-${page}`}
              className="absolute top-0 left-0 bg-white shadow-float ring-1 ring-black/10"
              style={{
                width: (sizes[page]?.[0] ?? pw) * scale,
                height: (sizes[page]?.[1] ?? ph) * scale,
              }}
            />
          ))}
          {pages.map((page) => (
            <StackPicture
              key={`picture-${page}`}
              doc={doc}
              page={page}
              version={version}
              width={(sizes[page]?.[0] ?? pw) * scale}
              height={(sizes[page]?.[1] ?? ph) * scale}
              faint={pages.length > 1}
            />
          ))}
          {/* What is cut, dimmed: above, below, and either side. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-full bg-black/40"
            style={{ height: y * scale }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 w-full bg-black/40"
            style={{ height: Math.max(0, ph - y - h) * scale }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 bg-black/40"
            style={{ top: y * scale, width: x * scale, height: h * scale }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bg-black/40"
            style={{
              top: y * scale,
              width: Math.max(0, pw - x - w) * scale,
              height: h * scale,
            }}
          />
          <div
            role="group"
            tabIndex={0}
            aria-label={boxWords}
            aria-roledescription="box"
            title="Drag to move · ⌥ and the arrows resize · Double-click for the whole page"
            onPointerDown={move}
            onDoubleClick={() => onChange(wholeOf(size), 'Reset Box')}
            onKeyDown={onKeyDown}
            className="absolute cursor-move outline-none focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-accent"
            style={{
              left: x * scale,
              top: y * scale,
              width: w * scale,
              height: h * scale,
            }}
          >
            <Handles
              box={box}
              size={size}
              scale={scale}
              keepShape={false}
              targets={[]}
              onLive={(snapped) => setLive(snapped?.box ?? null)}
              onDone={(done) => onChange(done, 'Resize Box')}
            />
          </div>
        </div>
      )}
      <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[12px] text-ink-soft">
        {caption}
      </p>
    </div>
  );
}

/** The pages' sheets in the order they are drawn: the largest first, so
 *  each smaller one lies on top and its edge can be seen. */
function sheetsOf(pages: readonly number[], sizes: readonly Size[]) {
  const area = (page: number) =>
    (sizes[page]?.[0] ?? 0) * (sizes[page]?.[1] ?? 0);
  return [...pages].sort((a, b) => area(b) - area(a));
}

/** One page's picture in the stack: where pages lie on each other, what
 *  is on each shows through, as ink on tracing paper would. */
function StackPicture({
  doc,
  page,
  version,
  width,
  height,
  faint,
}: {
  doc: PdfId;
  page: number;
  version: number;
  width: number;
  height: number;
  faint: boolean;
}) {
  const picture = usePagePicture({
    doc,
    page,
    version,
    width: widthFor(width, window.devicePixelRatio || 1),
    priority: 'visible',
  });
  if (!picture.url || picture.state === 'failed') return null;
  return (
    <img
      key={picture.attempt}
      src={picture.url}
      alt=""
      draggable={false}
      onLoad={picture.onLoad}
      onError={picture.onError}
      className={`pointer-events-none absolute top-0 left-0 mix-blend-multiply ${faint ? 'opacity-60' : ''}`}
      style={{ width, height }}
    />
  );
}
