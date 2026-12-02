// One page or picture as it is and as it would be made, one over the
// other, at real size, with a handle between them to drag: to its left as
// it is, to its right as it would come out. The handle is a slider, so
// arrows, Page Up and Down, Home and End move it too. The PDF tools show
// pages in it, and Remove Background a picture with its subject cut out.
//
// While a new pair is drawn the last stays, dimmed, so the page doesn't
// jump; the first time, a grey page of the right shape stands in.

import { type PointerEvent, useId, useRef } from 'react';

import { handleAt, handleKey, handleWords } from '../../shared/pdf/beforeAfter';
import { smallButton } from './styles';

export interface BeforeAfterProps {
  /** The pictures' URLs, or null until the first pair is drawn. */
  before: string | null;
  after: string | null;
  /** The page's size as it is shown, in CSS pixels. */
  size: readonly [number, number];
  /** Where the handle is, from 0 to 100. */
  at: number;
  onAt: (at: number) => void;
  /** A new pair is being drawn. */
  drawing: boolean;
  /** Why the pair couldn't be drawn, or ''. */
  failed?: string;
  onRetry?: () => void;
  /** What a screen reader calls the page: "Page 3 of 12". */
  label: string;
  /** Classes for what is behind the picture as it would be made: a
   *  checkerboard, where it may be see-through. */
  behindAfter?: string;
  /** What "Drawing both…" says while a new pair is drawn. */
  drawingWords?: string;
}

export function BeforeAfter({
  before,
  after,
  size,
  at,
  onAt,
  drawing,
  failed = '',
  onRetry,
  label,
  behindAfter = '',
  drawingWords = 'Drawing both…',
}: BeforeAfterProps) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const failedId = useId();

  const follow = (event: PointerEvent) => {
    const bounds = box.current?.getBoundingClientRect();
    if (bounds) onAt(handleAt(event.clientX, bounds.left, bounds.width));
  };
  const shown = before !== null && after !== null;

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={box}
        role="group"
        aria-label={label}
        aria-busy={drawing}
        // Its size is the page's, only known once the page is open.
        style={{ width: size[0], height: size[1] }}
        className="relative shrink-0 cursor-ew-resize touch-none overflow-hidden rounded-[3px] bg-canvas shadow-float select-none"
        onPointerDown={(event) => {
          if (event.button !== 0 || !shown) return;
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => {
          if (dragging.current) follow(event);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onLostPointerCapture={() => {
          dragging.current = false;
        }}
      >
        {shown ? (
          <div
            className={`absolute inset-0 transition-opacity motion-reduce:transition-none ${
              drawing ? 'opacity-60' : ''
            }`}
          >
            <img
              src={before}
              alt=""
              draggable={false}
              className="absolute inset-0 size-full"
            />
            <img
              src={after}
              alt=""
              draggable={false}
              // Cut where the handle is, which the person moves.
              style={{ clipPath: `inset(0 0 0 ${at}%)` }}
              className={`absolute inset-0 size-full ${behindAfter}`}
            />
            <span className="absolute top-2 left-2 rounded-full bg-ink/70 px-2 text-[11px] leading-5 font-semibold text-canvas">
              Before
            </span>
            <span className="absolute top-2 right-2 rounded-full bg-ink/70 px-2 text-[11px] leading-5 font-semibold text-canvas">
              After
            </span>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Before and After"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(at)}
              aria-valuetext={handleWords(at)}
              aria-describedby={failed ? failedId : undefined}
              // Where the person put it.
              style={{ left: `${at}%` }}
              className="group absolute inset-y-0 -ml-3 flex w-6 cursor-ew-resize justify-center outline-none"
              onKeyDown={(event) => {
                const next = handleKey(event.key, at, event.shiftKey);
                if (next === null) return;
                event.preventDefault();
                onAt(next);
              }}
            >
              <span className="h-full w-0.5 bg-canvas shadow-[0_0_0_1px_rgba(0,0,0,0.25)]" />
              <span className="absolute top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full bg-canvas text-[11px] text-ink shadow-float group-focus-visible:ring-3 group-focus-visible:ring-accent">
                ⇆
              </span>
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 bg-field motion-safe:animate-pulse" />
        )}
        {(drawing || failed) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <p
              id={failedId}
              role="status"
              className="pointer-events-auto flex items-center gap-2 rounded-full bg-canvas px-3 py-1 text-[12px] text-ink-soft shadow-float"
            >
              {failed || drawingWords}
              {failed && onRetry && (
                <button type="button" onClick={onRetry} className={smallButton}>
                  Try Again
                </button>
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
