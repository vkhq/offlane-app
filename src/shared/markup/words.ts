// SPDX-License-Identifier: GPL-3.0-or-later
// What Mark Up Image's page says: each tool's name, what is picked, as a
// screen reader reads it, and what was just done, so someone who can't see
// the picture knows where each mark is and what changed. Pure: no Electron,
// Node or React.

import {
  type Box,
  MARK_NAMES,
  type Mark,
  type Measure,
} from 'offlane-core/shared/images/markup';
import { frameOf } from './geometry';
import { TOOL_KEYS, type Tool } from './keys';
import { colourName } from './look';

/** Each tool's name on its button. */
export const TOOL_NAMES: Readonly<Record<Tool, string>> = {
  select: 'Select',
  ...MARK_NAMES,
  crop: 'Crop',
};

/** A tool's tooltip: its name and its key. */
export const toolTip = (tool: Tool) =>
  `${TOOL_NAMES[tool]} (${TOOL_KEYS[tool]})`;

/** The short line shown while Blur is chosen or a blur is picked. */
export const BLUR_NOTE =
  'For passwords and numbers, Cover is the safer choice: it leaves nothing of what was under it.';

/** Said when the picture can't be shown on the page. */
export const NOT_SHOWN =
  'This picture can’t be shown here. Drop it on this page, or choose it with Browse, to mark it up.';

/** What a tool does, said when it is chosen, for someone using the keys. */
export function toolHelp(tool: Tool): string {
  switch (tool) {
    case 'select':
      return 'Select: Tab picks each mark in turn. Arrow keys move it, Option with them resizes it.';
    case 'crop':
      return 'Crop: arrow keys move the part kept, Option with them resizes it. Escape when done.';
    case 'text':
      return 'Text: click where it goes, or press Return to add it in the middle.';
    case 'pen':
    case 'highlighter':
      return `${TOOL_NAMES[tool]}: drag to draw, or press Return to add a line in the middle.`;
    case 'step':
      return 'Step: click where each step goes, or press Return to add one in the middle.';
    default:
      return `${TOOL_NAMES[tool]}: drag on the picture, or press Return to add one in the middle.`;
  }
}

/** Where a place on the picture is, in words a screen reader reads:
 *  across from the left and down from the top, as shares of the whole. */
function where(x: number, y: number, width: number, height: number) {
  const across =
    x < width / 3 ? 'left' : x > (width * 2) / 3 ? 'right' : 'middle';
  const down =
    y < height / 3 ? 'top' : y > (height * 2) / 3 ? 'bottom' : 'middle';
  if (across === 'middle' && down === 'middle') return 'in the middle';
  if (across === 'middle') return `at the ${down}`;
  if (down === 'middle') return `on the ${across}`;
  return `at the ${down} ${across}`;
}

const px = (value: number) => Math.round(value);

/** A box's size and place, in pixels. */
const sized = ([x, y, w, h]: Box) =>
  `${px(w)} by ${px(h)} pixels, ${px(x)} across, ${px(y)} down`;

/**
 * A mark as a screen reader says it: its kind, its number among the marks,
 * its colour and words, and where it is on the picture `width` by
 * `height`, as "Arrow 2 of 5, Red, at the top left, 120 by 80 pixels…".
 */
export function describeMark(
  mark: Mark,
  index: number,
  count: number,
  width: number,
  height: number,
  measure: Measure,
): string {
  const frame = frameOf(mark, measure);
  const [x, y, w, h] = frame;
  const place = where(x + w / 2, y + h / 2, width, height);
  const parts = [`${MARK_NAMES[mark.kind]} ${index + 1} of ${count}`];
  if (mark.kind === 'text') parts.push(`“${mark.text.replace(/\n/g, ' ')}”`);
  if (mark.kind === 'step') parts.push(`number ${mark.number}`);
  if ('colour' in mark) parts.push(colourName(mark.colour));
  if (mark.kind === 'arrow' || mark.kind === 'line') {
    parts.push(
      `${place}, from ${px(mark.from[0])}, ${px(mark.from[1])} to ${px(mark.to[0])}, ${px(mark.to[1])}`,
    );
  } else {
    parts.push(place, sized(frame));
  }
  return parts.join(', ');
}

/** What the picture is called to a screen reader, with how many marks it
 *  has and the tool chosen. */
export function pictureLabel(
  width: number,
  height: number,
  marks: number,
  tool: Tool,
): string {
  const count =
    marks === 0 ? 'no marks' : marks === 1 ? '1 mark' : `${marks} marks`;
  return `Picture, ${width} by ${height} pixels, ${count}. ${TOOL_NAMES[tool]} chosen.`;
}

/** What was just done, said once: "Arrow added", "Box deleted". */
export const done = (mark: Mark, what: string) =>
  `${MARK_NAMES[mark.kind]} ${what}`;

/** The crop, as a screen reader says it. */
export const cropWords = (crop: Box | null) =>
  crop ? `Keeping ${sized(crop)}` : 'Keeping the whole picture';
