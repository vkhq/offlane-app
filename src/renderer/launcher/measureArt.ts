// Measures a launcher picture's box: the room its white takes on the grid,
// which fits it to its tile. Run beforehand, by scripts/launcher-art-boxes.ts,
// into artBoxes.json, and by the tests that check those boxes; never as the
// launcher draws, which only reads them.
import { type Bounds, pathBounds } from '../../shared/launcher/pathBounds';
import { drawnWidth } from './artFit';
import type { Box, Mark } from './rowArt';

/**
 * The box a picture's white and soft marks cover, lines with half their
 * width each side, as they are measured; a filled shape with an edge, with
 * half of that. A dark line counts by its white, not its gap. Details in
 * the tile's colour don't count, nor does anything coloured.
 */
export function measureArt(marks: readonly Mark[]): Box | null {
  let box: Bounds | null = null;
  for (const [tone, path, line, style] of marks) {
    const white = tone === 'white' || tone === 'soft';
    if (!white && !(tone === 'dark' && line !== undefined)) continue;
    const bounds = pathBounds(path);
    if (!bounds) continue;
    const half =
      line !== undefined ? drawnWidth(line) / 2 : style?.edge ? 0.5 : 0;
    const [x0, y0, x1, y1] = bounds;
    box = box
      ? [
          Math.min(box[0], x0 - half),
          Math.min(box[1], y0 - half),
          Math.max(box[2], x1 + half),
          Math.max(box[3], y1 + half),
        ]
      : [x0 - half, y0 - half, x1 + half, y1 + half];
  }
  return (
    box && [
      +box[0].toFixed(3),
      +box[1].toFixed(3),
      +box[2].toFixed(3),
      +box[3].toFixed(3),
    ]
  );
}
