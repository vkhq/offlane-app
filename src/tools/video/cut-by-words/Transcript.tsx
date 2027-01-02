import {
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useLayoutEffect,
  useRef,
} from 'react';

import {
  isStruck,
  wordText,
  type WordEdits,
  type WordRange,
} from 'offlane-core/shared/media/wordEdits';
import type { TimedWord } from 'offlane-core/shared/text/words';
import {
  type Choice,
  foundAt,
  isChosen,
  rowWords,
  wordLabel,
} from '../../../shared/cutWordsPage';

/** The height of a row of words, in px: Tailwind's h-7. */
export const ROW_HEIGHT = 28;

/** The room either side of a word, in px, inside its own box: px-0.5. */
export const WORD_PAD = 4;

/** The room between two words of a row, in px: gap-x-1. */
export const WORD_GAP = 4;

/** The id a word's cell has, for the grid's active descendant. */
export const wordId = (id: string, index: number) => `${id}-w${index}`;

export type TranscriptProps = {
  /** The grid's own id, that its words' ids start with. */
  id: string;
  words: readonly TimedWord[];
  edits: WordEdits;
  /** The place of the first word of each row (see wrapRows). */
  starts: readonly number[];
  /** The rows drawn, both ends in (see rowsInView): no others are. */
  shown: { from: number; to: number };
  /** Words written without spaces between them. */
  unspaced: boolean;
  choice: Choice | null;
  /** The word being said as it plays. */
  saying: number | null;
  /** What Find found, and which of it is the one gone to. */
  found: readonly WordRange[];
  current: number | null;
  locked: boolean;
  scrollRef?: Ref<HTMLDivElement>;
  onScroll?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  onPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
};

/**
 * The transcript, as rows of words in a grid that scrolls: only the rows
 * `shown` are drawn, with room kept above and below them for the rest, so
 * a two-hour talk draws no more than a short one. A word struck out stays
 * readable, crossed through in the soft ink that reads on any tint; a word chosen is tinted; the word being said
 * is marked; what Find found is marked, and the one gone to more so.
 *
 * For VoiceOver it is a grid whose rows are the transcript's lines and
 * whose cells are its words, each read with whether it is struck out or
 * put right; several can be chosen, and the word the keys move is its
 * active descendant, which is always drawn.
 */
export function Transcript({
  id,
  words,
  edits,
  starts,
  shown,
  unspaced,
  choice,
  saying,
  found,
  current,
  locked,
  scrollRef,
  onScroll,
  onKeyDown,
  onPointerDown,
}: TranscriptProps) {
  // The room for the rows not drawn, set on the element itself as it is a
  // size worked out as the page scrolls, not a look.
  const above = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const rows = starts.length;
  useLayoutEffect(() => {
    if (above.current) {
      above.current.style.height = `${shown.from * ROW_HEIGHT}px`;
    }
    if (below.current) {
      const left = Math.max(0, rows - 1 - shown.to);
      below.current.style.height = `${left * ROW_HEIGHT}px`;
    }
  }, [shown.from, shown.to, rows]);

  const drawn: number[] = [];
  for (let row = shown.from; row <= shown.to && row < rows; row++) {
    drawn.push(row);
  }
  const focus = choice?.focus;

  return (
    <div
      ref={scrollRef}
      id={id}
      role="grid"
      aria-label="Transcript"
      aria-multiselectable="true"
      aria-readonly={locked || undefined}
      aria-rowcount={rows}
      aria-activedescendant={
        focus !== undefined ? wordId(id, focus) : undefined
      }
      tabIndex={0}
      onScroll={onScroll}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      className="group h-105 touch-none overflow-y-auto rounded-lg bg-canvas px-3 py-2 text-[14px] text-ink select-none"
    >
      <div ref={above} aria-hidden />
      {drawn.map((row) => {
        const { from, to } = rowWords(starts, row, words.length);
        const cells: number[] = [];
        for (let index = from; index <= to; index++) cells.push(index);
        return (
          <div
            key={row}
            role="row"
            aria-rowindex={row + 1}
            className={`flex h-7 items-center whitespace-nowrap ${unspaced ? '' : 'gap-x-1'}`}
          >
            {cells.map((index) => {
              const text = wordText(words, edits, index);
              const struck = isStruck(edits, index);
              const fixed = edits.fixes.has(index);
              const chosen = isChosen(choice, index);
              const at = foundAt(found, index);
              const tint = chosen
                ? 'bg-accent/25'
                : at >= 0 && at === current
                  ? 'bg-brand/30'
                  : at >= 0
                    ? 'bg-brand-soft'
                    : saying === index
                      ? 'bg-flow-soft'
                      : '';
              return (
                <span
                  key={index}
                  id={wordId(id, index)}
                  role="gridcell"
                  aria-selected={chosen}
                  aria-current={saying === index ? 'time' : undefined}
                  aria-label={wordLabel(text, struck, fixed)}
                  data-word={index}
                  className={[
                    'rounded px-0.5 leading-6',
                    tint,
                    struck && 'text-ink-soft line-through decoration-ink-soft',
                    fixed && !struck && 'text-accent-text',
                    saying === index &&
                      'underline decoration-flow decoration-2 underline-offset-4',
                    // The word the keys start from: quietly marked, and with the
                    // focus ring only while the transcript has the focus.
                    focus === index &&
                      'ring-1 ring-accent/60 group-focus-visible:focus-ring',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {text}
                </span>
              );
            })}
          </div>
        );
      })}
      <div ref={below} aria-hidden />
    </div>
  );
}
