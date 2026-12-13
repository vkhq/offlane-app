// SPDX-License-Identifier: GPL-3.0-or-later
// Mark Up Image's work, as its page keeps it in the tool's `marks` value:
// the marks, the crop and the backdrop written as the core reads them, and
// read back when the tab comes back or History opens it again. What is read
// back is checked by the core's own readWork first, as a saved tab is data
// like any other. Pure: no Electron, Node or React.

import type { Backdrop } from 'offlane-core/shared/images/backdrop';
import {
  isWholePicture,
  type MarkUp,
  NOTHING_MARKED,
  readWork,
  saveReason,
  UNREADABLE,
} from 'offlane-core/shared/images/markup';
import {
  type Editing,
  markUpOf,
  startEditing,
} from 'offlane-core/shared/images/markupEdit';
import { MAX_PLAN_BYTES } from 'offlane-core/shared/tools';

/** The work as it is saved: marks and crop, with the backdrop if any. A
 *  crop that keeps the whole picture is no crop. */
export function workOf(state: Editing, backdrop: Backdrop | null): MarkUp {
  const work = markUpOf(state);
  const crop = isWholePicture(work.crop, work.width, work.height)
    ? null
    : work.crop;
  return { ...work, crop, ...(backdrop && { backdrop }) };
}

/** Whether the work would change nothing: no marks, no crop and no
 *  backdrop, which the core refuses as nothing to save. */
export const isEmpty = (work: MarkUp) =>
  work.marks.length === 0 && work.crop === null && !work.backdrop;

/** Numbers to a tenth of a pixel, as the core keeps them, so a long line
 *  drawn by hand still fits in what a run takes. */
const tenths = (_key: string, value: unknown) =>
  typeof value === 'number' ? Math.round(value * 10) / 10 : value;

/**
 * The tool's `marks` value for the work: empty while it would change
 * nothing, so the button is held; else the work as JSON. Empty too if it
 * would be larger than a run takes, which the limits on marks keep from
 * happening.
 */
export function valueOf(state: Editing, backdrop: Backdrop | null): string {
  const work = workOf(state, backdrop);
  if (isEmpty(work)) return '';
  const text = JSON.stringify(work, tenths);
  return new TextEncoder().encode(text).length <= MAX_PLAN_BYTES ? text : '';
}

/**
 * The work a `marks` value holds, for a picture `width` by `height`, as
 * the page edits it, with nothing to undo yet; null if the value is empty,
 * isn't work the core takes, or was made on a picture of another size.
 */
export function restore(
  value: unknown,
  width: number,
  height: number,
): { state: Editing; backdrop: Backdrop | null } | null {
  const work = readWork(value);
  if (!work || work.width !== width || work.height !== height) return null;
  const start = startEditing(width, height);
  return {
    state: {
      ...start,
      marks: work.marks.map((mark, i) => ({ id: i + 1, mark })),
      crop: work.crop,
      next: work.marks.length + 1,
    },
    backdrop: work.backdrop ?? null,
  };
}

/** Why the save button is held for a `marks` value, or null when it can
 *  be pressed. */
export function heldBy(value: unknown): string | null {
  if (value === '' || value === undefined) return NOTHING_MARKED;
  const work = readWork(value);
  if (!work) return UNREADABLE;
  return saveReason(work) || null;
}
