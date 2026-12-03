// Looking closely: one page of the Board drawn big, over the work, without
// leaving the Board. ↵ or a double click on a page opens it; ← and → go
// through the pages; the page can be turned, selected and removed from
// here as on the Board; Esc goes back, with the Board's focus on the page
// that was being looked at. This is how tiny thumbnails stop mattering.
//
// It is a dialog over the work area alone, so the bar and the panel stay
// where they are; the keys stay inside it until it closes. The pages either
// side have their pictures fetched ahead of the rest, so going through them
// shows each at once.
//
// The tool draws it beside its Board, in a box that is `relative`, and
// holds which page is looked at: `look`, changed through `onLook`, with
// null to close.

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  RotateCcw,
  RotateCw,
  Trash,
} from '../../components/icons';
import {
  type Board,
  type BoardCommand,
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
import {
  type CloseLayout,
  type CloseZoom,
  type CloserAction,
  closeLayout,
  closeZooms,
  closerKey,
  closerTitle,
  keepMiddle,
  lookingAt,
  neighbours,
  zoomWords,
} from '../../../shared/pdf/closer';
import { numberUnder } from '../../../shared/pdf/grid';
import { widthFor } from 'offlane-core/shared/pdf/pageUrl';
import { toggle } from '../../../shared/pdf/select';
import type { Size } from '../../../shared/pdf/thumb';
import type { PdfId, PdfInfo, Turn } from 'offlane-core/shared/pdf/types';
import type { PageMark } from '../PageThumb';
import { stopLoading, usePagePicture } from '../usePagePicture';
import { smallButton } from '../../toolkit/styles';

export interface CloserProps {
  board: Board;
  /** The open PDFs the pages come from, by id. */
  docs: ReadonlyMap<PdfId, PdfInfo>;
  /** The key of the page looked at. */
  look: string;
  /** Another page to look at, or null to go back to the Board. */
  onLook: (key: string | null) => void;
  /** A change of what is chosen or focused only. */
  onBoard: (board: Board) => void;
  /** A change to the pages, to be run as a step that can be undone. */
  onCommand: (command: BoardCommand) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  /** What the tool lets the Board change, as the Board is given it. */
  edits?: ReadonlySet<BoardEdit>;
  /** Marks the tool puts on pages, by key, as the Board is given them. */
  marks?: ReadonlyMap<string, PageMark>;
}

/** How long after a change a screen reader is told of it, as on the
 *  Board, so it isn't cut off by what the change itself makes it say. */
const HEARD_AFTER = 100;

/** What can take the focus inside the dialog, in order. */
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Classes that turn a picture by a quarter turn clockwise. */
const turned: Record<Turn, string> = {
  0: '',
  90: 'rotate-90',
  180: 'rotate-180',
  270: '-rotate-90',
};

export function Closer({
  board,
  docs,
  look,
  onLook,
  onBoard,
  onCommand,
  onUndo,
  onRedo,
  edits = PAGE_EDITS,
  marks,
}: CloserProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<CloseZoom>('fit');
  const [area, setArea] = useState<Size | null>(null);
  const [heard, setHeard] = useState('');

  // The page looked at: the one asked for while it is on the Board, else
  // the one that took its place there, so removing it never leaves an
  // empty dialog. The one asked for is kept, so undoing its removal shows
  // it again. With no pages left, it is back to the Board.
  const places = placesOf(board.pages);
  const lookAt = places.get(look);
  const lastPlace = useRef(lookAt ?? 0);
  useLayoutEffect(() => {
    if (lookAt !== undefined) lastPlace.current = lookAt;
  });
  const key = lookingAt(board, look, lookAt ?? lastPlace.current);
  const place = key === null ? -1 : (places.get(key) ?? -1);
  useEffect(() => {
    if (key === null) onLook(null);
  }, [key, onLook]);

  // What the handlers act on: always the latest, so a key pressed before
  // the next draw never acts on an old Board.
  const latest = useRef({ board, docs, key, zoom, edits, onBoard, onCommand });
  useLayoutEffect(() => {
    latest.current = { board, docs, key, zoom, edits, onBoard, onCommand };
  });

  // Told a moment after a change; a newer change replaces what is waiting.
  // What a change to the pages makes said is kept until it is, so moving
  // to another page because of it says both.
  const hearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const told = useRef('');
  useEffect(() => () => clearTimeout(hearTimer.current), []);
  const say = (words: string) => {
    clearTimeout(hearTimer.current);
    if (!words) return;
    hearTimer.current = setTimeout(() => {
      told.current = '';
      setHeard(words);
    }, HEARD_AFTER);
  };

  // Opening takes the focus from the Board, and closing gives it back,
  // onto the page last looked at, scrolled into view. The Board draws its
  // focused page wherever it is, so the page is there to scroll to. If
  // what had the focus has gone, the Board beside this takes it.
  const lastKey = useRef(key);
  lastKey.current = key ?? lastKey.current;
  useEffect(() => {
    const had = document.activeElement as HTMLElement | null;
    const around = dialog.current?.parentElement ?? null;
    // The page's own scrolling area takes the keys first, so ↑, ↓ and
    // Page Down scroll a page larger than the view.
    scroller.current?.focus({ preventScroll: true });
    return () => {
      const back =
        had?.isConnected && had !== document.body
          ? had
          : around?.querySelector<HTMLElement>('[role=listbox]');
      if (!back) return;
      back.focus({ preventScroll: true });
      const shown = lastKey.current;
      if (shown === null) return;
      back
        .querySelector(`[data-page="${CSS.escape(shown)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    };
  }, []);

  // The space the page is fitted to, followed as the window is resized.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () =>
      setArea((now) =>
        now?.width === element.clientWidth &&
        now.height === element.clientHeight
          ? now
          : { width: element.clientWidth, height: element.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A new page is seen from its top; a new size keeps the middle of the
  // view where it was on the page.
  const middle = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const kept = middle.current;
    middle.current = null;
    if (!kept) {
      element.scrollTo(0, 0);
      return;
    }
    element.scrollLeft = keepMiddle(
      kept.x,
      element.scrollWidth,
      element.clientWidth,
    );
    element.scrollTop = keepMiddle(
      kept.y,
      element.scrollHeight,
      element.clientHeight,
    );
  }, [key, zoom]);

  const zoomTo = (next: CloseZoom) => {
    const element = scroller.current;
    if (next === latest.current.zoom) return;
    if (element)
      middle.current = {
        x: (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth,
        y:
          (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
      };
    setZoom(next);
  };

  const close = () => {
    const now = latest.current;
    if (now.key !== null && now.board.focus !== now.key)
      now.onBoard({ ...now.board, focus: now.key });
    onLook(null);
  };

  /** Does what a key or a button asks, if the tool allows it. True when
   *  it was the dialog's to do. */
  const act = (action: CloserAction): boolean => {
    const now = latest.current;
    switch (action.do) {
      case 'close':
        close();
        return true;
      case 'go':
        onLook(action.key);
        return true;
      case 'zoom':
        zoomTo(action.zoom);
        return true;
      case 'board':
        // Selecting is said with the page, as the Board says it.
        if (now.key !== null)
          say(pageNumbered(action.board, now.docs, now.key));
        now.onBoard(action.board);
        return true;
      case 'undo':
        if (!onUndo) return false;
        onUndo();
        return true;
      case 'redo':
        if (!onRedo) return false;
        onRedo();
        return true;
      case 'command': {
        if (!allowed(action, now.board, now.edits)) return false;
        const after = apply(now.board, action.command);
        if (after === now.board) return true;
        const words = commandHeard(action.command, now.board, after);
        told.current = words;
        say(words);
        now.onCommand(action.command);
        return true;
      }
    }
  };

  // Going through the pages is said, after the dialog's own name, which
  // is said once as it opens.
  const opened = useRef(key);
  const keyHeard = key === null ? '' : pageNumbered(board, docs, key);
  useEffect(() => {
    if (key === null || key === opened.current) return;
    opened.current = null;
    say([told.current, keyHeard].filter(Boolean).join(' '));
    // Only a new page is said here; a change to its selection is said
    // where it is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (key === null) return null;
  const page = board.pages[place];
  const info = page.doc === null ? undefined : docs.get(page.doc);
  const number = numberUnder(info?.pages[page.page]?.label, page.page, place);
  const title = closerTitle(number, place, board.pages.length);
  const selected = board.selected.includes(key);
  const mark = marks?.get(key) ?? null;
  const canTurn = edits.has('turn');
  const removing: CloserAction = {
    do: 'command',
    command: { do: 'remove', keys: [key] },
  };
  const canRemove = allowed(removing, board, edits);
  const pixelRatio = window.devicePixelRatio;

  // Tab goes round the dialog's own buttons and never leaves it.
  const trap = (event: React.KeyboardEvent) => {
    const inside = [
      ...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
    ];
    if (inside.length === 0) {
      event.preventDefault();
      return;
    }
    const first = inside[0];
    const last = inside[inside.length - 1];
    const at = document.activeElement;
    if (
      event.shiftKey &&
      (at === first || at === dialog.current || at === scroller.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && at === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    // A button that has the focus answers Space and ↵ itself.
    if (
      target.matches('button') &&
      (event.key === ' ' || event.key === 'Enter')
    )
      return;
    if (event.key === 'Tab') {
      trap(event);
      return;
    }
    const now = latest.current;
    if (now.key === null) return;
    const action = closerKey(event, {
      board: now.board,
      key: now.key,
      zoom: now.zoom,
    });
    if (action && act(action)) {
      event.preventDefault();
      // Esc closes this, and nothing round it.
      event.stopPropagation();
    }
  };

  const layout = area && closeLayout(page.size, page.turn, zoom, area);
  const before = board.pages[place - 1];
  const after = board.pages[place + 1];

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="absolute inset-0 z-10 flex flex-col bg-group outline-none motion-safe:animate-fade-in"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-canvas px-2">
        <button
          type="button"
          onClick={close}
          title="Back to Pages (Esc)"
          className={smallButton}
        >
          <ChevronLeft size={14} />
          Pages
        </button>
        <span className="min-w-2 flex-1" />
        <button
          type="button"
          title="Previous Page (←)"
          aria-label="Previous Page"
          disabled={!before}
          onClick={() => before && onLook(before.key)}
          className={barButton}
        >
          <ChevronLeft size={15} />
        </button>
        <h2
          id={titleId}
          className="min-w-0 truncate px-1 text-[13px] font-semibold tabular-nums"
        >
          <bdi>{title}</bdi>
        </h2>
        <button
          type="button"
          title="Next Page (→)"
          aria-label="Next Page"
          disabled={!after}
          onClick={() => after && onLook(after.key)}
          className={barButton}
        >
          <ChevronRight size={15} />
        </button>
        <span className="min-w-2 flex-1" />
        <div
          role="group"
          aria-label="Page Size"
          className="flex shrink-0 items-center rounded-md bg-ink/5 p-0.5"
        >
          {closeZooms.map((each) => (
            <button
              key={each}
              type="button"
              aria-pressed={zoom === each}
              title={
                each === 'fit' ? 'Fit the Page' : `${zoomWords[each]} Size`
              }
              onClick={() => zoomTo(each)}
              className={`h-6 cursor-pointer rounded-[5px] px-2 text-[12px] font-medium tabular-nums ${
                zoom === each
                  ? 'bg-canvas text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)]'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {zoomWords[each]}
            </button>
          ))}
        </div>
        <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
        {canTurn && (
          <>
            <button
              type="button"
              title="Turn Left (⇧R)"
              aria-label="Turn Left"
              onClick={() =>
                act({
                  do: 'command',
                  command: { do: 'turn', keys: [key], by: -90 },
                })
              }
              className={barButton}
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              title="Turn Right (R)"
              aria-label="Turn Right"
              onClick={() =>
                act({
                  do: 'command',
                  command: { do: 'turn', keys: [key], by: 90 },
                })
              }
              className={barButton}
            >
              <RotateCw size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          aria-pressed={selected}
          title={selected ? 'Deselect (Space)' : 'Select (Space)'}
          onClick={() => act({ do: 'board', board: toggle(board, key) })}
          className={`inline-flex h-6.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] font-medium ${
            selected
              ? 'bg-brand-soft text-ink'
              : 'text-ink-soft hover:bg-ink/5 hover:text-ink'
          }`}
        >
          <span
            aria-hidden
            className={`grid size-3.5 place-items-center rounded-full ${
              selected
                ? 'bg-brand text-white'
                : 'ring-[1.5px] ring-ink-faint ring-inset'
            }`}
          >
            {selected && <Check size={9} strokeWidth={3.5} />}
          </span>
          {selected ? 'Selected' : 'Select'}
        </button>
        {edits.has('remove') && (
          <button
            type="button"
            title={
              canRemove ? 'Remove Page (⌫)' : 'The last page can’t be removed'
            }
            aria-label="Remove Page"
            disabled={!canRemove}
            onClick={() => act(removing)}
            className={barButton}
          >
            <Trash size={15} />
          </button>
        )}
      </div>
      <div
        ref={scroller}
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-auto outline-none"
      >
        <div className="flex min-h-full w-max min-w-full items-center justify-center p-6">
          {layout && (
            <PageView
              key={key}
              doc={page.doc}
              page={page.page}
              version={info?.version ?? 0}
              layout={layout}
              pixelRatio={pixelRatio}
              selected={selected}
              mark={mark}
              heard={pageHeard(board, key, number)}
              onBack={close}
            />
          )}
        </div>
      </div>
      {area &&
        neighbours(board, key).map((beside) => {
          const other = board.pages[places.get(beside) ?? -1];
          if (!other || other.doc === null) return null;
          const layout = closeLayout(other.size, other.turn, zoom, area);
          return (
            <Fetch
              key={beside}
              doc={other.doc}
              page={other.page}
              version={docs.get(other.doc)?.version ?? 0}
              width={widthFor(layout.picture.width, pixelRatio)}
            />
          );
        })}
      <div role="status" aria-live="polite" className="sr-only">
        {heard}
      </div>
    </div>
  );
}

/** "Page 3 of 12, portrait, selected", with the PDF's own number. */
function pageNumbered(
  board: Board,
  docs: ReadonlyMap<PdfId, PdfInfo>,
  key: string,
): string {
  const place = board.pages.findIndex((each) => each.key === key);
  const page = board.pages[place];
  if (!page) return '';
  const info = page.doc === null ? undefined : docs.get(page.doc);
  return pageHeard(
    board,
    key,
    numberUnder(info?.pages[page.page]?.label, page.page, place),
  );
}

const barButton =
  'grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:text-ink-faint/60 disabled:hover:bg-transparent';

/** The page, big: its smaller picture scaled up until the sharp one
 *  comes, turned as the Board has turned it. */
function PageView({
  doc,
  page,
  version,
  layout,
  pixelRatio,
  selected,
  mark,
  heard,
  onBack,
}: {
  doc: PdfId | null;
  page: number;
  version: number;
  layout: CloseLayout;
  pixelRatio: number;
  selected: boolean;
  mark: PageMark;
  heard: string;
  onBack: () => void;
}) {
  const picture = usePagePicture({
    doc,
    page,
    version,
    width: widthFor(layout.picture.width, pixelRatio),
    priority: 'visible',
  });
  const { box } = layout;
  const goes = mark === 'goes';
  const kept = typeof mark === 'number';
  const showing = picture.state === 'ready' || picture.state === 'blank';

  return (
    <div
      role="img"
      aria-label={heard}
      // A double click goes back, as one on the Board came here.
      onDoubleClick={onBack}
      className={`relative shrink-0 overflow-hidden rounded-[3px] shadow-float ${
        showing ? 'bg-white' : 'bg-field'
      } ${
        goes
          ? 'ring-2 ring-red-600'
          : selected || kept
            ? 'ring-2 ring-brand'
            : ''
      }`}
      style={{ width: box.width, height: box.height }}
    >
      <div className={`absolute inset-0 ${goes ? 'opacity-50' : ''}`}>
        {picture.standIn && (
          <Picture key="stand-in" layout={layout} url={picture.standIn} />
        )}
        {picture.url && picture.state !== 'failed' && (
          <Picture
            key={picture.attempt}
            layout={layout}
            url={picture.url}
            hidden={picture.state !== 'ready'}
            onLoad={picture.onLoad}
            onError={picture.onError}
          />
        )}
      </div>
      {picture.state === 'failed' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
          <CircleAlert size={18} className="text-ink-faint" />
          <span className="text-[12px] text-ink-soft">
            Page couldn’t be drawn
          </span>
          <button type="button" onClick={picture.retry} className={smallButton}>
            Try Again
          </button>
        </div>
      )}
      {/* A light edge inside, so a dark page's edge still shows. */}
      <div className="pointer-events-none absolute inset-0 rounded-[3px] ring-1 ring-white/25 ring-inset" />
      {goes && (
        <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-red-600 px-2 text-[11px] leading-5 font-semibold text-white">
          Goes
        </span>
      )}
      {kept && (
        <span className="absolute top-2 left-2 grid h-6 min-w-6 place-items-center rounded-full bg-brand px-1.5 text-[12px] font-semibold text-white tabular-nums">
          {mark}
        </span>
      )}
    </div>
  );
}

/** The page's picture, centred in its box and turned to fill it. */
function Picture({
  layout,
  url,
  hidden = false,
  onLoad,
  onError,
}: {
  layout: CloseLayout;
  url: string;
  hidden?: boolean;
  onLoad?: () => void;
  onError?: () => void;
}) {
  return (
    <img
      ref={stopLoading}
      src={url}
      alt=""
      draggable={false}
      decoding="async"
      onLoad={onLoad}
      onError={onError}
      className={`absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 select-none ${
        turned[layout.turn]
      } ${hidden ? 'opacity-0' : ''}`}
      style={{ width: layout.picture.width, height: layout.picture.height }}
    />
  );
}

/** Fetches a page's picture at the size it would be looked at, before it
 *  is: once it has come, it is remembered, and that page shows at once. */
function Fetch({
  doc,
  page,
  version,
  width,
}: {
  doc: PdfId;
  page: number;
  version: number;
  width: ReturnType<typeof widthFor>;
}) {
  const picture = usePagePicture({
    doc,
    page,
    version,
    width,
    priority: 'near',
  });
  if (picture.state !== 'loading' || !picture.url) return null;
  return (
    <img
      ref={stopLoading}
      src={picture.url}
      alt=""
      hidden
      decoding="async"
      onLoad={picture.onLoad}
      onError={picture.onError}
    />
  );
}
