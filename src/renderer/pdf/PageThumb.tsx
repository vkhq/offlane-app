// One page as a thumbnail: a box of the page's shape straight away, light
// grey until its picture comes, and its number under it. A turn given on
// the Board turns the picture, and the box takes the turned shape, with no
// new picture asked for. What the person has done to the page (chosen it,
// marked it to go or to keep, picked it up) shows on the thumbnail in more
// than colour alone.
//
// The Board decides where thumbnails go and how they are reached by keys
// and screen readers; a thumbnail only draws one page as it is told.

import { CircleAlert, RefreshCw } from '../components/icons';
import { type PagePriority, widthFor } from 'offlane-core/shared/pdf/pageUrl';
import {
  THUMB_PAD,
  type ThumbLayout,
  WORDS_FIT,
  thumbLayout,
} from '../../shared/pdf/thumb';
import type { PdfId, Turn } from 'offlane-core/shared/pdf/types';
import { smallButton } from '../toolkit/styles';
import {
  type PagePicture,
  stopLoading,
  usePagePicture,
} from './usePagePicture';

/** A mark a tool puts on a page: `goes` when it will be left out of the
 *  save, or the place it has among the pages being kept, from 1. */
export type PageMark = 'goes' | number | null;

/** How a thumbnail looks for what has been done to its page. */
export interface ThumbLook {
  selected?: boolean;
  /** Where the keyboard is on the Board. */
  focused?: boolean;
  /** Picked up and being moved: this is the place it was taken from. */
  carried?: boolean;
  mark?: PageMark;
}

export interface PageThumbProps extends ThumbLook {
  /** Null for a blank page. */
  doc: PdfId | null;
  /** From 0. */
  page: number;
  /** The PDF's version, so a file reopened changed never shows an old
   *  picture. */
  version: number;
  /** The page as the file shows it, in points. */
  size: readonly [number, number];
  /** What the Board has turned it by. */
  turn: Turn;
  /** How tall the page is drawn, in CSS pixels. */
  height: number;
  /** The number under it: the PDF's own label for the page if it has one. */
  label: string;
  /** How soon its picture is wanted. */
  priority?: PagePriority;
  /** A picture the tool drew of the page itself (an SVG it made), shown in
   *  place of the PDF's: a picture's sheet, before there is a PDF. It is
   *  drawn as the page is seen, turn included, so it isn't turned again. */
  face?: string;
}

export function PageThumb({
  doc,
  page,
  version,
  size,
  turn,
  height,
  priority = 'visible',
  face,
  ...rest
}: PageThumbProps) {
  const layout = thumbLayout(size, turn, height);
  const picture = usePagePicture({
    // A page the tool draws itself has nothing to load.
    doc: face === undefined ? doc : null,
    page,
    version,
    width: widthFor(layout.picture.width, window.devicePixelRatio),
    priority,
  });
  if (face === undefined) {
    return <PageFrame layout={layout} picture={picture} {...rest} />;
  }
  // Drawn as seen: the picture fills the box as it is, unturned.
  const across = layout.turn === 90 || layout.turn === 270;
  const seen = across
    ? { width: layout.picture.height, height: layout.picture.width }
    : layout.picture;
  return (
    <PageFrame
      layout={{ box: layout.box, picture: seen, turn: 0 }}
      picture={{ ...picture, state: 'ready', url: face }}
      {...rest}
    />
  );
}

/** Classes that turn a picture by a quarter turn clockwise. */
const turned: Record<Turn, string> = {
  0: '',
  90: 'rotate-90',
  180: 'rotate-180',
  270: '-rotate-90',
};

/**
 * A thumbnail drawn from what is already known about its picture. The
 * Board's carried stack draws pages with it, and the bench shows each state
 * with it.
 */
export function PageFrame({
  layout,
  picture,
  label,
  selected = false,
  focused = false,
  carried = false,
  mark = null,
}: ThumbLook & {
  layout: ThumbLayout;
  picture: PagePicture;
  label: string;
}) {
  const { box } = layout;
  const goes = mark === 'goes';
  const kept = typeof mark === 'number';
  const showing = picture.state === 'ready' || picture.state === 'blank';

  return (
    <div
      // p-1.5 is THUMB_PAD, which the Board measures rows with.
      className={`flex flex-col items-center rounded-xl p-1.5 ${
        selected ? 'bg-brand-soft' : ''
      } ${focused ? 'outline-2 outline-accent' : ''}`}
      style={{ width: box.width + 2 * THUMB_PAD }}
    >
      <div
        className={`relative shrink-0 overflow-hidden rounded-[3px] shadow-float ${
          // A page that couldn't be drawn is on the canvas, so its words and
          // Try Again read clearly on it.
          showing
            ? 'bg-paper'
            : picture.state === 'failed'
              ? 'bg-canvas'
              : 'bg-field'
        } ${
          goes
            ? 'ring-2 ring-red-600'
            : selected || kept
              ? 'ring-2 ring-brand'
              : ''
        } ${carried ? 'opacity-40' : ''}`}
        style={{ width: box.width, height: box.height }}
      >
        <div className={`absolute inset-0 ${goes ? 'opacity-50' : ''}`}>
          {picture.standIn && (
            <Picture key="stand-in" layout={layout} url={picture.standIn} />
          )}
          {picture.url && picture.state !== 'failed' && (
            <Picture
              key={picture.attempt}
              layout={layout}
              url={picture.url}
              hidden={picture.state !== 'ready'}
              onLoad={picture.onLoad}
              onError={picture.onError}
            />
          )}
        </div>
        {picture.state === 'failed' && (
          <Failed narrow={box.width < WORDS_FIT} retry={picture.retry} />
        )}
        {goes && <Struck />}
        {/* A light edge inside, so a dark page's edge still shows against
            whatever is behind it. */}
        <div className="pointer-events-none absolute inset-0 rounded-[3px] ring-1 ring-white/25 ring-inset" />
        {goes && (
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-red-600 px-1.5 text-[10px] leading-4 font-semibold text-white">
            Goes
          </span>
        )}
        {kept && (
          <span className="absolute top-1 left-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand-strong px-1 text-[11px] font-semibold text-white tabular-nums">
            {mark}
          </span>
        )}
      </div>
      <span
        className={`h-5 max-w-full truncate px-1 text-[11px] leading-5 tabular-nums ${
          goes
            ? 'text-danger-strong line-through'
            : selected
              ? 'font-medium text-ink'
              : 'text-ink-soft'
        } ${carried ? 'opacity-40' : ''}`}
      >
        {/* Isolated, so direction marks in a PDF's own labels can't
            reorder anything round them. */}
        <bdi>{label}</bdi>
      </span>
    </div>
  );
}

/** The page's picture, centred in its box and turned to fill it. */
function Picture({
  layout,
  url,
  hidden = false,
  onLoad,
  onError,
}: {
  layout: ThumbLayout;
  url: string;
  hidden?: boolean;
  onLoad?: () => void;
  onError?: () => void;
}) {
  return (
    <img
      ref={stopLoading}
      src={url}
      alt=""
      draggable={false}
      decoding="async"
      onLoad={onLoad}
      onError={onError}
      className={`absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 select-none ${
        turned[layout.turn]
      } ${hidden ? 'opacity-0' : ''}`}
      style={{ width: layout.picture.width, height: layout.picture.height }}
    />
  );
}

/** A line from corner to corner, so a page that goes reads as struck
 *  through. */
function Struck() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden
    >
      {/* On the page's white in both looks, so the same red as the ring
          round it. */}
      <line
        x1="0"
        y1="100"
        x2="100"
        y2="0"
        className="stroke-red-600"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Said in place of a picture that couldn't be drawn. A narrow page has
 *  room only for the button, which then says it all to a screen reader
 *  and in its tooltip. */
function Failed({ narrow, retry }: { narrow: boolean; retry: () => void }) {
  const words = 'Page couldn’t be drawn';
  if (narrow)
    return (
      <div className="absolute inset-0 grid place-items-center">
        <button
          type="button"
          aria-label={`${words}. Try Again`}
          title={`${words} · Try Again`}
          onClick={retry}
          className="grid size-7 place-items-center rounded-full text-ink-soft hover:bg-ink/5 hover:text-ink"
        >
          <RefreshCw size={14} />
        </button>
      </div>
    );
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 text-center">
      <CircleAlert size={16} className="text-ink-faint" />
      <span className="text-[11px] leading-4 text-ink-soft">{words}</span>
      <button type="button" onClick={retry} className={smallButton}>
        Try Again
      </button>
    </div>
  );
}
