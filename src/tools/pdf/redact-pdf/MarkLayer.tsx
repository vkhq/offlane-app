// SPDX-License-Identifier: GPL-3.0-or-later
// How places are marked on the Viewer's pages, and what redacting them will
// take. A drag that starts on a page's words selects them as text does, and
// letting go marks them, a box for each line; a drag that starts anywhere
// else on a page, or with ⌥ held, draws a box. Marks themselves are things
// placed in the Viewer (see Things.tsx), so they move, resize, repeat and
// undo as Sign's do.
//
// Drawn under the marks: the whole of each word a mark touches, as a word
// is redacted whole, lightly; and, in the preview, black, as the new file
// will show it, with nothing under it to select.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Box } from 'offlane-core/shared/pdf/jobs';
import {
  type Size,
  pageUnder,
  pointOn,
  toPixels,
} from 'offlane-core/shared/pdf/place';
import type { ViewBox } from 'offlane-core/shared/pdf/view';
import type { ViewerState } from '../../pdfParts';
import { drawnBox } from 'offlane-core/tools/pdf/redact-pdf/work';

/** Where a box is being drawn: its page, where the drag began on it, and
 *  the box so far. */
interface Drawing {
  page: number;
  from: [number, number];
  box: Box | null;
}

export function MarkLayer({
  viewer,
  sizes,
  taken,
  preview,
  off,
  onDraw,
  onSelect,
}: {
  viewer: ViewerState;
  /** Each page's size as seen, in points. */
  sizes: readonly Size[];
  /** The boxes of the words the marks take, by page. */
  taken: ReadonlyMap<number, readonly Box[]>;
  /** Show what the new file will: black where anything is taken. */
  preview: boolean;
  /** Nothing can be marked now: something is being placed, or a save is
   *  under way. */
  off: boolean;
  /** A box drawn on a page, in points. */
  onDraw: (page: number, box: Box) => void;
  /** Words selected, by page: their places in each page's words. */
  onSelect: (picked: Map<number, Set<number>>) => void;
}) {
  const { element, layout, drawn } = viewer;
  const { scale, boxes } = layout;
  const layer = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null);

  const latest = useRef({
    scale,
    boxes,
    sizes,
    preview,
    off,
    onDraw,
    onSelect,
  });
  useLayoutEffect(() => {
    latest.current = { scale, boxes, sizes, preview, off, onDraw, onSelect };
  });

  useEffect(() => {
    if (!element) return;
    /** A point on screen as a page and a place on it, in points. */
    const pointAt = (x: number, y: number, page?: number) => {
      const { boxes: now, scale: at } = latest.current;
      const rect = layer.current?.getBoundingClientRect();
      if (!rect) return null;
      const point = { x: x - rect.left, y: y - rect.top };
      const on = page ?? pageUnder(now, point);
      if (on < 0 || !now[on]) return null;
      return { page: on, at: pointOn(point, now[on], at) };
    };

    // Whether the press under way draws a box, so the browser doesn't
    // start a selection of its own; and whether it is selecting words.
    let drawingNow = false;
    let selecting = false;
    let stop = () => {};

    const onDown = (event: PointerEvent) => {
      const now = latest.current;
      // ⌃-click opens a menu on a Mac, and ⌘ is the keys' own.
      if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
      if (now.preview || now.off) return;
      const target = event.target as Element | null;
      // Marks take their own presses; only presses on a page mark.
      if (!target || target.closest('[data-thing]')) return;
      const page = target.closest('[role="group"]');
      if (!page || !element.contains(page)) return;
      if (target.closest('[data-word]') && !event.altKey) {
        selecting = true;
        return;
      }
      const start = pointAt(event.clientX, event.clientY);
      if (!start) return;
      drawingNow = true;
      document.getSelection()?.removeAllRanges();
      const from: [number, number] = [start.at[0], start.at[1]];
      setDrawing({ page: start.page, from, box: null });
      const size = () => latest.current.sizes[start.page] ?? [0, 0];
      const onMove = (move: PointerEvent) => {
        const to = pointAt(move.clientX, move.clientY, start.page);
        if (!to) return;
        setDrawing({
          page: start.page,
          from,
          box: drawnBox(from, to.at, size()),
        });
      };
      const onUp = (up: PointerEvent) => {
        const to = pointAt(up.clientX, up.clientY, start.page);
        const box = to ? drawnBox(from, to.at, size()) : null;
        stop();
        if (box) latest.current.onDraw(start.page, box);
      };
      const onCancel = () => stop();
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== 'Escape') return;
        key.preventDefault();
        key.stopPropagation();
        stop();
      };
      stop = () => {
        drawingNow = false;
        setDrawing(null);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        stop = () => {};
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
    };

    const onSelectStart = (event: Event) => {
      if (drawingNow) event.preventDefault();
    };

    // Letting go of a selection marks it: on the next frame, once the
    // browser has settled where the selection ends.
    let frame = 0;
    const onUp = () => {
      if (!selecting) return;
      selecting = false;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const picked = selectedWords(element, latest.current.boxes);
        if (picked.size === 0) return;
        document.getSelection()?.removeAllRanges();
        latest.current.onSelect(picked);
      });
    };

    element.addEventListener('pointerdown', onDown);
    element.addEventListener('selectstart', onSelectStart);
    window.addEventListener('pointerup', onUp);
    return () => {
      stop();
      cancelAnimationFrame(frame);
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('selectstart', onSelectStart);
      window.removeEventListener('pointerup', onUp);
    };
  }, [element]);

  // Only the pages drawn have their taken words drawn.
  const shown: number[] = [];
  for (let page = drawn.first; page < drawn.last; page++) shown.push(page);

  return (
    <div
      ref={layer}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
    >
      {shown.flatMap((page) => {
        const box = boxes[page];
        if (!box) return [];
        return (taken.get(page) ?? []).map((word, i) => {
          const rect = toPixels(word, box, scale);
          return (
            <div
              key={`${page}-${i}`}
              className={`absolute ${
                preview ? 'pointer-events-auto bg-black' : 'bg-red-600/15'
              }`}
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.w,
                height: rect.h,
              }}
            />
          );
        });
      })}
      {drawing?.box && boxes[drawing.page] && (
        <DrawnBox rect={toPixels(drawing.box, boxes[drawing.page], scale)} />
      )}
    </div>
  );
}

function DrawnBox({ rect }: { rect: ViewBox }) {
  return (
    <div
      className="absolute border-2 border-red-600 bg-red-600/15"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
    />
  );
}

/**
 * The words the selection takes in within `element`, by page: each word's
 * place in its page's words, as the Viewer's text layer numbers them. A
 * word the selection only touches at its very end, or its very start, isn't
 * taken. Pages are told apart by where each word is: a text layer lies
 * over its page.
 */
function selectedWords(
  element: HTMLElement,
  boxes: readonly ViewBox[],
): Map<number, Set<number>> {
  const picked = new Map<number, Set<number>>();
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return picked;
  }
  const range = selection.getRangeAt(0);
  const pages = [...element.querySelectorAll<HTMLElement>('[role="group"]')];
  for (const page of pages) {
    const at = pageIndex(page, boxes);
    if (at === null || !range.intersectsNode(page)) continue;
    for (const span of page.querySelectorAll<HTMLElement>('[data-word]')) {
      if (!range.intersectsNode(span)) continue;
      const word = Number(span.dataset.word);
      if (!Number.isInteger(word) || word < 0) continue;
      const text = span.firstChild;
      const length = text?.textContent?.length ?? 0;
      // Selected from its very end, or up to its very start: none of it.
      if (range.startContainer === text && range.startOffset >= length)
        continue;
      if (range.endContainer === text && range.endOffset <= 0) continue;
      if (range.endContainer === span && range.endOffset === 0) continue;
      const words = picked.get(at) ?? new Set<number>();
      words.add(word);
      picked.set(at, words);
    }
  }
  return picked;
}

/** The place in the Viewer of a page drawn there: the page whose box is
 *  where it is laid, in what the Viewer scrolls. */
function pageIndex(
  page: HTMLElement,
  boxes: readonly ViewBox[],
): number | null {
  const middle = {
    x: page.offsetLeft + page.offsetWidth / 2,
    y: page.offsetTop + page.offsetHeight / 2,
  };
  const at = pageUnder(boxes, middle);
  return at >= 0 ? at : null;
}
