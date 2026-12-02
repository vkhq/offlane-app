// Moving pages on the Board by dragging them, and taking files dragged in
// from the Finder. A drag is drawn with pointer events, not the browser's
// own dragging, so it can show the pages parting and be cancelled cleanly:
// Esc, leaving the window, letting go outside the Board, or the pages
// changing under it all put everything back, and nothing stays carried.
//
// The pages picked up stay faded in their places while a small stack with
// their count follows the pointer; the pages beside the place they would go
// move apart and a line shows it. Held near the top or bottom of the view
// the Board scrolls, faster nearer the edge. ⌥ held as they are let go
// leaves them where they were and puts copies there instead.

import {
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { Plus } from '../../components/icons';
import type { Board } from '../../../shared/pdf/board';
import type { BoardEdit } from '../../../shared/pdf/boardMenu';
import {
  type DropGap,
  carriedBy,
  dragBegins,
  dropCommand,
  gapNear,
  pickedHeard,
} from '../../../shared/pdf/drag';
import { type Grid, edgeSpeed } from '../../../shared/pdf/grid';
import type { BoardCommand } from '../../../shared/pdf/board';
import type { PdfId, PdfInfo } from '../../../shared/pdf/types';
import { ROW_DRAG } from '../../toolkit/pageDrops';
import { PageThumb } from '../PageThumb';

/** A press on a page that may become a drag. */
interface Press {
  pointer: number;
  key: string;
  /** Where it began, in the window's pixels. */
  from: { x: number; y: number };
}

/** Pages being carried. */
interface Carry {
  pointer: number;
  keys: string[];
  /** The pages as the drag began: a change to them ends it. */
  pages: Board['pages'];
  /** Where the pointer is, in the window's pixels. */
  at: { x: number; y: number };
  frame: number;
}

/** What the Board draws for a drag under way. */
export interface Carrying {
  keys: ReadonlySet<string>;
  /** The first page picked up, drawn on top of the stack. */
  top: string;
  count: number;
  copy: boolean;
}

export interface Drag {
  carrying: Carrying | null;
  /** Where pages or files would land now. */
  gap: DropGap | null;
  /** Where the stack is drawn; the hook moves it with the pointer. */
  stack: RefObject<HTMLDivElement | null>;
  handlers: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: () => void;
    onLostPointerCapture: () => void;
    onDragOver: (event: ReactDragEvent<HTMLElement>) => void;
    onDragLeave: (event: ReactDragEvent<HTMLElement>) => void;
    onDrop: (event: ReactDragEvent<HTMLElement>) => void;
  };
  /** Puts carried pages back. True if some were being carried. */
  cancel: () => boolean;
}

export function useDrag({
  scroller,
  board,
  grid,
  edits,
  onBoard,
  onDrop,
  onFiles,
  say,
}: {
  scroller: RefObject<HTMLElement | null>;
  board: Board;
  grid: Grid;
  edits: ReadonlySet<BoardEdit>;
  onBoard: (board: Board) => void;
  /** Pages let go at a gap: a move, or copies with ⌥. */
  onDrop: (command: BoardCommand) => void;
  /** Files from the Finder let go at a gap. Without it, the Board leaves
   *  them to the page around it. */
  onFiles?: (files: File[], before: string | null) => void;
  /** Tells a screen reader. */
  say: (words: string) => void;
}): Drag {
  const [carrying, setCarrying] = useState<Carrying | null>(null);
  const [gap, setGap] = useState<DropGap | null>(null);
  const stack = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const carry = useRef<Carry | null>(null);
  const copying = useRef(false);
  const shownGap = useRef<DropGap | null>(null);

  const latest = useRef({ board, grid, edits, onBoard, onDrop, onFiles, say });
  useLayoutEffect(() => {
    latest.current = { board, grid, edits, onBoard, onDrop, onFiles, say };
  });

  const canMove = () => latest.current.edits.has('move');
  // Copies are new pages put in, so a tool must allow both.
  const canCopy = () =>
    latest.current.edits.has('duplicate') && latest.current.edits.has('blank');

  /** A point in the window, in the Board's own pixels. */
  const inBoard = (x: number, y: number) => {
    const element = scroller.current;
    if (!element) return { x, y };
    const edge = element.getBoundingClientRect();
    return {
      x: x - edge.left + element.scrollLeft,
      y: y - edge.top + element.scrollTop,
    };
  };

  const showGap = (next: DropGap | null) => {
    const was = shownGap.current;
    if (
      was === next ||
      (was &&
        next &&
        was.before === next.before &&
        was.row === next.row &&
        was.x === next.x)
    )
      return;
    shownGap.current = next;
    setGap(next);
  };

  const gapFor = (x: number, y: number) =>
    gapNear(inBoard(x, y), latest.current.grid);

  const placeStack = (x: number, y: number) => {
    const element = stack.current;
    // Its place is only known as the pointer moves, so it is set here.
    if (element) element.style.transform = `translate(${x}px, ${y}px)`;
  };

  const setCopy = (copy: boolean) => {
    const now = copy && canCopy();
    if (now === copying.current) return;
    copying.current = now;
    setCarrying((was) => (was ? { ...was, copy: now } : was));
  };

  /** Ends a drag without dropping; gives what was carried, if anything. */
  const stop = (): Carry | null => {
    press.current = null;
    const now = carry.current;
    if (!now) return null;
    carry.current = null;
    cancelAnimationFrame(now.frame);
    setCarrying(null);
    showGap(null);
    const element = scroller.current;
    if (element?.hasPointerCapture(now.pointer))
      element.releasePointerCapture(now.pointer);
    return now;
  };

  const cancel = () => {
    if (!stop()) return false;
    latest.current.say('Put back.');
    return true;
  };

  const follow = (now: Carry) => {
    // The pages changed while carrying (undone, say): what was picked up
    // may be gone, so the drag ends rather than drop on a Board it didn't
    // start on.
    if (latest.current.board.pages !== now.pages) {
      cancel();
      return;
    }
    placeStack(now.at.x, now.at.y);
    showGap(gapFor(now.at.x, now.at.y));
  };

  // Each frame while carrying, the Board scrolls if the pointer is near an
  // edge, and the line follows the pages under it.
  const tick = () => {
    const now = carry.current;
    const element = scroller.current;
    if (!now || !element) return;
    const edge = element.getBoundingClientRect();
    const speed = edgeSpeed(now.at.y, edge.top, edge.bottom);
    if (speed !== 0) {
      const before = element.scrollTop;
      element.scrollTop += speed;
      if (element.scrollTop !== before) follow(now);
    }
    now.frame = requestAnimationFrame(tick);
  };

  const begin = (event: ReactPointerEvent<HTMLElement>, from: Press) => {
    const element = scroller.current;
    if (!element) return;
    const picked = carriedBy(latest.current.board, from.key);
    if (picked.keys.length === 0) return;
    if (picked.board !== latest.current.board)
      latest.current.onBoard(picked.board);
    element.setPointerCapture(event.pointerId);
    const now: Carry = {
      pointer: event.pointerId,
      keys: picked.keys,
      pages: picked.board.pages,
      at: { x: event.clientX, y: event.clientY },
      frame: 0,
    };
    carry.current = now;
    copying.current = event.altKey && canCopy();
    setCarrying({
      keys: new Set(picked.keys),
      top: picked.keys.includes(from.key) ? from.key : picked.keys[0],
      count: picked.keys.length,
      copy: copying.current,
    });
    now.frame = requestAnimationFrame(tick);
    latest.current.say(pickedHeard(picked.keys.length));
  };

  // While carrying: Esc puts the pages back wherever the focus is, ⌥ shows
  // whether letting go copies, and leaving the window ends the drag.
  const active = carrying !== null;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancel();
        return;
      }
      setCopy(event.altKey);
    };
    const onBlur = () => void cancel();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('blur', onBlur);
    };
    // `cancel` and `setCopy` read only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // The Board going ends a drag; nothing is left carried.
  useEffect(
    () => () => void stop(),
    // `stop` reads only refs, so the one from the first draw is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The stack is drawn at the pointer from its first frame.
  useLayoutEffect(() => {
    const now = carry.current;
    if (now && carrying) placeStack(now.at.x, now.at.y);
  }, [carrying]);

  /** The files in a drop, folders left out: the Board takes PDFs. */
  const filesOf = (data: DataTransfer) =>
    [...data.items].flatMap((item) => {
      if (item.kind !== 'file' || item.webkitGetAsEntry()?.isDirectory)
        return [];
      const file = item.getAsFile();
      return file ? [file] : [];
    });

  const takesFiles = (event: ReactDragEvent<HTMLElement>) =>
    latest.current.onFiles !== undefined &&
    event.dataTransfer.types.includes('Files') &&
    !event.dataTransfer.types.includes(ROW_DRAG);

  const handlers: Drag['handlers'] = {
    onPointerDown: (event) => {
      if (event.button !== 0 || event.ctrlKey || carry.current) return;
      if (!canMove() && !canCopy()) return;
      const target = event.target as Element;
      // A page's own buttons are clicked, not dragged.
      if (target.closest('button')) return;
      const page = target.closest<HTMLElement>('[data-page]');
      const key = page?.dataset.page;
      if (!key) return;
      press.current = {
        pointer: event.pointerId,
        key,
        from: { x: event.clientX, y: event.clientY },
      };
    },
    onPointerMove: (event) => {
      const now = carry.current;
      if (now) {
        if (event.pointerId !== now.pointer) return;
        // No button held: it was let go where the Board wasn't told, as
        // outside the window, so nothing is dropped.
        if (event.buttons === 0) {
          cancel();
          return;
        }
        now.at = { x: event.clientX, y: event.clientY };
        setCopy(event.altKey);
        follow(now);
        return;
      }
      const from = press.current;
      if (!from || event.pointerId !== from.pointer) return;
      if (event.buttons === 0) {
        press.current = null;
        return;
      }
      if (!dragBegins(from.from, { x: event.clientX, y: event.clientY }))
        return;
      press.current = null;
      begin(event, from);
      if (carry.current) follow(carry.current);
    },
    onPointerUp: (event) => {
      const now = carry.current;
      if (!now || event.pointerId !== now.pointer) {
        press.current = null;
        return;
      }
      const element = scroller.current;
      const edge = element?.getBoundingClientRect();
      const inside =
        edge !== undefined &&
        event.clientX >= edge.left &&
        event.clientX < edge.right &&
        event.clientY >= edge.top &&
        event.clientY < edge.bottom;
      const at = gapFor(event.clientX, event.clientY);
      const copy = event.altKey && canCopy();
      stop();
      // Let go outside the Board, or on a Board that changed, puts them back.
      if (!inside || !at || latest.current.board.pages !== now.pages) {
        latest.current.say('Put back.');
        return;
      }
      if (!copy && !canMove()) return;
      const command = dropCommand(
        latest.current.board,
        now.keys,
        at.before,
        copy,
      );
      if (command) latest.current.onDrop(command);
    },
    onPointerCancel: () => void cancel(),
    onLostPointerCapture: () => {
      // Capture is released by `stop` too, which has already cleared it.
      if (carry.current) cancel();
    },
    onDragOver: (event) => {
      if (!takesFiles(event)) return;
      // Taken here, so the page around doesn't also take them, or refuse
      // them as it does while a list is over it.
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'copy';
      showGap(gapFor(event.clientX, event.clientY));
      // A drag from the Finder scrolls the Board near its edges too, a
      // step each time it is told where the pointer is.
      const element = scroller.current;
      if (element) {
        const edge = element.getBoundingClientRect();
        element.scrollTop += edgeSpeed(event.clientY, edge.top, edge.bottom);
      }
    },
    onDragLeave: (event) => {
      if (!takesFiles(event)) return;
      const to = event.relatedTarget as Node | null;
      if (to && event.currentTarget.contains(to)) return;
      showGap(null);
    },
    onDrop: (event) => {
      if (!takesFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      // Read now: a drop's items are gone once it has been handled.
      const files = filesOf(event.dataTransfer);
      const at = gapFor(event.clientX, event.clientY);
      showGap(null);
      if (files.length > 0) latest.current.onFiles?.(files, at?.before ?? null);
    },
  };

  return { carrying, gap, stack, handlers, cancel };
}

/**
 * The pages being carried, as a small stack just below and right of the
 * pointer, so the line where they would land stays in sight: the page picked
 * up on top, up to two cards behind it for more, and how many there are.
 * With ⌥ held, a + says letting go copies them.
 */
export function CarriedStack({
  carrying,
  board,
  docs,
  stack,
  faces,
}: {
  carrying: Carrying;
  board: Board;
  docs: ReadonlyMap<PdfId, PdfInfo>;
  stack: RefObject<HTMLDivElement | null>;
  /** Pictures the tool draws of pages itself, by key. */
  faces?: ReadonlyMap<string, string>;
}) {
  const page = board.pages.find(({ key }) => key === carrying.top);
  const info = page?.doc ? docs.get(page.doc) : undefined;
  const behind = Math.min(2, carrying.count - 1);
  return (
    <div
      ref={stack}
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 z-40"
    >
      <div className="relative translate-x-3 translate-y-3 -rotate-2 opacity-95">
        {behind >= 2 && (
          <div className="absolute inset-1.5 translate-x-2 translate-y-2 rotate-6 rounded-[3px] bg-white shadow-float" />
        )}
        {behind >= 1 && (
          <div className="absolute inset-1.5 translate-x-1 translate-y-1 rotate-3 rounded-[3px] bg-white shadow-float" />
        )}
        {page && (
          <div className="relative drop-shadow-card-hover">
            <PageThumb
              doc={page.doc}
              page={page.page}
              version={info?.version ?? 0}
              size={page.size}
              turn={page.turn}
              height={96}
              label=""
              face={faces?.get(page.key)}
            />
          </div>
        )}
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center gap-px rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white tabular-nums shadow-float">
          {carrying.copy && <Plus size={10} strokeWidth={3} />}
          {carrying.count}
        </span>
      </div>
    </div>
  );
}
