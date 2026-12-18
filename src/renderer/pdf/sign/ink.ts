// SPDX-License-Identifier: GPL-3.0-or-later
// The pure part of making a signature: lines drawn on the pad turned into
// smooth shapes of ink, with the line thinner where the hand moved fast;
// a picture of a signature on paper turned into ink alone; and what a
// typed signature may say. Points in, shapes out: no DOM, React or Node,
// so the unit tests run all of it.

import { MAX_LABEL } from 'offlane-core/shared/pdf/signatures';

/** One point of a line on the pad, in CSS pixels from its top left, and
 *  when the pointer was there, in milliseconds. */
export interface InkPoint {
  x: number;
  y: number;
  t: number;
}

/** One line: from the pointer going down to it coming up. */
export type Stroke = readonly InkPoint[];

/** A closed shape of ink, as corners in order, turning one way. */
export type Shape = readonly (readonly [number, number])[];

/** The two colours of ink a signature can be. */
export type InkColour = 'black' | 'blue';

export const inkColours: readonly InkColour[] = ['black', 'blue'];

/** Each colour as the canvas draws it, and as its red, green and blue.
 *  The blue is a ballpoint's, dark enough to read as ink on a page. */
export const INK: Record<
  InkColour,
  { css: string; rgb: [number, number, number] }
> = {
  black: { css: '#171717', rgb: [0x17, 0x17, 0x17] },
  blue: { css: '#193cb8', rgb: [0x19, 0x3c, 0xb8] },
};

/** The edge round an ink colour's swatch, chosen or not: black or a deep
 *  blue hardly shows on a dark surface by itself. The soft ink keeps 3:1
 *  against every surface a swatch sits on, in both looks. */
export const SWATCH_EDGE = 'border border-ink-soft';

/** How thick a line is drawn, in CSS pixels of the pad: thinnest when the
 *  hand moves fast, thickest when it lingers. */
export interface Nib {
  thin: number;
  thick: number;
  /** The speed, in pixels a millisecond, at which a line is about halfway
   *  between thick and thin. */
  speed: number;
}

export const NIB: Nib = { thin: 1.1, thick: 3.4, speed: 1.1 };

/** Points closer than this to the last one kept add nothing but noise. */
const MIN_GAP = 0.6;

/**
 * The points worth keeping: one too close to the last kept is left out, so
 * a pointer that sends many events while barely moving doesn't make a blot,
 * but the last point always stays, so the line ends where the pointer did.
 * Points that aren't finite numbers are dropped.
 */
export function thinPoints(points: Stroke): InkPoint[] {
  const kept: InkPoint[] = [];
  for (const point of points) {
    if (![point.x, point.y, point.t].every(Number.isFinite)) continue;
    const last = kept.at(-1);
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < MIN_GAP) {
      continue;
    }
    kept.push(point);
  }
  const end = points.at(-1);
  const lastKept = kept.at(-1);
  if (
    end &&
    lastKept &&
    end !== lastKept &&
    [end.x, end.y, end.t].every(Number.isFinite)
  ) {
    kept.push(end);
  }
  return kept;
}

/**
 * The line with its jitter taken out: each point moved towards the middle
 * of its neighbours, twice. The ends stay where they were, so a line still
 * starts and stops where the pen did.
 */
export function smoothPoints(points: Stroke, passes = 2): InkPoint[] {
  let now = [...points];
  for (let pass = 0; pass < passes; pass++) {
    if (now.length < 3) break;
    const next = [now[0]];
    for (let i = 1; i < now.length - 1; i++) {
      const [a, b, c] = [now[i - 1], now[i], now[i + 1]];
      next.push({
        x: (a.x + 2 * b.x + c.x) / 4,
        y: (a.y + 2 * b.y + c.y) / 4,
        t: b.t,
      });
    }
    next.push(now[now.length - 1]);
    now = next;
  }
  return now;
}

/**
 * How thick the line is at each point: from how fast the pointer moved to
 * it, eased so the width never jumps from one point to the next. Always
 * between the nib's thin and thick.
 */
export function inkWidths(points: Stroke, nib: Nib = NIB): number[] {
  const widths: number[] = [];
  let width = (nib.thin + nib.thick) / 2;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) {
      const [a, b] = [points[i - 1], points[i]];
      // Coalesced events can share a time; a millisecond keeps the speed
      // finite without making it matter.
      const elapsed = Math.max(1, b.t - a.t);
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / elapsed;
      const wanted =
        nib.thin + (nib.thick - nib.thin) / (1 + (speed / nib.speed) ** 2);
      width += (wanted - width) * 0.35;
    }
    widths.push(Math.min(nib.thick, Math.max(nib.thin, width)));
  }
  return widths;
}

/** Twice the area a shape encloses: above nought when it turns one way. */
export function turning(shape: Shape): number {
  let sum = 0;
  for (let i = 0; i < shape.length; i++) {
    const [x1, y1] = shape[i];
    const [x2, y2] = shape[(i + 1) % shape.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum;
}

/** A round dot of ink, as a many-sided shape. */
export function dot(x: number, y: number, radius: number): Shape {
  const sides = Math.max(10, Math.min(40, Math.ceil(radius * 6)));
  const shape: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    shape.push([x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]);
  }
  return shape;
}

/** The same shape turning the way every other one does. */
function oneWay(shape: [number, number][]): Shape {
  return turning(shape) < 0 ? shape.reverse() : shape;
}

/**
 * A line as the shapes of ink that make it: a dot at each point, as wide
 * as the line is there, and between each two points the piece that joins
 * their edges. Every shape turns the same way, so filling them all as one
 * path with the nonzero rule gives their union, with no gaps at sharp turns
 * and no holes where the line crosses itself. A single point, a click, is a
 * dot a little thinner than the thickest line.
 */
export function strokeShapes(stroke: Stroke, nib: Nib = NIB): Shape[] {
  const points = smoothPoints(thinPoints(stroke));
  if (points.length === 0) return [];
  if (points.length === 1) {
    return [dot(points[0].x, points[0].y, nib.thick * 0.45)];
  }
  const widths = inkWidths(points, nib);
  const shapes: Shape[] = [];
  for (let i = 0; i < points.length; i++) {
    shapes.push(dot(points[i].x, points[i].y, widths[i] / 2));
    if (i === 0) continue;
    const [a, b] = [points[i - 1], points[i]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    // The unit normal to the piece, to step out to each side of it.
    const nx = -(b.y - a.y) / length;
    const ny = (b.x - a.x) / length;
    const [ra, rb] = [widths[i - 1] / 2, widths[i] / 2];
    shapes.push(
      oneWay([
        [a.x + nx * ra, a.y + ny * ra],
        [b.x + nx * rb, b.y + ny * rb],
        [b.x - nx * rb, b.y - ny * rb],
        [a.x - nx * ra, a.y - ny * ra],
      ]),
    );
  }
  return shapes;
}

/** A box: where it starts, and how big it is. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box round every shape, or null when there are none. */
export function shapesBox(shapes: readonly Shape[]): Box | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const shape of shapes) {
    for (const [x, y] of shape) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (left > right) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The lines drawn, and what Undo brings back: each step is every line as
 *  it was, so Undo after Clear brings them all back. */
export interface InkState {
  strokes: readonly Stroke[];
  past: readonly (readonly Stroke[])[];
}

/** How many steps Undo goes back. */
const UNDO_STEPS = 100;

export const emptyInk: InkState = { strokes: [], past: [] };

/** The pad with one more line; one with no usable point adds nothing. */
export function addStroke(state: InkState, stroke: Stroke): InkState {
  const points = thinPoints(stroke);
  if (points.length === 0) return state;
  return {
    strokes: [...state.strokes, points],
    past: [...state.past, state.strokes].slice(-UNDO_STEPS),
  };
}

/** The pad with nothing on it; Undo brings back what was there. */
export function clearInk(state: InkState): InkState {
  if (state.strokes.length === 0) return state;
  return {
    strokes: [],
    past: [...state.past, state.strokes].slice(-UNDO_STEPS),
  };
}

/** The pad as it was before its last change. */
export function undoInk(state: InkState): InkState {
  const before = state.past.at(-1);
  if (!before) return state;
  return { strokes: before, past: state.past.slice(0, -1) };
}

/** Whether anything is drawn that would show: a single stray point is a
 *  dot, and counts, but a pad with no lines doesn't. */
export const hasInk = (state: InkState) => state.strokes.length > 0;

/**
 * How bright a pixel is, from 0 (black) to 255 (white), as an eye sees it;
 * a see-through pixel is taken as if it were on white paper.
 */
export function brightness(r: number, g: number, b: number, a = 255): number {
  const lit = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 255 - ((255 - lit) * a) / 255;
}

/**
 * Where paper stops and ink starts, as a brightness: halfway between the
 * two groups that best split the picture's pixels (Otsu's method), then
 * moved a little towards the paper, so the faint edges of the ink are
 * kept. Halfway, rather than at the split itself, because with nothing
 * between ink and paper every split between them is as good as another. A
 * picture of one brightness all over has no ink to find, and gets a level
 * that keeps only what is clearly dark.
 */
export function paperLevel(rgba: Uint8ClampedArray): number {
  const counts = new Float64Array(256);
  let total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const level = Math.round(
      brightness(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]),
    );
    counts[level]++;
    total++;
  }
  if (total === 0) return 128;
  let sumAll = 0;
  for (let level = 0; level < 256; level++) sumAll += level * counts[level];

  let best = -1;
  let split = 128;
  let below = 0;
  let sumBelow = 0;
  for (let level = 0; level < 255; level++) {
    below += counts[level];
    sumBelow += level * counts[level];
    const above = total - below;
    if (below === 0 || above === 0) continue;
    const meanBelow = sumBelow / below;
    const meanAbove = (sumAll - sumBelow) / above;
    const between = below * above * (meanBelow - meanAbove) ** 2;
    if (between > best) {
      best = between;
      split = (meanBelow + meanAbove) / 2;
    }
  }
  if (best <= 0) return 128;
  return Math.min(PAPER_MOST, Math.max(PAPER_LEAST, Math.round(split + 12)));
}

/** The range the paper slider covers: below it nothing is ink, above it
 *  grey paper would be. */
export const PAPER_LEAST = 40;
export const PAPER_MOST = 245;

/**
 * The picture with its paper taken out: a pixel as bright as `level` or
 * brighter is gone; darker ones become ink of the given colour, more solid
 * the darker they were, so edges stay soft. A new array; the picture given
 * is left as it was.
 */
export function removePaper(
  rgba: Uint8ClampedArray,
  level: number,
  ink: readonly [number, number, number],
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(rgba.length);
  // How far below the paper's level ink is fully solid.
  const soft = Math.max(1, level * 0.5);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const lit = brightness(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
    if (lit >= level) continue;
    out[i] = ink[0];
    out[i + 1] = ink[1];
    out[i + 2] = ink[2];
    out[i + 3] = Math.round(255 * Math.min(1, (level - lit) / soft));
  }
  return out;
}

/**
 * The box round every pixel solid enough to see, in whole pixels, or null
 * when there is none: a signature is cut to this, so it carries no empty
 * margin to the page.
 */
export function inkedBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  least = 8,
): Box | null {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < least) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The box grown by `margin` on every side, kept within the picture. */
export function withMargin(
  box: Box,
  margin: number,
  width: number,
  height: number,
): Box {
  const x = Math.max(0, box.x - margin);
  const y = Math.max(0, box.y - margin);
  return {
    x,
    y,
    width: Math.min(width, box.x + box.width + margin) - x,
    height: Math.min(height, box.y + box.height + margin) - y,
  };
}

/** A size shrunk to fit within `most` on its longer side, its proportions
 *  kept and never grown; whole pixels, at least one. */
export function fitWithin(
  width: number,
  height: number,
  most: number,
): { width: number; height: number } {
  const scale = Math.min(1, most / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The longest a typed signature may be, in characters. */
export const MAX_TYPED = MAX_LABEL;

/**
 * What was typed, as a signature may be written: control characters, line
 * breaks and the marks that turn text around become spaces, spaces run
 * together, and it is cut to MAX_TYPED characters. It may be empty.
 */
export function cleanTyped(raw: string): string {
  const clean = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trimStart();
  return [...clean].slice(0, MAX_TYPED).join('');
}

/** What a new signature is called when it is kept: the label given, or a
 *  typed signature's own words; empty lets main name it by its kind. */
export function labelFor(label: string, typed: string | null): string {
  return cleanTyped(label).trim() || (typed ? cleanTyped(typed).trim() : '');
}

/** The most pixels a picture of a signature may have: more than any
 *  phone's camera takes, far less than would exhaust the page's memory. */
export const MAX_PICTURE_PIXELS = 64_000_000;
/** The widest or tallest a picture may be, in pixels. */
export const MAX_PICTURE_SIDE = 16_384;

/**
 * A picture's size in pixels, read from its header without decoding it, or
 * null when the bytes aren't a PNG, JPEG, GIF, WebP or BMP that says. A
 * small file can claim a vast picture; this is how such a one is refused
 * before anything decodes it.
 */
export function pictureSize(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const has = (at: number, text: string) =>
    bytes.length >= at + text.length &&
    [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));
  const sized = (width: number, height: number) =>
    width >= 1 && height >= 1 ? { width, height } : null;

  // PNG: its first chunk, IHDR, holds the size.
  if (
    bytes[0] === 0x89 &&
    has(1, 'PNG') &&
    has(12, 'IHDR') &&
    bytes.length >= 24
  )
    return sized(view.getUint32(16), view.getUint32(20));
  // GIF: the logical screen, just after the signature.
  if ((has(0, 'GIF87a') || has(0, 'GIF89a')) && bytes.length >= 10)
    return sized(view.getUint16(6, true), view.getUint16(8, true));
  // BMP: the info header; a negative height means top-down rows.
  if (has(0, 'BM') && bytes.length >= 26)
    return sized(
      Math.abs(view.getInt32(18, true)),
      Math.abs(view.getInt32(22, true)),
    );
  // WebP: a RIFF file, sized by whichever kind of picture it holds.
  if (has(0, 'RIFF') && has(8, 'WEBP') && bytes.length >= 30) {
    if (
      has(12, 'VP8 ') &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    )
      return sized(
        view.getUint16(26, true) & 0x3fff,
        view.getUint16(28, true) & 0x3fff,
      );
    if (has(12, 'VP8L') && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      return sized((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    if (has(12, 'VP8X')) {
      const read24 = (at: number) =>
        bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
      return sized(read24(24) + 1, read24(27) + 1);
    }
    return null;
  }
  // JPEG: walk its segments to the frame header that holds the size.
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      // Fill bytes, and markers that stand alone with no length.
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
        continue;
      }
      const length = view.getUint16(at + 2);
      if (length < 2) return null;
      const frame =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        ![0xc4, 0xc8, 0xcc].includes(marker);
      if (frame) {
        if (at + 9 > bytes.length) return null;
        return sized(view.getUint16(at + 7), view.getUint16(at + 5));
      }
      if (marker === 0xd9 || marker === 0xda) return null;
      at += 2 + length;
    }
  }
  return null;
}

/** Whether a picture of this size may be read. */
export const readableSize = (size: { width: number; height: number }) =>
  size.width <= MAX_PICTURE_SIDE &&
  size.height <= MAX_PICTURE_SIDE &&
  size.width * size.height <= MAX_PICTURE_PIXELS;
