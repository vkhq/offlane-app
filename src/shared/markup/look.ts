// SPDX-License-Identifier: GPL-3.0-or-later
// How new marks look on Mark Up Image's page: the colours offered, the
// sizes, and what a picture starts with, in proportion to its size, so a
// mark on a small picture and one on a large screenshot look alike.
// Pure: no Electron, Node or React.

import {
  type Mark,
  DEFAULT_COLOUR,
  DEFAULT_COVER,
  DEFAULT_HIGHLIGHTER,
  LARGEST_STEP,
  LARGEST_TEXT,
  SMALLEST_STEP,
  SMALLEST_TEXT,
  THICKEST,
  THINNEST,
} from 'offlane-core/shared/images/markup';
import type { Look } from './geometry';

/** A colour offered, with its name for the menu and a screen reader. */
export type Colour = { name: string; hex: string };

/** The colours offered, in the order shown; the core's defaults first. */
export const COLOURS: readonly Colour[] = [
  { name: 'Red', hex: DEFAULT_COLOUR },
  { name: 'Orange', hex: '#f77f00' },
  { name: 'Yellow', hex: DEFAULT_HIGHLIGHTER },
  { name: 'Green', hex: '#2a9d4b' },
  { name: 'Blue', hex: '#1f7ae0' },
  { name: 'Purple', hex: '#8e44ad' },
  { name: 'Black', hex: DEFAULT_COVER },
  { name: 'White', hex: '#ffffff' },
];

/** A colour's name, or its code for one of the person's own. */
export const colourName = (hex: string): string =>
  COLOURS.find((one) => one.hex === hex.toLowerCase())?.name ??
  hex.toUpperCase();

/** The sizes offered, as shares of the picture's own (see lookFor). */
export const SIZES: readonly { name: string; times: number }[] = [
  { name: 'Fine', times: 0.5 },
  { name: 'Medium', times: 1 },
  { name: 'Thick', times: 2 },
  { name: 'Heavy', times: 3 },
];

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, Math.round(value)));

/** A medium line's width on a picture `width` by `height`: thicker on a
 *  larger one, so a line reads the same once the picture is shown. */
export function baseWidth(width: number, height: number): number {
  return clamp(Math.min(width, height) / 150, 2, 60);
}

/** The look a picture's marks start with, at a size (see SIZES). */
export function lookFor(
  width: number,
  height: number,
  times = 1,
  colour = DEFAULT_COLOUR,
): Look {
  const line = baseWidth(width, height) * times;
  return {
    colour,
    width: clamp(line, THINNEST, THICKEST),
    text: clamp(line * 8, SMALLEST_TEXT, LARGEST_TEXT),
    step: clamp(
      baseWidth(width, height) * 9 * Math.sqrt(times),
      SMALLEST_STEP,
      LARGEST_STEP,
    ),
    highlighter: clamp(line * 4, THINNEST, THICKEST),
    cover: DEFAULT_COVER,
  };
}

/** How large a mark made without a drag is: a fifth of the part of the
 *  picture in view, so it is plain to see and easy to stretch. */
export const spanFor = (seen: number): number =>
  Math.max(24, Math.round(seen / 5));

/**
 * `mark` in another colour, or at the sizes of another look: a line's
 * width, a highlighter's, text's size or a step's. Blur has no colour or
 * size, and a cover only a colour; what a mark doesn't have is left be.
 */
export function restyled(
  mark: Mark,
  change: { colour?: string; look?: Look },
): Mark {
  const { colour, look } = change;
  let next: Mark = mark;
  if (colour && 'colour' in next) next = { ...next, colour };
  if (!look) return next;
  switch (next.kind) {
    case 'arrow':
    case 'line':
    case 'box':
    case 'oval':
    case 'pen':
      return { ...next, width: look.width };
    case 'highlighter':
      return { ...next, width: look.highlighter };
    case 'text':
      return { ...next, size: look.text };
    case 'step':
      return { ...next, size: look.step };
    default:
      return next;
  }
}
