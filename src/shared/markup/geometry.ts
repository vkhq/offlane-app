// SPDX-License-Identifier: GPL-3.0-or-later
// Where things are on Mark Up Image's page: which mark is under the
// pointer, the frame its handles sit on, what dragging a handle or the
// keyboard does to it, the mark a drag makes, and how far the picture is
// zoomed. Everything is in pixels of the picture, as the core's marks are.
// Pure, so the page and the tests load it: no Electron, Node or React.

import {
  type Box,
  LARGEST_STEP,
  LARGEST_TEXT,
  type Mark,
  type MarkKind,
  markBox,
  type Measure,
  type Point,
  SMALLEST_STEP,
  SMALLEST_TEXT,
  THICKEST,
  THINNEST,
} from 'offlane-core/shared/images/markup';
import { moved, type Placed } from 'offlane-core/shared/images/markupEdit';

// Numbers.

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** How far `p` is from the line from `a` to `b`. */
export function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const long = dx * dx + dy * dy;
  const t =
    long === 0
      ? 0
      : clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long, 0, 1);
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Whether `p` is in `box`, grown by `slop` on every side. */
const inBox = (p: Point, [x, y, w, h]: Box, slop: number) =>
  p[0] >= x - slop &&
  p[0] <= x + w + slop &&
  p[1] >= y - slop &&
  p[1] <= y + h + slop;

/** How far `p` is from the edge of the box (inside or out). */
function toEdge(p: Point, [x, y, w, h]: Box): number {
  const outside = Math.hypot(
    Math.max(x - p[0], 0, p[0] - (x + w)),
    Math.max(y - p[1], 0, p[1] - (y + h)),
  );
  if (outside > 0) return outside;
  return Math.min(p[0] - x, x + w - p[0], p[1] - y, y + h - p[1]);
}

/** Roughly how far `p` is from the edge of the oval round `box`: exact on
 *  a circle, and close enough to pick an oval by its line. */
function toOval(p: Point, [x, y, w, h]: Box): number {
  const rx = w / 2;
  const ry = h / 2;
  if (rx <= 0 || ry <= 0) return toEdge(p, [x, y, w, h]);
  const nx = (p[0] - (x + rx)) / rx;
  const ny = (p[1] - (y + ry)) / ry;
  return Math.abs(Math.hypot(nx, ny) - 1) * Math.min(rx, ry);
}

// Picking.

/**
 * Whether `mark` is under `p`, give or take `slop` pixels: a line, an
 * arrow or a line drawn by hand along its length, a box or an oval along
 * its edge (so what is inside it can still be picked), and the rest
 * anywhere inside.
 */
export function touches(
  mark: Mark,
  p: Point,
  measure: Measure,
  slop: number,
): boolean {
  switch (mark.kind) {
    case 'arrow':
    case 'line':
      return toSegment(p, mark.from, mark.to) <= mark.width / 2 + slop;
    case 'pen':
    case 'highlighter': {
      const reach = mark.width / 2 + slop;
      const { points } = mark;
      if (points.length === 1)
        return toSegment(p, points[0], points[0]) <= reach;
      for (let i = 1; i < points.length; i += 1) {
        if (toSegment(p, points[i - 1], points[i]) <= reach) return true;
      }
      return false;
    }
    case 'box':
      return toEdge(p, mark.box) <= mark.width / 2 + slop;
    case 'oval':
      return toOval(p, mark.box) <= mark.width / 2 + slop;
    case 'text':
    case 'step':
    case 'blur':
    case 'cover':
      return inBox(p, markBox(mark, measure), slop);
  }
}

/** The mark on top under `p`, by its id, or null. */
export function markAt(
  marks: readonly Placed[],
  p: Point,
  measure: Measure,
  slop: number,
): number | null {
  for (let i = marks.length - 1; i >= 0; i -= 1) {
    if (touches(marks[i].mark, p, measure, slop)) return marks[i].id;
  }
  return null;
}

// Frames and handles.

/** What a mark's handles do: move one end of a line, or the sides of its
 *  frame, or only its corners, keeping its shape (text and steps). */
export type Grip = 'ends' | 'sides' | 'corners';

export function gripOf(kind: MarkKind): Grip {
  if (kind === 'arrow' || kind === 'line') return 'ends';
  if (kind === 'text' || kind === 'step') return 'corners';
  return 'sides';
}

/** A handle, by the ends or edges it moves. */
export type HandleId =
  | 'from'
  | 'to'
  | 'n'
  | 's'
  | 'e'
  | 'w'
  | 'ne'
  | 'nw'
  | 'se'
  | 'sw';

export const SIDE_HANDLES: readonly HandleId[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
];
export const CORNER_HANDLES: readonly HandleId[] = ['nw', 'ne', 'se', 'sw'];

/** The handles a mark of `kind` has. */
export function handlesOf(kind: MarkKind): readonly HandleId[] {
  const grip = gripOf(kind);
  if (grip === 'ends') return ['from', 'to'];
  return grip === 'corners' ? CORNER_HANDLES : SIDE_HANDLES;
}

/** What each handle is called to a screen reader. */
export const HANDLE_NAMES: Readonly<Record<HandleId, string>> = {
  from: 'Start',
  to: 'End',
  n: 'Top edge',
  s: 'Bottom edge',
  e: 'Right edge',
  w: 'Left edge',
  ne: 'Top right corner',
  nw: 'Top left corner',
  se: 'Bottom right corner',
  sw: 'Bottom left corner',
};

/** Which way a handle moves the frame's sides: -1 the left or top, 1 the
 *  right or bottom, 0 neither. */
export function sidesOf(handle: HandleId): [number, number] {
  return [
    handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0,
    handle.startsWith('n') ? -1 : handle.startsWith('s') ? 1 : 0,
  ];
}

/** The box round some points. */
function around(points: readonly Point[]): Box {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return [left, top, Math.max(...xs) - left, Math.max(...ys) - top];
}

/**
 * The frame a mark's selection is drawn on and its handles sit on: a box
 * or an oval's own box (its line sits on it), the box round a line drawn
 * by hand, and the space text or a step takes up.
 */
export function frameOf(mark: Mark, measure: Measure): Box {
  switch (mark.kind) {
    case 'arrow':
    case 'line':
      return around([mark.from, mark.to]);
    case 'pen':
    case 'highlighter':
      return around(mark.points);
    case 'box':
    case 'oval':
    case 'blur':
    case 'cover':
      return mark.box;
    case 'text':
    case 'step':
      return markBox(mark, measure);
  }
}

/** The smallest a box is made by dragging its handles, in pixels. */
export const SMALLEST_BOX = 4;

/**
 * `box` with the sides `handle` holds moved by `dx` across and `dy` down.
 * A side dragged past the one opposite stops at SMALLEST_BOX from it, as
 * a mark turned inside out would be lost from under the pointer.
 */
export function dragSides(
  box: Box,
  handle: HandleId,
  dx: number,
  dy: number,
): Box {
  const [sx, sy] = sidesOf(handle);
  let [left, top, right, bottom] = [
    box[0],
    box[1],
    box[0] + box[2],
    box[1] + box[3],
  ];
  if (sx < 0) left = Math.min(left + dx, right - SMALLEST_BOX);
  if (sx > 0) right = Math.max(right + dx, left + SMALLEST_BOX);
  if (sy < 0) top = Math.min(top + dy, bottom - SMALLEST_BOX);
  if (sy > 0) bottom = Math.max(bottom + dy, top + SMALLEST_BOX);
  return [left, top, right - left, bottom - top];
}

/** A point of a frame moved with it to another. */
function refit(p: Point, from: Box, to: Box): Point {
  const kx = from[2] > 0 ? to[2] / from[2] : 1;
  const ky = from[3] > 0 ? to[3] / from[3] : 1;
  return [to[0] + (p[0] - from[0]) * kx, to[1] + (p[1] - from[1]) * ky];
}

/**
 * `mark` with its handle `handle` dragged `dx` across and `dy` down: a
 * line's end moved; a box's sides moved; a line drawn by hand stretched
 * with its frame; text and steps grown or shrunk from the corner held,
 * the corner opposite staying where it was. Sizes stay within what a save
 * takes.
 */
export function resizeMark(
  mark: Mark,
  handle: HandleId,
  dx: number,
  dy: number,
  measure: Measure,
): Mark {
  switch (mark.kind) {
    case 'arrow':
    case 'line':
      if (handle === 'from') {
        return { ...mark, from: [mark.from[0] + dx, mark.from[1] + dy] };
      }
      if (handle === 'to') {
        return { ...mark, to: [mark.to[0] + dx, mark.to[1] + dy] };
      }
      return mark;
    case 'box':
    case 'oval':
    case 'blur':
    case 'cover':
      if (handle === 'from' || handle === 'to') return mark;
      return { ...mark, box: dragSides(mark.box, handle, dx, dy) };
    case 'pen':
    case 'highlighter': {
      if (handle === 'from' || handle === 'to') return mark;
      const from = frameOf(mark, measure);
      const to = dragSides(from, handle, dx, dy);
      return { ...mark, points: mark.points.map((p) => refit(p, from, to)) };
    }
    case 'text':
    case 'step': {
      const [sx, sy] = sidesOf(handle);
      if (!sx || !sy) return mark;
      const from = frameOf(mark, measure);
      // Grown by however far the corner went along its diagonal.
      const grow =
        Math.abs(sx * dx) > Math.abs(sy * dy)
          ? (from[2] + sx * dx) / Math.max(from[2], 1)
          : (from[3] + sy * dy) / Math.max(from[3], 1);
      const [low, high] =
        mark.kind === 'text'
          ? [SMALLEST_TEXT, LARGEST_TEXT]
          : [SMALLEST_STEP, LARGEST_STEP];
      const size = clamp(mark.size * Math.max(grow, 0.01), low, high);
      const k = size / mark.size;
      // The corner opposite the one held stays put.
      const fixedX = sx < 0 ? from[0] + from[2] : from[0];
      const fixedY = sy < 0 ? from[1] + from[3] : from[1];
      const left = sx < 0 ? fixedX - from[2] * k : fixedX;
      const top = sy < 0 ? fixedY - from[3] * k : fixedY;
      if (mark.kind === 'text') return { ...mark, size, at: [left, top] };
      return { ...mark, size, at: [left + size / 2, top + size / 2] };
    }
  }
}

/** A line's width, text's size or a step's size made `k` times as much,
 *  within what a save takes. */
export function scaledStroke(mark: Mark, k: number): Mark {
  switch (mark.kind) {
    case 'text':
      return {
        ...mark,
        size: clamp(mark.size * k, SMALLEST_TEXT, LARGEST_TEXT),
      };
    case 'step':
      return {
        ...mark,
        size: clamp(mark.size * k, SMALLEST_STEP, LARGEST_STEP),
      };
    case 'blur':
    case 'cover':
      return mark;
    default:
      return { ...mark, width: clamp(mark.width * k, THINNEST, THICKEST) };
  }
}

/**
 * How far a mark can be moved: as asked, but not so far that the middle of
 * its frame leaves the picture, so it can always be found and picked again,
 * and every place in it stays within what a save takes.
 */
export function keptMove(
  mark: Mark,
  dx: number,
  dy: number,
  width: number,
  height: number,
  measure: Measure,
): [number, number] {
  const [x, y, w, h] = frameOf(mark, measure);
  const cx = x + w / 2;
  const cy = y + h / 2;
  return [clamp(cx + dx, 0, width) - cx, clamp(cy + dy, 0, height) - cy];
}

/** `mark` moved as far as keptMove allows. */
export const movedOn = (
  mark: Mark,
  dx: number,
  dy: number,
  width: number,
  height: number,
  measure: Measure,
): Mark => {
  const [kx, ky] = keptMove(mark, dx, dy, width, height, measure);
  return kx === 0 && ky === 0 ? mark : moved(mark, kx, ky);
};

/** A point kept on the picture: where a drag ends past its edge. */
export const onPicture = (p: Point, width: number, height: number): Point => [
  clamp(p[0], 0, width),
  clamp(p[1], 0, height),
];

// Making marks.

/** How a new mark looks, before the person changes it. */
export type Look = {
  colour: string;
  /** A line's width, in pixels. */
  width: number;
  /** Text's size, in pixels from one line to the next. */
  text: number;
  /** A step's size across, in pixels. */
  step: number;
  /** A highlighter's width, in pixels. */
  highlighter: number;
  /** Cover's colour. */
  cover: string;
};

/** A drag shorter than this, on screen, is a click. */
export const CLICK_SLOP = 4;

/** `to` moved to the nearest eighth of a turn from `from`: Shift held. */
export function snapAngle(from: Point, to: Point): Point {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const long = Math.hypot(dx, dy);
  const turn = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return [from[0] + Math.cos(turn) * long, from[1] + Math.sin(turn) * long];
}

/** The box a drag from `a` to `b` covers; a square with Shift held. */
export function boxOfDrag(a: Point, b: Point, square: boolean): Box {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }
  return [
    Math.min(a[0], a[0] + dx),
    Math.min(a[1], a[1] + dy),
    Math.abs(dx),
    Math.abs(dy),
  ];
}

/** The kinds made by dragging from one corner or end to the other. */
export type DraggedKind = 'arrow' | 'line' | 'box' | 'oval' | 'blur' | 'cover';

export const isDragged = (kind: MarkKind): kind is DraggedKind =>
  kind === 'arrow' ||
  kind === 'line' ||
  kind === 'box' ||
  kind === 'oval' ||
  kind === 'blur' ||
  kind === 'cover';

/**
 * The mark a drag from `a` to `b` makes, in the look given; null while it
 * is too small to be one (a box needs some width and height, a line some
 * length).
 */
export function markOfDrag(
  kind: DraggedKind,
  a: Point,
  b: Point,
  look: Look,
  shift: boolean,
): Mark | null {
  if (kind === 'arrow' || kind === 'line') {
    const to = shift ? snapAngle(a, b) : b;
    if (Math.hypot(to[0] - a[0], to[1] - a[1]) < 1) return null;
    return { kind, from: a, to, colour: look.colour, width: look.width };
  }
  const box = boxOfDrag(a, b, shift);
  if (box[2] < 1 || box[3] < 1) return null;
  if (kind === 'blur') return { kind, box };
  if (kind === 'cover') return { kind, box, colour: look.cover };
  return { kind, box, colour: look.colour, width: look.width };
}

/**
 * The mark of `kind` made at `at` without a drag (a click, or Return with
 * the keyboard): a size in proportion to the picture's, centred there.
 * Text and lines drawn by hand are made otherwise, and are null.
 */
export function markAtPoint(
  kind: MarkKind,
  at: Point,
  look: Look,
  number: number,
  span: number,
): Mark | null {
  const half = span / 2;
  const [x, y] = at;
  switch (kind) {
    case 'arrow':
    case 'line':
      // Pointing down and right, to where it was put.
      return {
        kind,
        from: [x - half, y - half],
        to: [x, y],
        colour: look.colour,
        width: look.width,
      };
    case 'box':
    case 'oval':
      return {
        kind,
        box: [x - half, y - half / 2, span, span / 2],
        colour: look.colour,
        width: look.width,
      };
    case 'blur':
      return { kind, box: [x - half, y - half / 4, span, span / 2] };
    case 'cover':
      return {
        kind,
        box: [x - half, y - half / 4, span, span / 2],
        colour: look.cover,
      };
    case 'step':
      return { kind, at, number, colour: look.colour, size: look.step };
    case 'pen':
    case 'highlighter': {
      // A short wave, which can then be moved and stretched.
      const points: Point[] = [];
      for (let i = 0; i <= 16; i += 1) {
        const t = i / 16;
        points.push([
          x - half + t * span,
          y + Math.sin(t * Math.PI * 2) * (span / 10),
        ]);
      }
      return kind === 'pen'
        ? { kind, points, colour: look.colour, width: look.width }
        : {
            kind,
            points,
            colour: look.colour,
            width: look.highlighter,
          };
    }
    case 'text':
      return null;
  }
}

/**
 * A point added to a line being drawn by hand, or not: only once it is
 * `step` pixels from the last, so a slow hand doesn't make thousands of
 * points, and never past `most`.
 */
export function addPoint(
  points: readonly Point[],
  p: Point,
  step: number,
  most: number,
): Point[] | null {
  const last = points.at(-1);
  if (points.length >= most) return null;
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < step) return null;
  return [...points, p];
}

// Zoom.

export const LEAST_ZOOM = 0.02;
export const MOST_ZOOM = 8;

export const keptZoom = (zoom: number) => clamp(zoom, LEAST_ZOOM, MOST_ZOOM);

/**
 * The zoom a picture `width` by `height` first shows at in a space `room`
 * wide and `tall` high: all of it, no larger than its own size; but a
 * picture more than three spaces tall (a long page) fills the width
 * instead, to be scrolled, as it would be too small to mark otherwise.
 */
export function fitZoom(
  width: number,
  height: number,
  room: number,
  tall: number,
): number {
  if (width <= 0 || height <= 0 || room <= 0 || tall <= 0) return 1;
  const across = room / width;
  const whole = Math.min(across, tall / height);
  const zoom = height * across > tall * 3 ? across : whole;
  return keptZoom(Math.min(1, zoom));
}

/** The zoom one step in (1) or out (-1) from `zoom`. */
export function zoomStep(zoom: number, by: 1 | -1): number {
  return keptZoom(by > 0 ? zoom * 1.25 : zoom / 1.25);
}

/**
 * Where the view scrolls to, zoomed from `from` to `to`, so the point of
 * the picture `at` pixels into the view stays under it.
 */
export function scrollKept(
  scroll: number,
  at: number,
  from: number,
  to: number,
): number {
  return Math.max(0, ((scroll + at) * to) / from - at);
}
