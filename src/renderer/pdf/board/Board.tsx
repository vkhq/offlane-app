// The Board: every page of the work as a thumbnail, in rows, in the order a
// save will make them. Only the rows near the view are drawn, so a PDF of
// thousands of pages scrolls as easily as one of three.
//
// Choosing pages works as in the Finder: click, ⌘-click, ⇧-click, a
// rectangle drawn on the background, ⌘A and Esc. The keys are those of a
// list people rearrange: arrows move the focus, ⇧ extends, Space chooses.
// To a screen reader the Board is one list that takes several choices; the
// list keeps the focus, and says which page has it, so the focus survives
// pages scrolling away or being removed.
//
// Pages are moved by dragging them, by ⌥ and the arrows, or by Move To…;
// the spaces between pages take a click to insert pages there, or to cut
// where the tool splits, and files from the Finder land where they are let
// go. Pages carried out of the window, or copied with ⌘C, become a PDF of
// their own for the Finder, Mail or another tab.
//
// The Board holds no history of its own. It tells its tool what the person
// did: `onBoard` for a change of choice or focus, which is not a step, and
// `onCommand` for a change to the pages, which can be undone.

import {
  type CSSProperties,
  type ReactNode,
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Check,
  Minus,
  Plus,
  RotateCw,
  Scissors,
  Trash,
} from '../../components/icons';
import {
  type Board as BoardState,
  type BoardCommand,
  type BoardPage,
  apply,
  commandHeard,
  pageHeard,
  placesOf,
} from 'offlane-core/shared/pdf/board';
import {
  type BoardEdit,
  PAGE_EDITS,
  allowed,
} from '../../../shared/pdf/boardMenu';
import { type BoardKeyAction, boardKey } from '../../../shared/pdf/boardKeys';
import {
  type Grid,
  cellAt,
  heightFrom,
  numberUnder,
  stepHeight,
  wheelStep,
} from '../../../shared/pdf/grid';
import type { PagePriority } from 'offlane-core/shared/pdf/pageUrl';
import { click, targetsOf, toggle } from '../../../shared/pdf/select';
import { gapTargets, partOf } from '../../../shared/pdf/drag';
import { type ThumbHeight, thumbHeights } from '../../../shared/pdf/thumb';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';
import { type PageMark, PageThumb } from '../PageThumb';
import { type GapMode, Gaps, InsertLine } from './Gap';
import { MoveTo } from './MoveTo';
import { usePageMenu } from './PageMenu';
import { CarriedStack, PagesOutLine, useDrag, usePagesOut } from './useDrag';
import { useMarquee } from './useMarquee';
import { useRows } from './useRows';

export interface BoardProps {
  board: BoardState;
  /** The open PDFs the pages come from, by id: their versions and the
   *  numbers they give their pages. */
  docs: ReadonlyMap<PdfId, PdfInfo>;
  /** How tall pages are drawn; see `useThumbHeight`. */
  height: ThumbHeight;
  onHeight: (height: ThumbHeight) => void;
  /** A change of what is chosen or focused only. */
  onBoard: (board: BoardState) => void;
  /** A change to the pages, to be run as a step that can be undone. */
  onCommand: (command: BoardCommand) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  /** ↵ or a double click: look at a page closely. */
  onLook?: (key: string) => void;
  /** What the tool lets the Board change; the rest is neither offered nor
   *  done by its keys. */
  edits?: ReadonlySet<BoardEdit>;
  /** Marks a tool puts on pages, by key. */
  marks?: ReadonlyMap<string, PageMark>;
  /** What a screen reader calls the list: "Pages of Lease.pdf". */
  label: string;
  /** Files dropped from the Finder, or chosen with Insert From File…, to
   *  go before `before` (null: at the end). Without it, files dropped are
   *  left to the page around the Board. */
  onFiles?: (files: File[], before: string | null) => void;
  /** When pages come from several files: each file's tint, by its place in
   *  BOARD_TINTS. A page from a file not here has none. */
  tints?: ReadonlyMap<PdfId, number>;
  /** Pictures the tool draws of pages itself, by key, shown in place of
   *  the PDF's own (see PageThumb's `face`): a picture's sheet. */
  faces?: ReadonlyMap<string, string>;
  /** Choosing is marking, as pages to delete are: a click marks or unmarks
   *  a page as ⌘-click does, and a rectangle drawn adds to the marks, so a
   *  stray click never loses the marks made before it. */
  marking?: boolean;
  /** Drawn over the pages, where they are: the frames Split draws round
   *  its parts. Given where every page is and which are drawn. */
  overlay?: (view: BoardView) => ReactNode;
}

/** Where the Board's pages are, and which of them are drawn now (`first`
 *  to `last`, not included), for what a tool draws over them. */
export interface BoardView {
  grid: Grid;
  first: number;
  last: number;
}

/** The tints that tell files apart, as a bar under each page: none is red,
 *  which marks pages that go, or the brand's colour, which marks choice. A
 *  screen reader hears the file's name instead. */
export const BOARD_TINTS = [
  'bg-sky-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-violet-500',
  'bg-pink-400',
  'bg-teal-600',
] as const;

/** How long after a change a screen reader is told of it, so it isn't
 *  cut off by what the change makes it say about the focused page. */
const HEARD_AFTER = 100;

/** The narrowest page that has room for its turn and remove buttons beside
 *  its checkbox; a narrower one keeps only the checkbox. */
const BUTTONS_FIT = 64;

export function Board({
  board,
  docs,
  height,
  onHeight,
  onBoard,
  onCommand,
  onUndo,
  onRedo,
  onLook,
  edits = PAGE_EDITS,
  marks,
  label,
  onFiles,
  tints,
  faces,
  marking = false,
  overlay,
}: BoardProps) {
  const id = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const { grid, drawn, reveal } = useRows(scroller, board.pages, height);
  const places = useMemo(() => placesOf(board.pages), [board.pages]);
  const chosen = useMemo(() => new Set(board.selected), [board.selected]);
  const [hasFocus, setHasFocus] = useState(false);
  const [heard, setHeard] = useState('');

  // What the handlers below act on: always the latest, so a menu answered
  // or a key pressed before the next draw never acts on an old Board.
  const latest = useRef({
    board,
    grid,
    height,
    edits,
    onBoard,
    onCommand,
    onUndo,
    onRedo,
    onLook,
    onHeight,
    onFiles,
    marking,
  });
  useLayoutEffect(() => {
    latest.current = {
      board,
      grid,
      height,
      edits,
      onBoard,
      onCommand,
      onUndo,
      onRedo,
      onLook,
      onHeight,
      onFiles,
      marking,
    };
  });
  const boardRef = useRef(board);
  useLayoutEffect(() => {
    boardRef.current = board;
  });

  // Told a moment after a change; a newer change replaces what is waiting.
  const hearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hearTimer.current), []);
  const say = (words: string) => {
    clearTimeout(hearTimer.current);
    if (!words) return;
    hearTimer.current = setTimeout(() => setHeard(words), HEARD_AFTER);
  };

  // After a key, the page with the focus is scrolled into view once the
  // Board has been drawn with it.
  const revealNext = useRef(false);
  const focusAt = board.focus === null ? undefined : places.get(board.focus);
  useLayoutEffect(() => {
    if (!revealNext.current) return;
    revealNext.current = false;
    if (focusAt !== undefined) reveal(focusAt);
  });

  /** Does what a key, a button or the menu asks, if the tool allows it.
   *  True when it was the Board's to do. */
  const act = (action: BoardKeyAction, show = false): boolean => {
    const now = latest.current;
    if (!allowed(action, now.board, now.edits)) return false;
    switch (action.do) {
      case 'command': {
        const after = apply(now.board, action.command);
        if (after === now.board) return true;
        say(commandHeard(action.command, now.board, after));
        now.onCommand(action.command);
        break;
      }
      case 'board':
        now.onBoard(action.board);
        break;
      case 'undo':
        if (!now.onUndo) return false;
        now.onUndo();
        break;
      case 'redo':
        if (!now.onRedo) return false;
        now.onRedo();
        break;
      case 'look':
        if (!now.onLook) return false;
        now.onLook(action.key);
        break;
    }
    if (show) revealNext.current = true;
    return true;
  };

  const marquee = useMarquee({
    scroller,
    board,
    boxes: grid.boxes,
    onBoard,
    adds: marking,
  });

  // Pages a tool draws itself (a picture's sheet) aren't a PDF's, so they
  // can't be taken out as one.
  const canOut = faces === undefined;
  const out = usePagesOut(board);
  const drag = useDrag({
    scroller,
    board,
    grid,
    edits,
    onBoard,
    onDrop: (command) => void act({ do: 'command', command }, true),
    onFiles,
    onOut: canOut ? (keys) => out.take('drag', keys) : undefined,
    say,
  });

  // Move To…, for the pages it was asked for.
  const [moving, setMoving] = useState<string[] | null>(null);

  const showMenu = usePageMenu({
    board: boardRef,
    edits,
    canLook: onLook !== undefined,
    onBoard,
    onAction: (action) => void act(action),
    onMoveTo: setMoving,
  });

  // A click on a gap: a menu of what can be put there. Insert From File…
  // asks for files with the window's own picker, and they go to the gap
  // that was clicked.
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef<string | null>(null);
  const onInsert = (before: string | null) => {
    const lines = [];
    if (latest.current.edits.has('blank'))
      lines.push({ id: 'blank', label: 'Insert Blank Page' });
    if (latest.current.onFiles)
      lines.push({ id: 'file', label: 'Insert From File…' });
    if (lines.length === 0) return;
    // Only the app has native menus; the bench and a plain browser have no
    // bridge, and show none.
    window.app
      ?.contextMenu(lines)
      .then((choice) => {
        if (choice === 'blank')
          void act({ do: 'command', command: { do: 'blank', before } }, true);
        else if (choice === 'file') {
          pickFor.current = before;
          picker.current?.click();
        }
      })
      .catch((error: unknown) =>
        console.warn('The gap’s menu could not be shown:', error),
      );
  };
  const onCut = (before: string, on: boolean) =>
    void act({
      do: 'command',
      command: on ? { do: 'cut', before } : { do: 'uncut', before },
    });

  // ⌥ and the wheel or a trackpad change the pages' size. A wheel listener
  // React adds can't stop the page scrolling, so this one is added here.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let gathered = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.altKey || event.ctrlKey) return;
      event.preventDefault();
      const step = wheelStep(gathered, event.deltaY);
      gathered = step.gathered;
      if (step.by === 0) return;
      const now = latest.current;
      const next = stepHeight(now.height, step.by);
      if (next !== now.height) now.onHeight(next);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  // The handlers each page is given: the same functions on every draw, so
  // a page is drawn again only when something about it changes.
  const pageHandlers = useMemo<PageHandlers>(
    () => ({
      onClick: (key, event) => {
        // ⌃-click is a right-click on a Mac, and opens the menu instead.
        if (event.ctrlKey) return;
        const now = latest.current.board;
        const next = click(now, key, {
          meta: event.metaKey || latest.current.marking,
          shift: event.shiftKey,
        });
        if (next !== now) latest.current.onBoard(next);
      },
      onToggle: (key) => {
        const now = latest.current.board;
        latest.current.onBoard(toggle(now, key));
      },
      onLook: (key) => void act({ do: 'look', key }),
      onMenu: (key) => showMenu(key),
      onTurn: (key) =>
        void act({
          do: 'command',
          command: { do: 'turn', keys: [key], by: 90 },
        }),
      onRemove: (key) =>
        void act({ do: 'command', command: { do: 'remove', keys: [key] } }),
      onCut: (key) => {
        const on = !latest.current.board.cuts.includes(key);
        void act({
          do: 'command',
          command: on
            ? { do: 'cut', before: key }
            : { do: 'uncut', before: key },
        });
      },
    }),
    // `act` and `showMenu` read everything they need from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && (drag.cancel() || marquee.cancel())) {
      event.preventDefault();
      return;
    }
    // ⌘C copies the chosen pages, or the focused one, as a PDF.
    if (
      canOut &&
      event.metaKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      event.key.toLowerCase() === 'c'
    ) {
      const keys = targetsOf(board);
      if (keys.length === 0) return;
      event.preventDefault();
      if (!event.repeat) out.take('copy', keys);
      return;
    }
    const action = boardKey(event, { board, boxes: grid.boxes });
    if (action && act(action, true)) event.preventDefault();
  };

  // Coming to the Board by keyboard gives a page the focus at once, so a
  // screen reader says where it is: the first chosen, or the first page.
  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    setHasFocus(true);
    if (event.target !== event.currentTarget) return;
    if (board.focus !== null && places.has(board.focus)) return;
    if (board.pages.length === 0) return;
    if (!event.currentTarget.matches(':focus-visible')) return;
    const key = targetsOf(board)[0] ?? board.pages[0].key;
    onBoard({ ...board, focus: key });
    revealNext.current = true;
  };

  // The pages drawn: those near the view, and the focused page wherever it
  // is, so the list always has the page it says has the focus.
  const shown: number[] = [];
  for (let i = drawn.first; i < drawn.last; i++) shown.push(i);
  if (focusAt !== undefined && (focusAt < drawn.first || focusAt >= drawn.last))
    shown.push(focusAt);

  const optionId = (place: number) => `${id}-page-${place}`;
  const canTurn = edits.has('turn');
  const canRemove = edits.has('remove') && board.pages.length > 1;
  const canCut = edits.has('cut');
  const { rect } = marquee;
  const { carrying, gap } = drag;
  const gapMode: GapMode | null = edits.has('cut')
    ? 'cut'
    : edits.has('blank') || onFiles
      ? 'insert'
      : null;
  const cuts = useMemo(() => new Set(board.cuts), [board.cuts]);

  // The Board's pointer handlers: a press on a page may become a drag, one
  // on the background a marquee; each leaves the other's alone.
  const pointer = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      drag.handlers.onPointerDown(event);
      marquee.handlers.onPointerDown(event);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      drag.handlers.onPointerMove(event);
      marquee.handlers.onPointerMove(event);
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      drag.handlers.onPointerUp(event);
      marquee.handlers.onPointerUp(event);
    },
    onPointerCancel: () => {
      drag.handlers.onPointerCancel();
      marquee.handlers.onPointerCancel();
    },
    onLostPointerCapture: () => {
      drag.handlers.onLostPointerCapture();
      marquee.handlers.onLostPointerCapture();
    },
    onDragOver: drag.handlers.onDragOver,
    onDragLeave: drag.handlers.onDragLeave,
    onDrop: drag.handlers.onDrop,
  };

  return (
    <div className="relative h-full min-h-0">
      <div
        ref={scroller}
        role="listbox"
        aria-multiselectable="true"
        aria-label={label}
        aria-activedescendant={
          focusAt === undefined ? undefined : optionId(focusAt)
        }
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={() => setHasFocus(false)}
        {...pointer}
        className={`h-full overflow-x-hidden overflow-y-auto bg-group outline-none select-none ${
          carrying ? 'cursor-grabbing' : ''
        }`}
      >
        <div className="relative" style={{ height: grid.height }}>
          {shown.map((place) => {
            const page = board.pages[place];
            const info = page.doc === null ? undefined : docs.get(page.doc);
            const number = numberUnder(
              info?.pages[page.page]?.label,
              page.page,
              place,
            );
            const tint = page.doc === null ? undefined : tints?.get(page.doc);
            const heard = pageHeard(board, page.key, number);
            return (
              <Page
                key={page.key}
                id={optionId(place)}
                page={page}
                place={place}
                count={board.pages.length}
                box={grid.boxes[place]}
                version={info?.version ?? 0}
                number={number}
                heard={
                  tint === undefined || !info
                    ? heard
                    : `${heard}, from ${info.name}`
                }
                tint={
                  tint === undefined
                    ? null
                    : BOARD_TINTS[tint % BOARD_TINTS.length]
                }
                from={tint === undefined ? '' : (info?.name ?? '')}
                height={height}
                selected={chosen.has(page.key)}
                focused={hasFocus && board.focus === page.key}
                mark={marks?.get(page.key) ?? null}
                priority={
                  place >= drawn.seenFirst && place < drawn.seenLast
                    ? 'visible'
                    : 'near'
                }
                carried={carrying?.keys.has(page.key) ?? false}
                part={partOf(place, gap, grid.rowOf)}
                canTurn={canTurn}
                canRemove={canRemove}
                cut={
                  canCut && place > 0
                    ? cuts.has(page.key)
                      ? 'on'
                      : 'off'
                    : null
                }
                handlers={pageHandlers}
                face={faces?.get(page.key)}
              />
            );
          })}
          {overlay?.({ grid, first: drawn.first, last: drawn.last })}
          {gapMode && !carrying && (
            <Gaps
              targets={gapTargets(
                grid,
                drawn.first,
                drawn.last,
                gapMode === 'cut',
              )}
              mode={gapMode}
              cuts={cuts}
              onInsert={onInsert}
              onCut={onCut}
            />
          )}
          {gap && <InsertLine gap={gap} />}
          {rect && rect.w + rect.h > 0 && (
            <div
              className="pointer-events-none absolute rounded-[2px] border border-accent/70 bg-accent/10"
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.w,
                height: rect.h,
              }}
            />
          )}
        </div>
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {heard}
      </div>
      <PagesOutLine note={out.note} onClear={out.clear} />
      {carrying && (
        <CarriedStack
          carrying={carrying}
          board={board}
          docs={docs}
          stack={drag.stack}
          faces={faces}
        />
      )}
      {moving && (
        <MoveTo
          board={board}
          keys={moving}
          onCommand={(command) => void act({ do: 'command', command }, true)}
          onClose={() => setMoving(null)}
        />
      )}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept="application/pdf,.pdf"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          // The page the gap was before may have gone while the picker was
          // open; the files then go at the end rather than nowhere.
          const before = pickFor.current;
          const there =
            before !== null &&
            latest.current.board.pages.some(({ key }) => key === before);
          if (files.length > 0)
            latest.current.onFiles?.(files, there ? before : null);
        }}
      />
    </div>
  );
}

interface PageHandlers {
  onClick: (key: string, event: React.MouseEvent) => void;
  onToggle: (key: string) => void;
  onLook: (key: string) => void;
  onMenu: (key: string) => void;
  onTurn: (key: string) => void;
  onRemove: (key: string) => void;
  onCut: (key: string) => void;
}

/** One page on the Board: its thumbnail, and its buttons on hover. */
const Page = memo(function Page({
  id,
  page,
  place,
  count,
  box,
  version,
  number,
  heard,
  tint,
  from,
  height,
  selected,
  focused,
  mark,
  priority,
  carried,
  part,
  canTurn,
  canRemove,
  cut,
  handlers,
  face,
}: {
  id: string;
  page: BoardPage;
  place: number;
  count: number;
  box: { x: number; y: number; w: number };
  version: number;
  number: string;
  heard: string;
  /** The class of its file's tint, when pages come from several files. */
  tint: string | null;
  /** Its file's name, shown over the tint. */
  from: string;
  height: ThumbHeight;
  selected: boolean;
  focused: boolean;
  mark: PageMark;
  priority: PagePriority;
  /** Picked up by a drag: faded where it was taken from. */
  carried: boolean;
  /** Which way it moves aside to open the place a drag would drop at. */
  part: -1 | 0 | 1;
  canTurn: boolean;
  canRemove: boolean;
  /** Where the tool splits: whether a part starts here; null where none
   *  can (the first page, or a tool that doesn't split). */
  cut: 'on' | 'off' | null;
  handlers: PageHandlers;
  face?: string;
}) {
  const { key } = page;
  const at = cellAt(box);
  const style: CSSProperties = { left: at.x, top: at.y };
  // Shown while the pointer is over the page or the keys are on it; the
  // checkbox stays while the page is chosen, so the choice reads without
  // its colour. Hidden ones aren't drawn at all: each blurs what is behind
  // it, and dozens of those, even unseen, slow every frame of a scroll.
  const onDemand = focused
    ? ''
    : 'invisible opacity-0 group-hover:visible group-hover:opacity-100';
  const roomy = box.w >= BUTTONS_FIT;
  const numbered = selected && typeof mark === 'number';

  // The buttons do what keys and the menu also do, so a screen reader
  // reaches all of it through the list; they are for the pointer only.
  const quiet = (run: () => void) => ({
    tabIndex: -1,
    // The keys stay with the list: a button that took the focus would also
    // answer Space and ↵ itself.
    onMouseDown: (event: React.MouseEvent) => {
      event.preventDefault();
      event.currentTarget
        .closest<HTMLElement>('[role=listbox]')
        ?.focus({ preventScroll: true });
    },
    onClick: (event: React.MouseEvent) => {
      event.stopPropagation();
      run();
    },
    onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
  });

  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      aria-label={heard}
      aria-posinset={place + 1}
      aria-setsize={count}
      data-page={key}
      className={`group absolute motion-safe:transition-transform motion-safe:duration-[120ms] ${
        PARTED[part]
      }`}
      style={style}
      onClick={(event) => handlers.onClick(key, event)}
      onDoubleClick={() => handlers.onLook(key)}
      onContextMenu={(event) => {
        event.preventDefault();
        handlers.onMenu(key);
      }}
    >
      <PageThumb
        doc={page.doc}
        page={page.page}
        version={version}
        size={page.size}
        turn={page.turn}
        height={height}
        label={number}
        priority={priority}
        selected={selected}
        focused={focused}
        mark={mark}
        carried={carried}
        face={face}
      />
      {tint && (
        <span
          aria-hidden
          title={from}
          className={`absolute inset-x-3 bottom-0.5 h-0.75 rounded-full ${tint} ${
            carried ? 'opacity-40' : ''
          }`}
        />
      )}
      <span
        aria-hidden
        className={`absolute top-2.5 left-2.5 ${selected ? '' : onDemand}`}
      >
        <button
          type="button"
          title={selected ? 'Deselect' : 'Select'}
          {...quiet(() => handlers.onToggle(key))}
          className={`grid cursor-pointer place-items-center rounded-full ${
            numbered
              ? 'h-5 min-w-5 bg-brand px-1 text-[11px] font-semibold text-white tabular-nums shadow-[0_1px_3px_rgb(0_0_0/0.3)]'
              : selected
                ? 'size-4.5 bg-brand text-white shadow-[0_1px_3px_rgb(0_0_0/0.3)]'
                : 'size-4.5 bg-black/30 ring-[1.5px] ring-white/90 ring-inset backdrop-blur-sm hover:bg-black/45'
          }`}
        >
          {/* A page marked with its place among those kept shows that
              place here, where the tick would hide it. */}
          {numbered ? mark : selected && <Check size={11} strokeWidth={3} />}
        </button>
      </span>
      {roomy && (canTurn || canRemove || cut) && (
        <span
          aria-hidden
          className={`absolute top-2.5 right-2.5 flex gap-0.5 ${onDemand}`}
        >
          {canTurn && (
            <button
              type="button"
              title="Turn Right"
              {...quiet(() => handlers.onTurn(key))}
              className={hoverButton}
            >
              <RotateCw size={11} strokeWidth={2.5} />
            </button>
          )}
          {canRemove && (
            <button
              type="button"
              title="Remove Page"
              {...quiet(() => handlers.onRemove(key))}
              className={hoverButton}
            >
              <Trash size={11} strokeWidth={2.5} />
            </button>
          )}
          {cut && (
            <button
              type="button"
              title={
                cut === 'on'
                  ? 'Remove Cut Before This Page (K)'
                  : 'Cut Before This Page (K)'
              }
              {...quiet(() => handlers.onCut(key))}
              className={cut === 'on' ? cutOnButton : hoverButton}
            >
              <Scissors size={11} strokeWidth={2.5} />
            </button>
          )}
        </span>
      )}
    </div>
  );
});

/** Pages beside the place a drag would drop at move this far apart. */
const PARTED: Record<-1 | 0 | 1, string> = {
  [-1]: '-translate-x-2',
  0: '',
  1: 'translate-x-2',
};

const hoverButton =
  'grid size-4.5 cursor-pointer place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/70';

/** The scissors on a page a part starts at. */
const cutOnButton =
  'grid size-4.5 cursor-pointer place-items-center rounded-full bg-brand text-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] hover:bg-brand/85';

/** Where the size pages are drawn at is kept on this Mac, for every PDF
 *  tool. */
const heightKey = 'pdf-board-height';

/** The size pages are drawn at, kept between tabs and runs of the app. */
export function useThumbHeight(): [ThumbHeight, (height: ThumbHeight) => void] {
  const [height, setHeight] = useState<ThumbHeight>(() => {
    try {
      return heightFrom(localStorage.getItem(heightKey));
    } catch {
      return heightFrom(null);
    }
  });
  const choose = (next: ThumbHeight) => {
    setHeight(next);
    try {
      localStorage.setItem(heightKey, String(next));
    } catch {
      // Storage is unavailable; the size still holds while the page is open.
    }
  };
  return [height, choose];
}

/** Smaller and Larger buttons with a slider between: how big pages are
 *  drawn. ⌥ and scrolling on the Board do the same. */
export function SizeSlider({
  height,
  onHeight,
}: {
  height: ThumbHeight;
  onHeight: (height: ThumbHeight) => void;
}) {
  const at = thumbHeights.indexOf(height);
  const button =
    'grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent';
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        title="Smaller Pages"
        aria-label="Smaller Pages"
        disabled={at <= 0}
        onClick={() => onHeight(stepHeight(height, -1))}
        className={button}
      >
        <Minus size={14} />
      </button>
      <input
        type="range"
        min={0}
        max={thumbHeights.length - 1}
        step={1}
        value={at}
        aria-label="Page Size"
        aria-valuetext={`${height} pixels tall`}
        onChange={(event) => {
          const next = thumbHeights[Number(event.target.value)];
          if (next !== undefined) onHeight(next);
        }}
        className="w-20 cursor-pointer accent-brand"
      />
      <button
        type="button"
        title="Larger Pages"
        aria-label="Larger Pages"
        disabled={at >= thumbHeights.length - 1}
        onClick={() => onHeight(stepHeight(height, 1))}
        className={button}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
