// Text typed onto a PDF's pages, in place. Picking up Text and clicking a
// page puts an empty box there with the caret in it; what is typed shows
// at once, in the face, size and colour it is saved in (Noto Sans, black
// or blue), and the box grows to fit it. Esc, ⌘↵ or a click elsewhere
// finishes; ↵ on a chosen text, or a double click, types in it again. A
// text left empty goes.
//
// While a text is chosen, or Text is picked up, the panel has its size and
// colour; what is chosen there is used for the next text too.
//
// Every change is a step that can be undone; a run of typing is one step.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import type { TextColour } from 'offlane-core/shared/pdf/jobs';
import type { Carried, TextWrite, Thing } from 'offlane-core/shared/pdf/place';
import {
  EMPTY_WIDTH,
  LINE_HEIGHT,
  OFFERED,
  TEXT_SIZES_OFFERED,
  type TextChoice,
  isBlank,
  linesOf,
  offeredSize,
  textWidth,
} from 'offlane-core/shared/pdf/typing';
import { SelectMenu } from '../../toolkit/SelectMenu';
import { SWATCH_EDGE } from './ink';
import { PanelSection } from '../desk/Panel';
import type { Placing } from '../viewer/Things';

export type TextOnPage = Extract<Thing, { kind: 'text' }>;

/** Each colour's name and how the screen shows it: as the file writes
 *  it, plain black, and the blue a signature is drawn in. */
export const TEXT_COLOURS: Record<
  TextColour,
  { name: string; text: string; swatch: string }
> = {
  black: { name: 'Black', text: 'text-black', swatch: 'bg-black' },
  blue: { name: 'Blue', text: 'text-blue-800', swatch: 'bg-blue-800' },
};

const COLOURS: readonly TextColour[] = ['black', 'blue'];

/** The face text is written in, as the app loads it. */
const FACE = '"Noto Sans Variable", sans-serif';

/** Measured at this size and scaled, so small sizes aren't rounded. */
const MEASURE_AT = 100;

let context: CanvasRenderingContext2D | null | undefined;

/** How wide the longest line of `text` is at `size`, in points: as the
 *  page lays it out, in the face it is saved in. */
export function measureText(text: string, size: number): number {
  if (context === undefined) {
    context =
      typeof document === 'undefined'
        ? null
        : document.createElement('canvas').getContext('2d');
  }
  const lines = linesOf(text.replace(/\t/g, ' '));
  if (!context) {
    // Without a canvas, a fair guess: about half the size a letter.
    return Math.max(...lines.map((line) => [...line].length)) * size * 0.55;
  }
  context.font = `400 ${MEASURE_AT}px ${FACE}`;
  const widest = Math.max(
    ...lines.map((line) => context!.measureText(line).width),
  );
  return (widest * size) / MEASURE_AT;
}

/** Text picked up to be placed, empty, in the size and colour chosen. */
export function textCarried(choice: TextChoice): Carried {
  return {
    kind: 'text',
    text: '',
    size: choice.size,
    ...(choice.colour !== 'black' && { colour: choice.colour }),
    width: EMPTY_WIDTH * choice.size,
    height: LINE_HEIGHT * choice.size,
  };
}

export interface TextThings {
  /** The text being typed in, or null. */
  editing: string | null;
  /** Starts typing in a text, by its id. */
  edit: (id: string) => void;
  /** A change to a text, its box made to fit. `join` makes it part of the
   *  last step, if that was the same kind of change. */
  write: (id: string, change: Omit<TextWrite, 'width'>, join?: boolean) => void;
  /** How the Viewer draws a text, or undefined for anything else. */
  face: (thing: Thing, scale: number) => ReactNode;
}

/**
 * Typing in texts on a Viewer's pages. `letGo` gives the focus back to the
 * pages when a text that was being typed in goes.
 */
export function useTextThings({
  placing,
  letGo,
}: {
  placing: Placing;
  letGo: () => void;
}): TextThings {
  const [editing, setEditing] = useState<string | null>(null);
  const latest = useRef(placing);
  latest.current = placing;

  // A text just placed, with nothing in it, is typed in at once.
  const { selected, things } = placing;
  const chosen = things.find(({ id }) => id === selected);
  const startTyping =
    chosen?.kind === 'text' && !chosen.date && isBlank(chosen.text)
      ? chosen.id
      : null;
  useEffect(() => {
    if (startTyping) setEditing(startTyping);
  }, [startTyping]);

  // A text undone or removed while being typed in is no longer.
  const editingNow =
    editing !== null && things.some(({ id }) => id === editing)
      ? editing
      : null;

  const write: TextThings['write'] = (id, change, join = false) => {
    const thing = latest.current.things.find((one) => one.id === id);
    if (thing?.kind !== 'text') return;
    const text = change.text ?? thing.text;
    const size = change.size ?? thing.size;
    const width = textWidth(measureText(text, size), text, size);
    latest.current.run({ do: 'write', id, ...change, width }, join);
  };

  const finish = (id: string, refocus: boolean) => {
    setEditing((now) => (now === id ? null : now));
    const now = latest.current;
    const thing = now.things.find((one) => one.id === id);
    if (thing?.kind === 'text' && isBlank(thing.text)) {
      now.run({ do: 'remove', ids: [id] });
      if (refocus) letGo();
    }
  };

  return {
    editing: editingNow,
    edit: (id) => {
      const thing = latest.current.things.find((one) => one.id === id);
      if (thing?.kind === 'text') setEditing(id);
    },
    write,
    face: (thing, scale) => {
      if (thing.kind !== 'text') return undefined;
      return thing.id !== '' && thing.id === editingNow ? (
        <TextEditor
          key={thing.id}
          thing={thing}
          scale={scale}
          onType={(text, join) => write(thing.id, { text }, join)}
          onUndo={() => latest.current.undo()}
          onRedo={() => latest.current.redo()}
          onDone={(refocus) => finish(thing.id, refocus)}
        />
      ) : (
        <TextFace
          thing={thing}
          scale={scale}
          onOpen={
            thing.id === ''
              ? undefined
              : () => {
                  latest.current.select(thing.id);
                  setEditing(thing.id);
                }
          }
        />
      );
    },
  };
}

/** Shown in a text with nothing typed in it. */
const EMPTY = 'Text';

/** A text as it is saved: filling its box, a line for each. */
export function TextFace({
  thing,
  scale,
  onOpen,
}: {
  thing: TextOnPage;
  scale: number;
  /** A double click types in it. */
  onOpen?: () => void;
}) {
  const blank = isBlank(thing.text);
  return (
    <span
      onDoubleClick={onOpen}
      className={`block size-full leading-[1.2] whitespace-pre ${
        blank ? 'text-ink-soft' : TEXT_COLOURS[thing.colour ?? 'black'].text
      }`}
      style={{ fontSize: thing.size * scale }}
    >
      {blank ? EMPTY : thing.text}
    </span>
  );
}

/** The most a text may hold, as a run takes it. */
const MOST_LETTERS = 2_000;

/**
 * Typing in a text, right on its page: a field that fills its box, in its
 * face, size and colour, so what is typed is where it will be saved. The
 * keys are its own while it has them; ⌘Z undoes typing as a step.
 */
function TextEditor({
  thing,
  scale,
  onType,
  onUndo,
  onRedo,
  onDone,
}: {
  thing: TextOnPage;
  scale: number;
  /** `join`: part of the same run of typing as the last. */
  onType: (text: string, join: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Typing has finished; `refocus` when by a key, so the focus stays. */
  onDone: (refocus: boolean) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  // The first change while typing is a step of its own; the rest join it.
  const typed = useRef(false);
  // Set as typing is finished by a key, which moves the focus on itself.
  const closing = useRef(false);

  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    const end = element.value.length;
    element.setSelectionRange(end, end);
  }, []);

  const done = () => {
    // The text and its thing keep the focus, so the arrows move it.
    const holder = field.current?.closest<HTMLElement>('[data-thing]');
    closing.current = true;
    onDone(true);
    holder?.focus({ preventScroll: true });
  };

  return (
    <textarea
      ref={field}
      aria-label={thing.date ? 'Date' : 'Text'}
      aria-description="Esc or ⌘↵ finishes."
      value={thing.text}
      maxLength={MOST_LETTERS}
      rows={linesOf(thing.text).length}
      wrap="off"
      spellCheck={false}
      autoComplete="off"
      placeholder={EMPTY}
      onChange={(event) => {
        onType(event.target.value.slice(0, MOST_LETTERS), typed.current);
        typed.current = true;
      }}
      onKeyDown={(event) => {
        // Keys typed here are the text's, not the thing's or the pages'.
        event.stopPropagation();
        const meta = event.metaKey && !event.ctrlKey && !event.altKey;
        // Tab finishes too, leaving the focus on the text, from where it
        // goes on as from anything placed.
        if (
          event.key === 'Escape' ||
          event.key === 'Tab' ||
          (meta && !event.shiftKey && event.key === 'Enter')
        ) {
          event.preventDefault();
          done();
        } else if (meta && event.key.toLowerCase() === 'z') {
          event.preventDefault();
          typed.current = false;
          if (event.shiftKey) onRedo();
          else onUndo();
        }
      }}
      // Pressing in the field places the caret; it doesn't move the text.
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onBlur={(event) => {
        if (closing.current) return;
        // The text's own frame taking the focus, as it does once it is
        // placed, isn't finishing: the caret comes back.
        const holder = field.current?.closest('[data-thing]');
        if (holder && event.relatedTarget === holder) {
          queueMicrotask(() => field.current?.focus({ preventScroll: true }));
          return;
        }
        // Nor is leaving the app for a moment.
        if (document.hasFocus()) onDone(false);
      }}
      className={`block size-full resize-none overflow-hidden border-0 bg-transparent p-0 leading-[1.2] whitespace-pre outline-none select-text placeholder:text-ink-faint ${
        TEXT_COLOURS[thing.colour ?? 'black'].text
      }`}
      style={{ fontSize: thing.size * scale }}
    />
  );
}

/** A size as the menu shows it. */
const sizeWords = (size: number) => `${Math.round(size * 10) / 10} pt`;

/**
 * The panel's part for text: its size and colour. Changes the chosen text
 * when there is one, and is what the next text is made with either way.
 */
export function TextSettings({
  thing,
  choice,
  onChoice,
  onWrite,
  children,
}: {
  /** The text chosen on the pages, or null while Text is picked up. */
  thing: TextOnPage | null;
  /** Shown first: for a date, its day and how it is written. */
  children?: ReactNode;
  choice: TextChoice;
  onChoice: (choice: TextChoice) => void;
  onWrite: (change: Omit<TextWrite, 'width'>) => void;
}) {
  const size = thing ? thing.size : choice.size;
  const colour = thing ? (thing.colour ?? 'black') : choice.colour;
  // A text made larger by its grips may be at a size not in the list: it
  // is shown as it is, and can be chosen again.
  const sizes: number[] = [...TEXT_SIZES_OFFERED];
  const shown = Math.round(size * 10) / 10;
  if (!sizes.includes(shown)) sizes.push(shown);
  sizes.sort((a, b) => a - b);

  const setSize = (next: number) => {
    onChoice({ ...choice, size: offeredSize(next) });
    if (thing) onWrite({ size: next });
  };
  const setColour = (next: TextColour) => {
    onChoice({ ...choice, colour: next });
    if (thing) onWrite({ colour: next });
  };

  return (
    <PanelSection title={thing?.date ? 'Date' : 'Text'}>
      {children}
      <div className="flex items-center gap-3">
        <SelectMenu
          label="Text Size"
          hint={`Text Size: ${sizeWords(size)}`}
          value={String(shown)}
          choices={sizes.map((one) => [String(one), sizeWords(one)])}
          onChange={(chosen) => setSize(Number(chosen))}
          className="h-6.5 w-18 shrink-0 rounded-md px-2 text-left text-[12px] font-medium text-ink tabular-nums ring-1 ring-ink/10"
        >
          {sizeWords(shown)}
        </SelectMenu>
        <div
          role="radiogroup"
          aria-label="Text Colour"
          className="flex items-center gap-2"
        >
          {COLOURS.map((one) => {
            const on = one === colour;
            return (
              <button
                key={one}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={TEXT_COLOURS[one].name}
                title={TEXT_COLOURS[one].name}
                onClick={() => setColour(one)}
                className={`size-5 rounded-full ring-offset-2 ring-offset-canvas outline-none focus-visible:ring-3 focus-visible:ring-accent ${SWATCH_EDGE} ${TEXT_COLOURS[one].swatch} ${
                  on ? 'ring-2 ring-ink-soft' : ''
                }`}
              />
            );
          })}
        </div>
      </div>
      <p className="text-[12px] text-ink-soft">
        {thing
          ? 'Double-click it, or press ↵, to type in it.'
          : `Click where it goes, then type. ${OFFERED.min} to ${OFFERED.max} pt.`}
      </p>
    </PanelSection>
  );
}
