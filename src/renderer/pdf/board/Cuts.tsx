// The parts a split PDF will be saved as, drawn over the Board: a tinted
// frame round each part's pages, row by row, and the part's name over its
// first page. Clicking the name edits it in place; ↵ keeps it, Esc puts it
// back. The tint tells parts next to each other apart; the name says which
// part it is, so the meaning never rests on colour alone.
//
// The frames are for the eye and the pointer: a screen reader hears where
// each part starts from the page itself, and names parts in the panel.

import { useEffect, useRef, useState } from 'react';

import { framesOf, partFirsts } from '../../../shared/pdf/parts';
import { useDraft } from '../../drafts';
import type { BoardView } from './Board';

/** Each part's tint: its frame and its name's label. Parts take them in
 *  turn. The frame is drawn over the pages, so it has no wash inside. The
 *  labels are dark enough for white text to read at 4.5:1. */
export const PART_TINTS = [
  {
    frame: 'border-sky-500/80',
    label: 'bg-sky-700',
  },
  {
    frame: 'border-amber-500/80',
    label: 'bg-amber-700',
  },
  {
    frame: 'border-emerald-500/80',
    label: 'bg-emerald-700',
  },
  {
    frame: 'border-violet-500/80',
    label: 'bg-violet-700',
  },
  {
    frame: 'border-pink-400/80',
    label: 'bg-pink-700',
  },
  {
    frame: 'border-teal-600/80',
    label: 'bg-teal-800',
  },
] as const;

/** The narrowest a name's label is drawn, whatever its frame. */
const LABEL_MIN = 56;
/** The widest a name being edited is. */
const EDIT_WIDTH = 200;

export interface CutsProps {
  view: BoardView;
  /** Each page's part, by place on the Board; null for a page left out. */
  partAt: readonly (number | null)[];
  /** Each part's name as it will be saved. */
  names: readonly string[];
  /** What a part's name says on hover: its pages and size. */
  about?: (part: number) => string;
  /** A part's name typed in place; '' gives it back its own. */
  onRename: (part: number, name: string) => void;
}

export function Cuts({ view, partAt, names, about, onRename }: CutsProps) {
  const [editing, setEditing] = useState<number | null>(null);
  const firsts = partFirsts(partAt);
  const frames = framesOf(view.grid, view.first, view.last, partAt, firsts);
  // A part that is no longer there isn't edited.
  const shown = editing !== null && editing < names.length ? editing : null;
  return (
    <>
      {frames.map((frame) => {
        const tint = PART_TINTS[frame.part % PART_TINTS.length];
        return (
          <div
            key={`${frame.part}:${frame.from}`}
            aria-hidden
            className={`pointer-events-none absolute rounded-lg border-2 ${tint.frame}`}
            // Where a frame goes is measured from the pages' shapes.
            style={{
              left: frame.x,
              top: frame.y,
              width: frame.w,
              height: frame.h,
            }}
          />
        );
      })}
      {frames
        .filter((frame) => frame.named)
        .map((frame) => {
          const tint = PART_TINTS[frame.part % PART_TINTS.length];
          const name = names[frame.part] ?? '';
          const place = { left: frame.x + 8, top: frame.y - 9 };
          if (shown === frame.part)
            return (
              <NameField
                key={`name:${frame.part}`}
                part={frame.part}
                name={name}
                place={place}
                onDone={(typed) => {
                  setEditing(null);
                  if (typed !== null && typed !== name)
                    onRename(frame.part, typed);
                }}
              />
            );
          return (
            <button
              key={`name:${frame.part}`}
              type="button"
              tabIndex={-1}
              aria-hidden
              title={`${about?.(frame.part) ?? name} · Click to Rename`}
              // The marquee and dragging start from a press on the Board;
              // a press here is the name's own, and the keys stay with the
              // list.
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                setEditing(frame.part);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              className={`absolute z-10 h-4.5 cursor-text truncate rounded-full px-2 text-left text-[11px] leading-4.5 font-semibold text-white shadow-float ${tint.label}`}
              // As a frame, placed from the pages' shapes; never wider than
              // its frame, so names of parts side by side don't cover each
              // other.
              style={{
                ...place,
                maxWidth: Math.max(LABEL_MIN, frame.w - 16),
              }}
            >
              {name}
            </button>
          );
        })}
    </>
  );
}

/** A part's name, being typed over its label. */
function NameField({
  part,
  name,
  place,
  onDone,
}: {
  part: number;
  name: string;
  place: { left: number; top: number };
  /** What was typed, or null to keep the name it had. */
  onDone: (typed: string | null) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);
  const done = useRef(false);
  const finish = (typed: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(typed);
  };
  useDraft(value.trim() !== name, () => finish(value.trim()));
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  return (
    <input
      ref={field}
      value={value}
      maxLength={200}
      aria-label={`Name of Part ${part + 1}`}
      spellCheck={false}
      onChange={(event) => setValue(event.target.value)}
      // What is typed here is the field's own: the Board's keys (Space,
      // the arrows, ⌘A) and its pointer work stay out of it.
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(value.trim());
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(null);
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={() => finish(value.trim())}
      className="absolute z-20 h-6 -translate-y-0.75 rounded-md border border-brand bg-canvas px-1.5 text-[12px] text-ink shadow-float outline-none"
      // Placed where the name was, from the pages' shapes.
      style={{ ...place, width: EDIT_WIDTH }}
    />
  );
}
