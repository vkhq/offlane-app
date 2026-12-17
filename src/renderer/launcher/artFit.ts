// How a launcher picture sits on its tile. Each glyph is fitted to the box
// its white covers, so every glyph is the same size whatever room it was
// drawn in on the grid, and every line shows the same weight once fitted.
// Sums alone, so the unit tests load them.
import type { Box, Tone } from './rowArt';

/** The tile's side, in the units the pictures are drawn in. */
const TILE = 22;

/** The share of the tile a glyph's larger side takes. More would cut into
 *  the tile's rounded corners. */
export const FILL = 0.7;

/** How thick every line shows on the tile, in tile units, whatever its
 *  glyph's scale: 1.4 px in a 22 px row. */
export const LINE = 1.4;

/** The share of its given width a white line is measured at, and a white
 *  dot drawn at. The new style is lighter than the grid's widths were
 *  drawn for; a line's weight is then made even, but a dot keeps its size. */
export const DRAWN = 0.72;

/** How much wider than its white line a dark line's gap shows on the
 *  tile, in tile units, so the slash stands clear of what it crosses. */
export const GAP = 2.4;

const round = (value: number, places: number) => +value.toFixed(places);

/** A glyph's scale on the tile, from its box. A picture without one is
 *  drawn as it is on the grid. */
export const fitScale = (box: Box | undefined): number =>
  box ? (FILL * TILE) / Math.max(box[2] - box[0], box[3] - box[1]) : 1;

/** Where a glyph goes on the tile: scaled so its larger side is FILL of
 *  the tile, and centred. */
export function fitTransform(box: Box | undefined): string | undefined {
  if (!box) return undefined;
  const scale = fitScale(box);
  const x = TILE / 2 - scale * ((box[0] + box[2]) / 2);
  const y = TILE / 2 - scale * ((box[1] + box[3]) / 2);
  return `translate(${round(x, 3)} ${round(y, 3)}) scale(${round(scale, 4)})`;
}

/** Whether a line is dots: a line of no length, such as `h.01`, drawn
 *  with round caps. */
export const isDot = (path: string): boolean =>
  /[hv]0?\.01(?![\d.])/.test(path);

/** A white line's width as it is measured, or as a white dot is drawn. */
export const drawnWidth = (line: number): number => round(line * DRAWN, 2);

/**
 * A line's width in its glyph's own units, so that it shows LINE thick on
 * the tile: the same for white, soft, cut and coloured lines. A dot keeps
 * its own size: a cut one as it was given, a white one as it was drawn.
 */
export function lineWidth(
  tone: Tone,
  path: string,
  line: number,
  box: Box | undefined,
): number {
  if (isDot(path)) return tone === 'cut' ? line : drawnWidth(line);
  return round(LINE / fitScale(box), 3);
}

/**
 * A dark line's gap, in its glyph's own units: its white line's `width`
 * and GAP more, GAP as it shows once fitted. Fitted like the line, so every
 * slash stands as clear of what it crosses whatever its glyph's scale: a
 * gap in the glyph's own units would be narrower on a glyph drawn large and
 * scaled down, as the microphone's is, and that slash would look heavier.
 */
export const gapWidth = (width: number, box: Box | undefined): number =>
  round(width + GAP / fitScale(box), 3);
