import { useEffect, useRef, useState } from 'react';

import {
  LINE_HEIGHT,
  MOST_LINES,
  MOST_TEXT,
  type Point,
} from 'offlane-core/shared/images/markup';
import { useDraft } from '../../ui';

/**
 * Where text is typed on the picture: at the place it will be drawn, in
 * its colour and size at the zoom shown, in the face it is saved in.
 * Return keeps it (Shift or Option with Return starts a new line), Escape
 * leaves it as it was, and so does clicking elsewhere, which keeps it too.
 * Keys typed here are the field's alone: they never reach the picture or
 * the page's ⌘↵.
 */
export function TextField({
  at,
  initial,
  colour,
  size,
  zoom,
  onDone,
}: {
  at: Point;
  initial: string;
  colour: string;
  size: number;
  zoom: number;
  /** The words to keep, or null to leave things as they were. */
  onDone: (text: string | null) => void;
}) {
  const [text, setText] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  useDraft(text !== initial, () => finish(text));
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const lines = text.split('\n');
  const longest = Math.max(4, ...lines.map((line) => [...line].length));
  return (
    <textarea
      ref={field}
      aria-label="Words to add"
      value={text}
      maxLength={MOST_TEXT}
      rows={Math.min(MOST_LINES, lines.length)}
      cols={longest + 1}
      spellCheck={false}
      onChange={(event) => {
        const next = event.target.value;
        if (next.split('\n').length <= MOST_LINES) setText(next);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(null);
        } else if (
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.altKey &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          finish(text);
        } else if (event.key === 'Enter' && event.altKey) {
          // Option-Return is a new line, as Shift-Return is.
          event.preventDefault();
          const element = event.currentTarget;
          const { selectionStart: start, selectionEnd: end } = element;
          setText(`${text.slice(0, start)}\n${text.slice(end)}`);
        }
      }}
      onBlur={() => finish(text)}
      className="absolute resize-none overflow-hidden rounded-xs border-none bg-white/60 p-0 font-sans whitespace-pre outline-2 outline-accent [font-kerning:none] [font-variant-ligatures:none]"
      style={{
        left: at[0] * zoom,
        top: at[1] * zoom,
        color: colour,
        fontSize: size * zoom,
        lineHeight: LINE_HEIGHT,
      }}
    />
  );
}
