// SPDX-License-Identifier: GPL-3.0-or-later
// How large a new signature's picture may be, and how one that is larger is
// made to fit: drawn again with its sides a fifth shorter, as often as it
// takes. Pure, so the page and main agree on it and tests can drive it.
import { MAX_SENT_BYTES } from 'offlane-core/shared/pdf/signatures';

/** The largest PNG sent to the core, in bytes: what fits as text in one
 *  message to it, or the core's own limit where that is less. */
export const MOST_PICTURE_BYTES = Math.min(760 * 1024, MAX_SENT_BYTES);

/** What the page makes a picture fit within: a little less, as the core
 *  makes it again, which can leave it slightly larger. */
export const AIM_PICTURE_BYTES = Math.min(700 * 1024, MOST_PICTURE_BYTES);

/** The shortest a picture's longer side is made, in pixels, to fit. */
export const LEAST_PICTURE_SIDE = 400;

/** Said when a picture can't be made to fit. */
export const PICTURE_TOO_LARGE = 'This picture is too large to keep.';

/**
 * A picture's bytes, small enough to send. `draw` makes them with the longer
 * side at most so many pixels; `side` is that side as the picture is. Each
 * try is made from the picture itself, so no try blurs the one before it.
 */
export async function fitPicture(
  side: number,
  draw: (side: number) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  let longer = side;
  let png = await draw(longer);
  while (png.length > AIM_PICTURE_BYTES && longer > LEAST_PICTURE_SIDE) {
    longer = Math.max(LEAST_PICTURE_SIDE, Math.round(longer * 0.8));
    png = await draw(longer);
  }
  // Past the aim but within the limit, it may still be taken.
  if (png.length > MOST_PICTURE_BYTES) throw new Error(PICTURE_TOO_LARGE);
  return png;
}
