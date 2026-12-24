// Marking pages on a Board, as Delete Pages marks those that go and Extract
// Pages those it takes: a click marks or unmarks a page, and the pages
// marked can also be typed as a range ("1-3, last"). Clicking and typing
// are two views of one choice, and each updates the other. The range is
// kept with the tab, so History puts the marks back; what is being typed is
// followed by the Board while it reads as pages, and settled when the field
// is left.

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { Board } from 'offlane-core/shared/pdf/board';
import {
  type Marked,
  markedBy,
  textOf,
  withMarks,
} from 'offlane-core/shared/pdf/marking';
import type { RangeContext } from 'offlane-core/shared/pdf/ranges';
import { useDraft } from '../../drafts';
import { useTabState } from '../../tabState';
import { smallButton } from '../../toolkit/styles';
import { PanelSection } from '../desk/Panel';

export interface Marking {
  /** What is being typed, or else what was last settled. */
  current: Marked;
  /** The pages marked, from 0: lowest first, or in the order marked. Text
   *  that can't be read leaves the marks as they last were. */
  marked: number[];
  /** The Board with the marks as its choice; null until there is one. */
  shown: Board | null;
  /** A change made on the Board: its choice becomes the marks, and the
   *  range is written from them. */
  choose(next: Board): void;
  /** Marks exactly these pages, from 0, in this order. */
  mark(pages: readonly number[]): void;
  /** What the range field needs. */
  field: {
    value: string;
    onType(text: string): void;
    onDone(text: string): void;
    problem: string;
  };
}

/**
 * The pages marked on the Board `now`, kept as the range text under the
 * tab's key `pages`. With `ordered`, marks keep the order they were made
 * in, and the range is written in that order ("8, 2-3"); otherwise lowest
 * first.
 */
export function useMarking({
  now,
  setBoard,
  context,
  ordered = false,
}: {
  now: Board | null;
  setBoard: (next: Board) => void;
  context: RangeContext;
  ordered?: boolean;
}): Marking {
  // The pages marked, as a range; empty marks none.
  const [pages, setPages] = useTabState('pages', '');
  // What is being typed in the range field, until it is left.
  const [typing, setTyping] = useState<string | null>(null);
  const keepTyped = (text: string) => {
    setTyping(null);
    setPages(text.trim());
  };
  useDraft(typing !== null && typing.trim() !== pages, () =>
    keepTyped(typing ?? ''),
  );

  const kept = useMemo(
    () => markedBy(pages, context, ordered),
    [pages, context, ordered],
  );
  const typed = useMemo(
    () => (typing === null ? null : markedBy(typing, context, ordered)),
    [typing, context, ordered],
  );
  // The Board, the count, the button and a run all go by this, so none of
  // them says other than the rest. Text that can't be read leaves the Board
  // as it was, and the button off until it is put right.
  const current = typed ?? kept;
  const marked = useMemo(
    () => (current.ok ? current.pages : kept.ok ? kept.pages : []),
    [current, kept],
  );
  const shown = useMemo(
    () => (now ? withMarks(now, marked, ordered) : null),
    [now, marked, ordered],
  );

  // A click on the Board writes the range, and what is typed is dropped.
  // Read through a ref, so a click handled after a render that hasn't
  // reached the Board yet still writes against the latest pages.
  const latest = useRef({ now, context, ordered });
  latest.current = { now, context, ordered };
  const choose = (next: Board) => {
    const at = latest.current;
    setBoard(next);
    setTyping(null);
    setPages(textOf(next, at.context, at.ordered));
  };
  const mark = (places: readonly number[]) => {
    const at = latest.current;
    if (!at.now) return;
    choose(withMarks(at.now, places, at.ordered));
  };

  return {
    current,
    marked,
    shown,
    choose,
    mark,
    field: {
      value: typing ?? pages,
      onType: setTyping,
      onDone: keepTyped,
      problem: current.ok ? '' : current.message,
    },
  };
}

/** The pages marked, as a range that can be typed, with a line saying how
 *  many are marked (or what is wrong with the text) and Unmark All. */
export function MarkedField({
  title,
  field,
  said,
  marked,
  onClear,
}: {
  /** The section's title, which names the field too: "Pages to Delete". */
  title: string;
  field: Marking['field'];
  /** What the line says while the text reads as pages. */
  said: string;
  /** How many are marked, so Unmark All shows only when there are some. */
  marked: number;
  onClear: () => void;
}) {
  const saidId = useId();
  const { value, onType, onDone, problem } = field;
  // Escape puts back what was there before typing began.
  const before = useRef(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) before.current = value;
  }, [editing, value]);
  return (
    <PanelSection title={title}>
      <input
        aria-label={title}
        value={value}
        placeholder="1-3, last"
        spellCheck={false}
        maxLength={4000}
        aria-invalid={problem !== ''}
        aria-describedby={saidId}
        onFocus={() => setEditing(true)}
        onChange={(event) => onType(event.target.value)}
        onBlur={(event) => {
          setEditing(false);
          onDone(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onDone(event.currentTarget.value);
          else if (event.key === 'Escape') {
            event.preventDefault();
            onDone(before.current);
          }
        }}
        className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent"
      />
      <div className="flex items-center justify-between gap-2">
        <p
          id={saidId}
          aria-live="polite"
          className={`text-[12px] tabular-nums ${problem ? 'text-danger' : 'text-ink-soft'}`}
        >
          {problem || said}
        </p>
        {marked > 0 && (
          <button type="button" onClick={onClear} className={smallButton}>
            Unmark All
          </button>
        )}
      </div>
    </PanelSection>
  );
}
