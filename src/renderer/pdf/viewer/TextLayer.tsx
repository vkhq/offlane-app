// The words on a page in the Viewer, clear, over its picture, so they can be
// selected and copied as on any page of text. Each word is laid where it is
// printed and stretched across to its width, in the order the page is read,
// so a selection runs as the text does.
//
// Copying is the Viewer's own: ⌘C on a selection that takes in any page's
// words gives those words with their lines joined and words broken by a
// hyphen made whole again (see shared/pdf/textLayer.ts). A PDF that asks
// not to have its text copied has no words to select, and pressing on one
// of its pages says why; so does a page that is only a picture.
//
// Words are asked of main a moment after a page is drawn, so pages passed
// in a quick scroll don't ask, and the last pages read are kept.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { PageText, Word } from 'offlane-core/shared/pdf/text';
import {
  type WordPoint,
  copiedText,
  pressNote,
  wordPlace,
} from '../../../shared/pdf/textLayer';
import type { PdfId, Turn } from 'offlane-core/shared/pdf/types';

export interface TextLayerProps {
  doc: PdfId | null;
  page: number;
  version: number;
  /** CSS pixels to a point, as the page is drawn now. */
  scale: number;
  /** The page's size as the file shows it, in CSS pixels: the layer is
   *  turned with the picture, by `className`. */
  width: number;
  height: number;
  /** The page's own turn, as the file gives it: its text runs that way. */
  fileTurn: Turn;
  /** The PDF asks not to have its text copied. */
  copyLimited: boolean;
  /** Places the layer over the picture, and turns it as the picture is. */
  className: string;
}

/** How long a page is drawn before its words are asked for. */
const ASK_AFTER = 120;

/** How long a note stays after a press. */
const NOTE_FOR = 4000;

/** How far above a press its note shows, in CSS pixels. */
const NOTE_ABOVE = 40;

export function TextLayer({
  doc,
  page,
  version,
  scale,
  width,
  height,
  fileTurn,
  copyLimited,
  className,
}: TextLayerProps) {
  const text = usePageText(copyLimited ? null : doc, page, version);
  const words = text?.words ?? none;
  const places = useMemo(() => {
    const measure = measurer();
    return words.map((word) =>
      wordPlace(
        word.box,
        scale,
        measure(word.text),
        fileTurn,
        Math.max(width, height),
      ),
    );
  }, [words, scale, fileTurn, width, height]);

  // The layer is known to the copy handler while it shows words.
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = layer.current;
    if (!element || words.length === 0) return;
    return holdLayer(element, words);
  }, [words]);

  // The note shows a little above where the page was pressed, so it is in
  // view however far into a large page that was.
  const [note, setNote] = useState<{ said: string; top: number } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(noteTimer.current), []);
  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    const said = pressNote(text, copyLimited);
    if (!said) return;
    const page = event.currentTarget.parentElement?.getBoundingClientRect();
    const top = page ? event.clientY - page.top - NOTE_ABOVE : 0;
    setNote({ said, top: Math.max(NOTE_ABOVE / 4, top) });
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), NOTE_FOR);
  };

  if (doc === null) return null;

  return (
    <>
      <div
        ref={layer}
        onPointerDown={onPointerDown}
        className={`${className} ${
          words.length > 0 ? 'cursor-text select-text' : 'select-none'
        }`}
        style={{ width, height }}
      >
        {words.map((word, i) => (
          <span
            key={i}
            data-word={i}
            className={wordClass}
            style={{
              left: places[i].left,
              top: places[i].top,
              fontSize: places[i].size,
              transform: `rotate(${places[i].turn}deg) scaleX(${places[i].stretch})`,
            }}
          >
            {word.text}
          </span>
        ))}
      </div>
      <div
        role="status"
        aria-live="polite"
        className={
          note
            ? 'pointer-events-none absolute left-1/2 max-w-[90%] -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-center text-[12px] text-white shadow-float'
            : 'sr-only'
        }
        style={note ? { top: note.top } : undefined}
      >
        {note?.said}
      </div>
    </>
  );
}

const wordClass =
  'absolute origin-top-left font-sans leading-none whitespace-pre text-transparent selection:bg-brand/30 selection:text-transparent';

const none: readonly Word[] = [];

// Words read, kept for the pages last shown. An id belongs to one window
// and a version goes up when its file is read again, so a key never stands
// for other words.

const KEEP = 64;
const known = new Map<string, PageText>();

function remember(key: string, text: PageText) {
  known.delete(key);
  known.set(key, text);
  while (known.size > KEEP) known.delete(known.keys().next().value as string);
}

/** A page's words, once main has told them; null before, or when `doc` is
 *  null. One that can't be read has none to select. */
function usePageText(
  doc: PdfId | null,
  page: number,
  version: number,
): PageText | null {
  const key = doc === null ? null : `${doc}@${version}:${page}`;
  const [read, setRead] = useState<{ key: string; text: PageText } | null>(
    null,
  );
  const cached = key === null ? undefined : known.get(key);

  useEffect(() => {
    if (doc === null || key === null || known.has(key)) return;
    let live = true;
    const timer = setTimeout(() => {
      window.pdf
        .text(doc, page)
        .then((text) => {
          remember(key, text);
          if (live) setRead({ key, text });
        })
        // A page whose words can't be read is still shown; it has nothing
        // to select.
        .catch(() => {});
    }, ASK_AFTER);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [doc, page, key]);

  if (key === null) return null;
  return cached ?? (read?.key === key ? read.text : null);
}

// Measuring words: in the font they are laid in, once at a size of 100 and
// scaled, so each word's stretch is worked out without laying it out.

let context: CanvasRenderingContext2D | null | undefined;

/** Measures text at a font size of 1, in CSS pixels; 0 when it can't. */
function measurer(): (text: string) => number {
  if (context === undefined) {
    context = document.createElement('canvas').getContext('2d');
    if (context) {
      const family = getComputedStyle(document.documentElement)
        .getPropertyValue('--font-sans')
        .trim();
      context.font = `100px ${family || 'sans-serif'}`;
    }
  }
  const measuring = context;
  if (!measuring) return () => 0;
  return (text) => measuring.measureText(text).width / 100;
}

// Copying. One handler for the whole window looks at every page's layer the
// selection takes in, as a selection may run over several pages.

const layers = new Map<HTMLElement, readonly Word[]>();

/** Makes `element`'s words known to the copy handler, until the returned
 *  function is called. */
function holdLayer(element: HTMLElement, words: readonly Word[]) {
  layers.set(element, words);
  if (layers.size === 1) document.addEventListener('copy', onCopy);
  return () => {
    if (layers.get(element) !== words) return;
    layers.delete(element);
    if (layers.size === 0) document.removeEventListener('copy', onCopy);
  };
}

function onCopy(event: ClipboardEvent) {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const taken = [...layers]
    .filter(([element]) => range.intersectsNode(element))
    .sort(([a], [b]) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
  if (taken.length === 0 || !event.clipboardData) return;
  const text = copiedText(
    taken.map(([element, words]) => ({
      words,
      from: pointOf(range.startContainer, range.startOffset, element, words, 0),
      to: pointOf(range.endContainer, range.endOffset, element, words, 1),
    })),
  );
  if (!text) return;
  event.clipboardData.setData('text/plain', text);
  event.preventDefault();
}

/**
 * Where a selection's start (`side` 0) or end (`side` 1), given as the
 * browser gives it, falls in a layer's words. One outside the layer is
 * before its first word or after its last.
 */
function pointOf(
  node: Node,
  offset: number,
  element: HTMLElement,
  words: readonly Word[],
  side: 0 | 1,
): WordPoint {
  const last = words.length - 1;
  const end = (word: number): WordPoint => ({
    word,
    offset: words[word].text.length,
  });
  if (!element.contains(node))
    return side === 0 ? { word: 0, offset: 0 } : end(last);
  // Between the layer's own children, which are its words in order.
  if (node === element) {
    if (side === 0) return { word: offset, offset: 0 };
    return offset > 0
      ? end(Math.min(offset - 1, last))
      : { word: 0, offset: 0 };
  }
  const holder = node instanceof Element ? node : node.parentElement;
  const span = holder?.closest<HTMLElement>('[data-word]');
  const word = Number(span?.dataset.word);
  if (!span || !Number.isInteger(word) || word < 0 || word > last) {
    return side === 0 ? { word: 0, offset: 0 } : end(last);
  }
  if (node.nodeType === Node.TEXT_NODE) return { word, offset };
  return offset > 0 ? end(word) : { word, offset: 0 };
}
