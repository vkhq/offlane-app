// SPDX-License-Identifier: GPL-3.0-or-later
// Cut by Words' page. The core holds every edit and the plan the tool is
// given (offlane-core's shared/media/wordEdits.ts and cutWords.ts); what is
// here is only what the page decides: how the words are read in, a page at
// a time; how they are laid out in rows, so only the rows in view are
// drawn and a two-hour talk scrolls as quickly as a short one; which words
// are chosen, and what Delete does to them; which word is being said as
// it plays; where Find goes next; and what the page tells the tool.
//
// No Electron, Node or React here.
import {
  cutPlanJson,
  MAX_SPANS,
  NOTHING_KEPT,
  NOTHING_STRUCK,
  TOO_MANY_CUTS,
} from 'offlane-core/shared/media/cutWords';
import { removesWords } from 'offlane-core/shared/media/silences';
import {
  restoreWords,
  spansToKeep,
  strikeWords,
  type WordEdits,
  type WordRange,
} from 'offlane-core/shared/media/wordEdits';
import type { TimedWord, TimeRange } from 'offlane-core/shared/text/words';
import type { WordsPage } from './cutWords';

// Reading the words in.

/** The words of a file, read whole: what the page edits. */
export type FileWords = {
  words: TimedWord[];
  language: string;
  engine: string;
  /** Kept beside the recording, or heard just now. */
  source: WordsPage['source'];
  /** The print the tool's plan names them by. */
  print: string;
};

/** Said where the words changed while they were being read in. */
export const WORDS_MOVED =
  'The words changed while they were being read. Open the file again.';

/**
 * Every word of a file, read a page at a time with `ask`, from the first:
 * null where the first answer says there are none at hand (it wasn't to be
 * heard). Each later page must carry on where the last stopped, from the
 * same words (by their print), or the reading stops with WORDS_MOVED, as
 * pages from two hearings would not fit together.
 */
export async function readAllWords(
  ask: (from: number) => Promise<WordsPage | null>,
): Promise<FileWords | null> {
  const first = await ask(0);
  if (!first) return null;
  const words = [...first.words];
  let next = first.next;
  while (next !== null) {
    if (next !== words.length || words.length >= first.total) {
      throw new Error(WORDS_MOVED);
    }
    const page = await ask(next);
    if (
      !page ||
      page.print !== first.print ||
      page.from !== next ||
      page.total !== first.total ||
      page.words.length === 0
    ) {
      throw new Error(WORDS_MOVED);
    }
    words.push(...page.words);
    next = page.next;
  }
  if (words.length !== first.total) throw new Error(WORDS_MOVED);
  return {
    words,
    language: first.language,
    engine: first.engine,
    source: first.source,
    print: first.print,
  };
}

/** Said while the words are being heard, with how long it has taken:
 *  "Hearing the words… 1:05". */
export function hearingWords(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const rest = String(whole % 60).padStart(2, '0');
  return `Hearing the words… ${Math.floor(whole / 60)}:${rest}`;
}

// Laying the words out.

/** The pause before a word that starts a new paragraph, in seconds. */
export const PARAGRAPH_PAUSE = 2;

/**
 * The transcript in rows that fit `width` pixels: the place of the first
 * word of each row, in order. `widths` is each word's width as drawn,
 * `gap` the room between two words of a row (none in a language written
 * without spaces). A word wider than a row has a row to itself, and a word
 * after a long pause (PARAGRAPH_PAUSE) starts a row of its own, so what
 * was said apart reads apart. None for no words.
 */
export function wrapRows(
  words: readonly TimedWord[],
  widths: readonly number[],
  width: number,
  gap: number,
): number[] {
  const starts: number[] = [];
  let used = 0;
  for (let index = 0; index < words.length; index++) {
    const wide = widths[index] ?? 0;
    const pause =
      index > 0 && words[index].start - words[index - 1].end >= PARAGRAPH_PAUSE;
    if (index === 0 || pause || used + gap + wide > width) {
      starts.push(index);
      used = wide;
    } else {
      used += gap + wide;
    }
  }
  return starts;
}

/** The row the word at `index` is in, of rows starting at `starts`. */
export function rowOf(starts: readonly number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  let found = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= index) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** The words of row `row`, both ends in, of `count` words in all. */
export const rowWords = (
  starts: readonly number[],
  row: number,
  count: number,
): WordRange => ({
  from: starts[row],
  to: (starts[row + 1] ?? count) - 1,
});

/** Rows drawn past either edge of the view, so a quick scroll never shows
 *  a blank before the next frame draws. */
export const OVERSCAN = 6;

/**
 * The rows to draw, both ends in, for a view `height` pixels tall scrolled
 * to `top`, of `rows` rows each `rowHeight` tall: those in view and
 * OVERSCAN either side, and none past the ends (scrolled past the end, the
 * last rows that fill it). Every other row is left
 * out, so what is drawn doesn't grow with the transcript. `{ from: 0, to:
 * -1 }` for no rows.
 */
export function rowsInView(
  top: number,
  height: number,
  rowHeight: number,
  rows: number,
): { from: number; to: number } {
  if (rows <= 0 || !(rowHeight > 0)) return { from: 0, to: -1 };
  const fit = Math.ceil(Math.max(0, height) / rowHeight);
  // Past the end, the last rows that fill the view.
  const first = Math.min(
    Math.floor(Math.max(0, top) / rowHeight),
    Math.max(0, rows - fit),
  );
  const last = first + fit;
  return {
    from: Math.max(0, Math.min(rows - 1, first - OVERSCAN)),
    to: Math.max(0, Math.min(rows - 1, last + OVERSCAN)),
  };
}

/**
 * Where to scroll a view `height` tall, now at `top`, so row `row` (each
 * `rowHeight` tall) is in it with a row to spare either side where there
 * is room; `top` itself where it is already.
 */
export function scrollToRow(
  top: number,
  height: number,
  rowHeight: number,
  row: number,
): number {
  const above = Math.max(0, (row - 1) * rowHeight);
  const below = (row + 2) * rowHeight;
  if (above < top) return above;
  if (below > top + height) return Math.max(0, below - height);
  return top;
}

// Choosing words.

/** The words chosen: from where the choice began to where it reaches. */
export type Choice = { anchor: number; focus: number };

/** The run of words a choice covers, in order. */
export const chosenRun = (choice: Choice): WordRange => ({
  from: Math.min(choice.anchor, choice.focus),
  to: Math.max(choice.anchor, choice.focus),
});

/** Whether the word at `index` is chosen. */
export const isChosen = (choice: Choice | null, index: number) => {
  if (!choice) return false;
  const { from, to } = chosenRun(choice);
  return index >= from && index <= to;
};

/** Where a key moves the choice to, on words laid out in `starts`. */
export type Move =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'rowStart'
  | 'rowEnd'
  | 'first'
  | 'last';

/**
 * The choice after a key: the word it reaches moves by `move`, of `count`
 * words in rows starting at `starts`. With `extend` (Shift held) the
 * choice grows from where it began; without, it is that one word. Up and
 * Down go to the word at the same place in the row above or below, as
 * near as there is one.
 */
export function moveChoice(
  choice: Choice | null,
  move: Move,
  extend: boolean,
  starts: readonly number[],
  count: number,
): Choice | null {
  if (count <= 0) return null;
  const at = choice?.focus ?? -1;
  const clampWord = (value: number) => Math.min(count - 1, Math.max(0, value));
  let to: number;
  if (at < 0) {
    to = move === 'last' || move === 'rowEnd' ? count - 1 : 0;
  } else {
    const row = rowOf(starts, at);
    const across = at - starts[row];
    const goRow = (target: number) => {
      if (target < 0 || target >= starts.length) return at;
      const { from, to: end } = rowWords(starts, target, count);
      return Math.min(end, from + across);
    };
    switch (move) {
      case 'left':
        to = at - 1;
        break;
      case 'right':
        to = at + 1;
        break;
      case 'up':
        to = goRow(row - 1);
        break;
      case 'down':
        to = goRow(row + 1);
        break;
      case 'rowStart':
        to = starts[row];
        break;
      case 'rowEnd':
        to = rowWords(starts, row, count).to;
        break;
      case 'first':
        to = 0;
        break;
      case 'last':
        to = count - 1;
        break;
    }
  }
  to = clampWord(to);
  return extend && choice
    ? { anchor: choice.anchor, focus: to }
    : { anchor: to, focus: to };
}

/** Whether every word from `from` to `to` is struck out. */
export function allStruck(edits: WordEdits, from: number, to: number): boolean {
  let covered = 0;
  for (const range of edits.struck) {
    const low = Math.max(range.from, from);
    const high = Math.min(range.to, to);
    if (high >= low) covered += high - low + 1;
  }
  return covered === to - from + 1;
}

/**
 * What Delete does to the words chosen, of `count`: strikes them out, or,
 * where every one of them is struck out already, puts them back. One step
 * either way, for Undo.
 */
export function toggleStruck(
  edits: WordEdits,
  count: number,
  choice: Choice,
): WordEdits {
  const { from, to } = chosenRun(choice);
  return allStruck(edits, from, to)
    ? restoreWords(edits, count, from, to)
    : strikeWords(edits, count, from, to);
}

// Playing.

/**
 * The word being said at `seconds`, of words in the order they are heard:
 * the last to start by then, while it lasts; null between words, before
 * the first and after the last.
 */
export function wordAt(
  words: readonly TimedWord[],
  seconds: number,
): number | null {
  let low = 0;
  let high = words.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (words[middle].start <= seconds) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  if (found < 0) return null;
  return seconds < words[found].end ? found : null;
}

// Finding.

/**
 * The place found next, of `found` in order, going `by` 1 (Next) or -1
 * (Previous) from the word at `from`: the first that starts after it, or
 * the last that starts before it, round to the other end where there is
 * none that way. Null where nothing was found.
 */
export function nextFound(
  found: readonly WordRange[],
  from: number,
  by: 1 | -1,
): number | null {
  if (found.length === 0) return null;
  if (by === 1) {
    const at = found.findIndex((range) => range.from > from);
    return at < 0 ? 0 : at;
  }
  const at = found.findLastIndex((range) => range.from < from);
  return at < 0 ? found.length - 1 : at;
}

/** The place in `found` (runs in order, apart) of the run the word at
 *  `index` is in; -1 where it is in none. */
export function foundAt(found: readonly WordRange[], index: number): number {
  let low = 0;
  let high = found.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (index < found[middle].from) high = middle - 1;
    else if (index > found[middle].to) low = middle + 1;
    else return middle;
  }
  return -1;
}

/** How a search went: "3 of 12", "Not found", or nothing for none. */
export function foundWords(
  query: string,
  found: readonly WordRange[],
  current: number | null,
): string {
  if (!query.trim()) return '';
  if (found.length === 0) return 'Not found';
  return current === null
    ? `${found.length} found`
    : `${current + 1} of ${found.length}`;
}

// What the tool is given.

/**
 * What the page sets the tool's Cuts to: the plan of the stretches to keep
 * and the words put right, as the tool reads it; empty while nothing is
 * struck out, as there is then nothing to cut.
 */
export function cutsValue(
  words: readonly TimedWord[],
  edits: WordEdits,
  duration: number,
  print: string,
): string {
  if (edits.struck.length === 0) return '';
  return cutPlanJson({
    spans: spansToKeep(words, edits, duration),
    fixes: edits.fixes,
    print,
  });
}

/**
 * Why the tool can't be run on Cuts as the page set them, in the core's
 * own words, or null where it can: nothing struck out, nothing left, or
 * more cuts than one run makes. The tool checks the plan again itself.
 */
export function cutsProblem(cuts: unknown): string | null {
  if (typeof cuts !== 'string' || cuts === '') return NOTHING_STRUCK;
  let spans: unknown;
  try {
    spans = (JSON.parse(cuts) as { spans?: unknown }).spans;
  } catch {
    return NOTHING_STRUCK;
  }
  if (!Array.isArray(spans) || spans.length === 0) return NOTHING_KEPT;
  if (spans.length > MAX_SPANS) return TOO_MANY_CUTS;
  return null;
}

/**
 * The edits a plan the page wrote (see cutsValue) was made from, for words
 * printed `print`: a page opened again from History shows what it cut. A
 * word is struck out where its middle is in no stretch kept, as the tool
 * decides. None where the plan can't be read, or was made on other words.
 */
export function editsFromCuts(
  words: readonly TimedWord[],
  cuts: unknown,
  print: string,
): WordEdits | null {
  if (typeof cuts !== 'string' || cuts === '') return null;
  let plan: { spans?: unknown; fixes?: unknown; print?: unknown };
  try {
    plan = JSON.parse(cuts) as typeof plan;
  } catch {
    return null;
  }
  if (plan.print !== print || !Array.isArray(plan.spans)) return null;
  const spans: TimeRange[] = [];
  for (const span of plan.spans as unknown[]) {
    if (!Array.isArray(span) || span.length !== 2) return null;
    const [start, end] = span as unknown[];
    if (typeof start !== 'number' || typeof end !== 'number') return null;
    spans.push({ start, end });
  }
  const struck: WordRange[] = [];
  let at = 0;
  words.forEach((word, index) => {
    const middle = (word.start + word.end) / 2;
    while (at < spans.length && spans[at].end <= middle) at += 1;
    const span = spans[at];
    if (span && middle >= span.start) return;
    const last = struck.at(-1);
    if (last && last.to === index - 1) last.to = index;
    else struck.push({ from: index, to: index });
  });
  const fixes = new Map<number, string>();
  if (Array.isArray(plan.fixes)) {
    for (const fix of plan.fixes as unknown[]) {
      if (!Array.isArray(fix) || fix.length !== 2) continue;
      const [index, text] = fix as unknown[];
      if (
        Number.isInteger(index) &&
        (index as number) >= 0 &&
        (index as number) < words.length &&
        typeof text === 'string'
      ) {
        fixes.set(index as number, text);
      }
    }
  }
  return { struck, fixes, undo: [], redo: [] };
}

/** How much the cut takes out of a file `duration` seconds long, keeping
 *  `kept`: "Removes 1 min 42 s". */
export function removesOf(kept: readonly TimeRange[], duration: number) {
  const left = kept.reduce((sum, span) => sum + span.end - span.start, 0);
  return removesWords(Math.max(0, duration - left));
}

/** How VoiceOver reads a word: what it says, and whether it is struck out
 *  or put right. */
export function wordLabel(
  text: string,
  struck: boolean,
  fixed: boolean,
): string {
  return [text, fixed ? 'put right' : '', struck ? 'struck out' : '']
    .filter(Boolean)
    .join(', ');
}
