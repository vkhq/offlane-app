// SPDX-License-Identifier: GPL-3.0-or-later
// A backdrop as a page draws it: the core's own layout (see
// offlane-core/shared/images/backdrop.ts) at the size shown, its fill as the
// same SVG the core draws under the picture, and its shadow as a CSS one,
// whose blur radius is twice the core's Gaussian, so the preview is what
// is saved. Pure: no Electron, Node or React.

import {
  type Backdrop,
  backdropLayout,
  fillSvg,
} from 'offlane-core/shared/images/backdrop';

/** Where everything goes, in pixels of the screen. */
export type BackdropView = {
  /** The whole, backdrop and picture. */
  width: number;
  height: number;
  /** The picture's place and size on it. */
  left: number;
  top: number;
  pictureWidth: number;
  pictureHeight: number;
  radius: number;
  /** The CSS shadow under the picture, or 'none'. */
  shadow: string;
  /** The fill, as an SVG picture the page can show. */
  fill: string;
};

/** The fill as a data: address, which the page's policy allows for
 *  pictures. Small: a rectangle and at most a gradient. */
export const fillUrl = (width: number, height: number, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(fillSvg(width, height, fill))}`;

/**
 * A picture `width` by `height` (its own pixels) on `backdrop`, shown at
 * `scale` screen pixels to each of them; null when the whole would be
 * larger than the core can make, which the page says (TOO_LARGE).
 */
export function backdropView(
  width: number,
  height: number,
  backdrop: Backdrop,
  scale: number,
): BackdropView | null {
  const layout = backdropLayout(width, height, backdrop);
  if (!layout) return null;
  const { shadow } = layout;
  return {
    width: layout.width * scale,
    height: layout.height * scale,
    left: layout.left * scale,
    top: layout.top * scale,
    pictureWidth: width * scale,
    pictureHeight: height * scale,
    radius: layout.radius * scale,
    shadow: shadow
      ? `0 ${shadow.down * scale}px ${shadow.blur * 2 * scale}px rgb(0 0 0 / ${shadow.opacity})`
      : 'none',
    // Drawn at the shape's own proportions, as a gradient's angle depends
    // on them; the page stretches it to fit.
    fill: fillUrl(layout.width, layout.height, backdrop.fill),
  };
}
