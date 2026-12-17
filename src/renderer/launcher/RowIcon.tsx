import type { AppIcon } from '../components/icons';
import { fitTransform, GAP, lineWidth } from './artFit';
import {
  boxOf,
  type Box,
  type Mark,
  type RowArt,
  type TileName,
  type Tone,
} from './rowArt';

/**
 * Each tile's one colour: its ground, and (as the text colour) what is cut
 * out of the picture on it, which is the same. The same in every colour
 * scheme, as an app's icon is. Whole class names, so Tailwind finds them.
 */
const tiles: Record<TileName, string> = {
  brand: 'bg-launcher-tile-brand text-launcher-tile-brand',
  video: 'bg-launcher-tile-video text-launcher-tile-video',
  audio: 'bg-launcher-tile-audio text-launcher-tile-audio',
  images: 'bg-launcher-tile-images text-launcher-tile-images',
  pdf: 'bg-launcher-tile-pdf text-launcher-tile-pdf',
  text: 'bg-launcher-tile-text text-launcher-tile-text',
  files: 'bg-launcher-tile-files text-launcher-tile-files',
  system: 'bg-launcher-tile-system text-launcher-tile-system',
  clipboard: 'bg-launcher-tile-clipboard text-launcher-tile-clipboard',
  link: 'bg-launcher-tile-link text-launcher-tile-link',
  timer: 'bg-launcher-tile-timer text-launcher-tile-timer',
  folder: 'bg-launcher-tile-folder text-launcher-tile-folder',
  ink: 'bg-launcher-tile-ink text-launcher-tile-ink',
  web: 'bg-launcher-tile-web text-launcher-tile-web',
  quiet: 'bg-launcher-tile-quiet text-launcher-tile-quiet',
  none: 'bg-launcher-tile-none text-launcher-tile-none',
};

/** The glyph's two whites, flat. Every other tone paints in the tile's
 *  colour, which the tile gives its picture as the text colour: a picture
 *  has two colours only. */
const whites: Partial<Record<Tone, string>> = {
  white: 'text-launcher-glyph',
  soft: 'text-launcher-glyph/50',
};

const tileClass = (tile: TileName) =>
  `flex size-launcher-tile shrink-0 items-center justify-center rounded-launcher-tile-css squircle ${tiles[tile]}`;

/** One mark of a picture, in its glyph's own units. */
function MarkShape({ mark, box }: { mark: Mark; box: Box | undefined }) {
  const [tone, path, line, style] = mark;
  if (line === undefined) {
    return (
      <path
        d={path}
        className={whites[tone]}
        fill="currentColor"
        // An edge in the shape's own paint rounds its corners.
        stroke={style?.edge ? 'currentColor' : 'none'}
        strokeWidth={style?.edge ? 1 : undefined}
      />
    );
  }
  const width = lineWidth(tone, path, line, box);
  if (tone === 'dark') {
    // A slash through something: a gap in the tile's colour, then the
    // slash in white over it, so it stands clear of what it crosses.
    return (
      <>
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={+(width + GAP).toFixed(3)}
        />
        <path
          d={path}
          className={whites.white}
          fill="none"
          stroke="currentColor"
          strokeWidth={width}
        />
      </>
    );
  }
  return (
    <path
      d={path}
      className={whites[tone]}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeDasharray={style?.dash}
    />
  );
}

/** A row's icon: its picture in flat white on its tile, fitted to the
 *  picture's box. No row shows a badge. */
export function RowIcon({ art }: { art: RowArt }) {
  const box = boxOf(art);
  return (
    <span className={tileClass(art.tile)}>
      <svg
        aria-hidden
        viewBox="0 0 22 22"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-full"
      >
        <g transform={fitTransform(box)}>
          {art.marks.map((mark, place) => (
            <MarkShape key={place} mark={mark} box={box} />
          ))}
        </g>
      </svg>
    </span>
  );
}

/** A line icon the person chose, or a tool's that has no picture, in
 *  white on a tile. */
export function LineIcon({ Icon, tile }: { Icon: AppIcon; tile: TileName }) {
  return (
    <span className={tileClass(tile)}>
      <Icon size={16} strokeWidth={2.4} className="text-launcher-glyph" />
    </span>
  );
}
