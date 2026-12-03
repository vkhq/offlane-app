// The words a person can select on a page in the Viewer: where each clear
// word goes over the page's picture, what copying a selection gives, and
// what a page says when its text can't be selected.
//
// The Viewer lays each word in the page's own place, scaled to the zoom, and
// stretches it across so it covers the word printed under it. Copying joins
// words on a line by a space, a word broken by a hyphen at a line's end back
// into one, and blocks and pages onto lines of their own, so what is pasted
// reads as the page does, not as its lines are broken.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.
import {
  type Box,
  type PageText,
  type Word,
  joinWords,
} from 'offlane-core/shared/pdf/text';
import type { Turn } from 'offlane-core/shared/pdf/types';

/** Said when someone tries to select text in a PDF that asks not to have
 *  its text copied. */
export const COPY_LIMITED = 'This PDF doesn’t allow copying its text.';

/** Said when someone tries to select text on a page that is only a
 *  picture, as a scan without its words read is. */
export const ONLY_PICTURE =
  'This page is a picture, so its text can’t be selected.';

/** Where a clear word goes over its page, in CSS pixels from the top left
 *  of the page as the file shows it (before any turn added to it). */
export interface WordPlace {
  /** Where the start of the word's top edge is, before it is turned. */
  left: number;
  top: number;
  /** The font size, which is also the word's height. */
  size: number;
  /** How much the word is stretched along its line to be as long as its
   *  box. */
  stretch: number;
  /** How far it is turned clockwise about its start, to run as the page's
   *  text is seen. */
  turn: Turn;
}

/** The least and most a word is stretched across: a font that measures far
 *  from the printed one still leaves a word that can be selected. */
const STRETCH_LEAST = 0.05;
const STRETCH_MOST = 20;

/**
 * Where a word with box `box`, in points, goes on a page shown at `scale`
 * CSS pixels to a point, when its text measures `measured` CSS pixels
 * along its line at a font size of 1. A word that can't be measured is not
 * stretched.
 *
 * `turn` is the page's own turn: text written upright on the sheet is seen
 * turned by it, running down the page at a quarter turn, so the word is
 * laid along its box that way, its start at the box's corner where the
 * turned text begins.
 *
 * A word is never taller than `most` CSS pixels, the page's longer side:
 * a file may give a word any box, and one larger than its page is drawn
 * no larger than the page.
 */
export function wordPlace(
  box: Box,
  scale: number,
  measured: number,
  turn: Turn = 0,
  most = Infinity,
): WordPlace {
  const [x, y, width, height] = box;
  const across = turn === 90 || turn === 270;
  // The side the text runs along, and the one its height is across.
  const along = (across ? height : width) * scale;
  const size = Math.min(most, Math.max(0, (across ? width : height) * scale));
  const natural = measured * size;
  const stretch =
    natural > 0 && Number.isFinite(natural)
      ? Math.min(STRETCH_MOST, Math.max(STRETCH_LEAST, along / natural))
      : 1;
  // Turned about its top left corner, the word's box swings round it: the
  // corner is put where that brings the box back over the printed word.
  const right = (x + width) * scale;
  const bottom = (y + height) * scale;
  const corner: Record<Turn, [number, number]> = {
    0: [x * scale, y * scale],
    90: [right, y * scale],
    180: [right, bottom],
    270: [x * scale, bottom],
  };
  const [left, top] = corner[turn] ?? corner[0];
  return { left, top, size, stretch, turn: corner[turn] ? turn : 0 };
}

/** A place in a page's words: the word, from 0, and how far into its text,
 *  in UTF-16 units as the page's text nodes count them. */
export interface WordPoint {
  word: number;
  offset: number;
}

/** The part of one page's words a selection takes in, from `from` to `to`
 *  (both kept within the words, `to` reaching up to but not past its
 *  offset). */
export interface PageSelection {
  words: readonly Word[];
  from: WordPoint;
  to: WordPoint;
}

/** `n` as a whole number from 0 to `most`; not a number is 0. */
const between = (n: number, most: number) =>
  Number.isNaN(n) ? 0 : Math.min(most, Math.max(0, Math.floor(n)));

/** A point kept within `words`, with its offset within its word. */
function within(words: readonly Word[], point: WordPoint): WordPoint {
  const word = between(point.word, words.length - 1);
  return { word, offset: between(point.offset, words[word].text.length) };
}

/**
 * The words a selection takes in on one page, cut to what was selected: the
 * first from its offset, the last up to its offset. A word cut before its
 * line-end hyphen, or the last one taken, isn't joined to anything after
 * it, so its hyphen, if it still has one, stays. Empty if nothing is taken.
 */
export function selectedWords({ words, from, to }: PageSelection): Word[] {
  if (words.length === 0) return [];
  const start = within(words, from);
  const end = within(words, to);
  if (
    end.word < start.word ||
    (end.word === start.word && end.offset <= start.offset)
  ) {
    return [];
  }
  const taken: Word[] = [];
  for (let i = start.word; i <= end.word; i++) {
    const word = words[i];
    const first = i === start.word ? start.offset : 0;
    const last = i === end.word ? end.offset : word.text.length;
    if (last <= first) continue;
    const whole = last === word.text.length;
    taken.push({
      ...word,
      text: word.text.slice(first, last),
      hyphen: word.hyphen && whole && i < end.word,
    });
  }
  return taken;
}

/**
 * What copying a selection gives: each page's selected words joined as
 * `joinWords` joins them, and pages on lines of their own. Pages with
 * nothing selected are left out.
 */
export function copiedText(pages: readonly PageSelection[]): string {
  return pages
    .map((page) => joinWords(selectedWords(page)))
    .filter((text) => text.length > 0)
    .join('\n');
}

/**
 * What a page says when someone presses on it to select its text, or null
 * when its text can be selected (or there is none, and it isn't a
 * picture). A PDF that limits copying says so whatever its page holds; a
 * scanned page says so only when no words were read from it.
 */
export function pressNote(
  text: PageText | null,
  copyLimited: boolean,
): string | null {
  if (copyLimited) return COPY_LIMITED;
  if (text && text.scanned && text.words.length === 0) return ONLY_PICTURE;
  return null;
}
