// Things put on a PDF's pages in the Viewer: signatures, text, ticks,
// crosses and boxes. A tool picks one up (`carry`), and it follows the
// pointer, half see-through, until a click places it; Esc puts it down, and
// ↵ places it in the middle of the page in view, for those without a
// pointer. Once placed, a thing can be moved by dragging (⌥ copies), resized
// by its grips, nudged and resized with the keys, duplicated, repeated on
// other pages, and removed; every change can be undone. Things snap to the
// page's edges and middles and to the targets the tool gives, and always
// stay on their page.
//
// The tool keeps the things with `usePlacing` and draws them by giving
// `<Things>` to the Viewer as its layer.

import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import type { Box } from 'offlane-core/shared/pdf/jobs';
import {
  type Carried,
  type Sizes,
  type Thing,
  type ThingCommand,
  type ThingsHistory,
  COPY_OFFSET,
  addedBy,
  carryKey,
  historyOf,
  inReadingOrder,
  keepsShape,
  middleOf,
  nameOf,
  placed,
  pointOn,
  pageUnder,
  readThings,
  redo as redoStep,
  run as runStep,
  thingHeard,
  thingKey,
  toPixels,
  undo as undoStep,
  undoTitle,
  redoTitle,
} from 'offlane-core/shared/pdf/place';
import { parseRanges } from 'offlane-core/shared/pdf/ranges';
import {
  type Guide,
  type SnapTarget,
  fitTo,
  snapMove,
  targetAt,
  usableTargets,
} from 'offlane-core/shared/pdf/snap';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';
import {
  type ViewBox,
  type ViewPage,
  shownSize,
} from 'offlane-core/shared/pdf/view';
import { smallButton } from '../../toolkit/styles';
import { Handles, snapNear, useDrag } from './Handles';
import { type Viewer, pageWords } from './usePages';

/** What was last done, for a screen reader: the step's words and the
 *  thing it was done to. */
interface Told {
  words: string;
  id: string | null;
}

export interface Placing {
  history: ThingsHistory;
  /** What is on the pages now. */
  things: Thing[];
  /** Each page's size as the Viewer shows it, in points. */
  sizes: Sizes;
  /** The chosen thing's id, or null. */
  selected: string | null;
  select: (id: string | null) => void;
  /** What is being carried to be placed, or null. */
  carrying: Carried | null;
  /** Picks a thing up to place it, or (null) puts it down. */
  carry: (carried: Carried | null) => void;
  /** Applies a change as a step that can be undone, and gives the things
   *  it added. */
  run: (command: ThingCommand, join?: boolean) => Thing[];
  undo: () => void;
  redo: () => void;
  /** "Undo Move Signature", and "Redo …". */
  undoTitle: string;
  redoTitle: string;
  /** Places what is carried in the middle of a page: how it is placed
   *  without a pointer. */
  placeOnPage: (page: number) => void;
  /** The thing that should take the focus as soon as it is drawn. */
  focusWanted: string | null;
  focusTaken: () => void;
  told: Told | null;
}

/**
 * The things on a Viewer's pages and the steps that made them. `pages` are
 * the Viewer's; `saved` is what `onChange` gave before, from the tab, read
 * once the pages have come, against them.
 */
export function usePlacing({
  pages,
  saved,
  onChange,
}: {
  pages: readonly ViewPage[];
  saved?: unknown;
  onChange?: (things: Thing[]) => void;
}): Placing {
  const sizes = useMemo(() => pages.map(shownSize), [pages]);
  const [history, setHistory] = useState<ThingsHistory>(() => historyOf());
  const [selected, setSelected] = useState<string | null>(null);
  const [carrying, setCarrying] = useState<Carried | null>(null);
  const [focusWanted, setFocusWanted] = useState<string | null>(null);
  const [told, setTold] = useState<Told | null>(null);

  // What the actions act on: always the latest, so two in one moment (a
  // key held down) each build on the one before.
  const latest = useRef({ history, sizes, carrying });
  useLayoutEffect(() => {
    latest.current = { ...latest.current, sizes, carrying };
  });
  const change = (next: ThingsHistory) => {
    latest.current.history = next;
    setHistory(next);
  };

  // Things kept with the tab are read once there are pages to put them on.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || sizes.length === 0) return;
    seeded.current = true;
    if (saved === undefined) return;
    const things = readThings(saved, sizes);
    if (things.length > 0) change(historyOf(things));
  }, [saved, sizes]);

  const tell = useRef(onChange);
  useLayoutEffect(() => {
    tell.current = onChange;
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    tell.current?.(history.now);
  }, [history.now]);

  const run = useCallback((command: ThingCommand, join = false) => {
    const before = latest.current.history;
    const after = runStep(before, command, latest.current.sizes, join);
    if (after === before) return [];
    change(after);
    const added = addedBy(before.now, after.now);
    const id =
      added[0]?.id ??
      ('id' in command ? command.id : 'ids' in command ? command.ids[0] : null);
    setTold({ words: after.words[after.past.length - 1], id });
    return added;
  }, []);

  const placeOnPage = useCallback(
    (page: number) => {
      const { carrying: carried, sizes: now } = latest.current;
      if (!carried || page < 0 || page >= now.length) return;
      const box = middleOf(carried, now[page]);
      const [thing] = run({ do: 'add', things: [placed(carried, page, box)] });
      setCarrying(null);
      if (thing) {
        setSelected(thing.id);
        setFocusWanted(thing.id);
      }
    },
    [run],
  );

  const things = history.now;
  // A thing undone or removed is no longer chosen.
  const chosen =
    selected !== null && things.some(({ id }) => id === selected)
      ? selected
      : null;

  return {
    history,
    things,
    sizes,
    selected: chosen,
    select: setSelected,
    carrying,
    carry: (carried) => {
      setCarrying(carried);
      if (carried) setSelected(null);
    },
    run,
    undo: () => {
      const before = latest.current.history;
      if (before.past.length === 0) return;
      change(undoStep(before));
      setTold({ words: undoTitle(before), id: null });
    },
    redo: () => {
      const before = latest.current.history;
      if (before.future.length === 0) return;
      change(redoStep(before));
      setTold({ words: redoTitle(before), id: null });
    },
    undoTitle: undoTitle(history),
    redoTitle: redoTitle(history),
    placeOnPage,
    focusWanted,
    focusTaken: () => setFocusWanted(null),
    told,
  };
}

export interface ThingsProps {
  viewer: Viewer;
  placing: Placing;
  /** The Viewer's pages and the PDFs they come from: how pages are
   *  called to a screen reader, and their own numbers. */
  pages: readonly BoardPage[];
  docs: ReadonlyMap<PdfId, PdfInfo>;
  /** What things snap to and fit into on a page, from 0. */
  targets?: (page: number) => readonly SnapTarget[];
  /** Pictures by the id a picture thing names, as URLs a page may show. */
  pictures?: ReadonlyMap<string, string>;
  /** Draws a thing in its own way; else (or when it gives undefined) as
   *  its kind is drawn. */
  face?: (thing: Thing, scale: number) => ReactNode;
  /** ↵ on a chosen thing: opens it, as a text to type in. */
  onOpen?: (thing: Thing) => void;
}

const none: readonly SnapTarget[] = [];

/** How soon after the last a nudge must come to be part of its step. */
const JOIN_WITHIN = 1_500;

/** Where something being placed would go. */
interface Ghost {
  page: number;
  box: Box;
  guides: Guide[];
  target: SnapTarget | null;
}

/** A thing being dragged: where it would go, and whether it is a copy. */
interface Live {
  id: string;
  box: Box;
  guides: Guide[];
  copy: boolean;
}

/** Drawn over the Viewer's pages, as its `layer`. */
export function Things({
  viewer,
  placing,
  pages,
  docs,
  targets = () => none,
  pictures,
  face,
  onOpen,
}: ThingsProps) {
  const { layout, drawn, element } = viewer;
  const { scale, boxes } = layout;
  const { things, sizes, selected, carrying } = placing;
  const layer = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [repeating, setRepeating] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLElement>());

  const latest = useRef({ placing, targets, scale, boxes, viewer });
  useLayoutEffect(() => {
    latest.current = { placing, targets, scale, boxes, viewer };
  });

  // A thing asked to take the focus takes it as soon as it is drawn.
  useLayoutEffect(() => {
    const id = placing.focusWanted;
    const thing = id ? elements.current.get(id) : undefined;
    if (!thing) return;
    thing.focus({ preventScroll: true });
    thing.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    placing.focusTaken();
  });

  // Nothing is carried any more: nothing follows the pointer.
  useEffect(() => {
    if (!carrying) setGhost(null);
  }, [carrying]);

  // While carrying, Esc anywhere puts it down; ↵ in the Viewer places it
  // in the middle of the page in view. A press on a page away from every
  // thing lets go of the chosen one; ⌘Z and ⇧⌘Z undo and redo there.
  useEffect(() => {
    if (!element) return;
    const onKey = (event: KeyboardEvent) => {
      const { placing: now, viewer: view } = latest.current;
      if (now.carrying) {
        const key = carryKey(event);
        if (key === 'place') {
          event.preventDefault();
          event.stopPropagation();
          now.placeOnPage(view.page);
        }
        return;
      }
      if (event.target !== element || !event.metaKey || event.altKey) return;
      if (event.ctrlKey || event.key.toLowerCase() !== 'z') return;
      const can = event.shiftKey
        ? now.history.future.length > 0
        : now.history.past.length > 0;
      if (!can) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) now.redo();
      else now.undo();
    };
    const onPress = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('[data-thing]')) return;
      latest.current.placing.select(null);
    };
    element.addEventListener('keydown', onKey);
    element.addEventListener('pointerdown', onPress);
    return () => {
      element.removeEventListener('keydown', onKey);
      element.removeEventListener('pointerdown', onPress);
    };
  }, [element]);
  useEffect(() => {
    if (!carrying) return;
    const onKey = (event: KeyboardEvent) => {
      if (carryKey(event) !== 'cancel') return;
      event.preventDefault();
      event.stopPropagation();
      latest.current.placing.carry(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [carrying]);

  /** Where what is carried would go for a pointer at client `x`, `y`. */
  const ghostAt = (x: number, y: number): Ghost | null => {
    const carried = latest.current.placing.carrying;
    const rect = layer.current?.getBoundingClientRect();
    if (!carried || !rect) return null;
    const point = { x: x - rect.left, y: y - rect.top };
    const page = pageUnder(boxes, point);
    if (page < 0 || page >= sizes.length) return null;
    const size = sizes[page];
    const at = pointOn(point, boxes[page], scale);
    const near = snapNear(scale, false);
    const shape = keepsShape(carried);
    const target = targetAt(at, targets(page), near);
    if (target) {
      const box = fitTo([carried.width, carried.height], target, size, shape);
      return { page, box, guides: [], target };
    }
    const want: Box = [
      at[0] - carried.width / 2,
      at[1] - carried.height / 2,
      carried.width,
      carried.height,
    ];
    const snapped = snapMove(want, size, targets(page), near, shape);
    return { page, box: snapped.box, guides: snapped.guides, target: null };
  };

  const placeAt = (x: number, y: number) => {
    const carried = latest.current.placing.carrying;
    const where = ghostAt(x, y);
    if (!carried || !where) return;
    const [thing] = placing.run({
      do: 'add',
      things: [placed(carried, where.page, where.box)],
    });
    placing.carry(null);
    setGhost(null);
    if (thing) {
      placing.select(thing.id);
      placingFocus(thing.id);
    }
  };
  // A thing just made is drawn on the next paint, and takes the focus
  // then.
  const placingFocus = (id: string) => {
    requestAnimationFrame(() =>
      elements.current.get(id)?.focus({ preventScroll: true }),
    );
  };

  // Moving a thing by dragging it; ⌥ at the start drags a copy.
  const lastLive = useRef<Live | null>(null);
  const press = useDrag<{ thing: Thing; copy: boolean }>({
    start: (event) => {
      const { placing: now } = latest.current;
      if (now.carrying) return null;
      const id = (event.currentTarget as HTMLElement).dataset.thing;
      const thing = now.things.find((each) => each.id === id);
      if (!thing) return null;
      now.select(thing.id);
      return { thing, copy: event.altKey };
    },
    move: ({ thing, copy }, dx, dy, event) => {
      const { scale: s, targets: given, placing: now } = latest.current;
      const [x, y, w, h] = thing.box;
      const snapped = snapMove(
        [x + dx / s, y + dy / s, w, h],
        now.sizes[thing.page],
        given(thing.page),
        snapNear(s, event.metaKey),
        keepsShape(thing),
      );
      const next = {
        id: thing.id,
        box: snapped.box,
        guides: snapped.guides,
        copy,
      };
      lastLive.current = next;
      setLive(next);
    },
    end: ({ thing, copy }) => {
      const last = lastLive.current;
      lastLive.current = null;
      setLive(null);
      if (!last || last.id !== thing.id) return;
      const { placing: now } = latest.current;
      if (copy) {
        const by = [
          last.box[0] - thing.box[0],
          last.box[1] - thing.box[1],
        ] as const;
        const [made] = now.run({ do: 'copy', ids: [thing.id], by });
        if (made) {
          now.select(made.id);
          placingFocus(made.id);
        }
      } else now.run({ do: 'set', id: thing.id, box: last.box });
    },
    cancel: () => {
      lastLive.current = null;
      setLive(null);
    },
  });

  const lastNudge = useRef<{ id: string; at: number } | null>(null);

  const letGo = () => {
    placing.select(null);
    element?.focus({ preventScroll: true });
  };

  /** A thing drawn in the tool's own way, or as its kind is. */
  const drawnFace = (thing: Thing) => {
    const own = face?.(thing, scale);
    return own !== undefined ? (
      own
    ) : (
      <Face thing={thing} scale={scale} pictures={pictures} />
    );
  };

  const onThingKey = (thing: Thing) => (event: React.KeyboardEvent) => {
    if (
      onOpen &&
      event.key === 'Enter' &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      onOpen(thing);
      return;
    }
    const action = thingKey(event, thing.id);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    switch (action.do) {
      case 'command': {
        // A run of nudges to one thing is one step to undo; a pause, or
        // another thing, starts a new one.
        const now = Date.now();
        const was = lastNudge.current;
        const join =
          action.join === true &&
          was?.id === thing.id &&
          now - was.at < JOIN_WITHIN;
        lastNudge.current = action.join ? { id: thing.id, at: now } : null;
        const [made] = placing.run(action.command, join);
        if (action.command.do === 'remove') letGo();
        else if (made) {
          placing.select(made.id);
          placingFocus(made.id);
        }
        return;
      }
      case 'undo':
        placing.undo();
        return;
      case 'redo':
        placing.redo();
        return;
      case 'repeat':
        setRepeating(thing.id);
        return;
      case 'let-go':
        letGo();
        return;
    }
  };

  const onMenu = (thing: Thing) => (event: React.MouseEvent) => {
    event.preventDefault();
    placing.select(thing.id);
    // Only the app has native menus; the bench and a plain browser show
    // none.
    window.app
      ?.contextMenu([
        { id: 'duplicate', label: 'Duplicate' },
        { id: 'repeat', label: 'Repeat on Pages…', enabled: sizes.length > 1 },
        null,
        { id: 'remove', label: 'Remove' },
      ])
      .then((choice) => {
        // The thing may have gone while the menu was open.
        const now = latest.current.placing;
        if (!now.things.some(({ id }) => id === thing.id)) return;
        if (choice === 'duplicate') {
          const [made] = now.run({
            do: 'copy',
            ids: [thing.id],
            by: [COPY_OFFSET, COPY_OFFSET],
          });
          if (made) now.select(made.id);
        } else if (choice === 'repeat') setRepeating(thing.id);
        else if (choice === 'remove')
          now.run({ do: 'remove', ids: [thing.id] });
      })
      .catch((error: unknown) =>
        console.warn('The menu could not be shown:', error),
      );
  };

  const pageName = (page: number) => pageWords(page, pages.length, docs, pages);

  // Things on the pages drawn, and the chosen one wherever it is, so it
  // keeps the focus; in reading order, which is the order Tab takes.
  const shown = inReadingOrder(
    things.filter(
      (thing) =>
        (thing.page >= drawn.first && thing.page < drawn.last) ||
        thing.id === selected ||
        thing.id === live?.id,
    ),
  );
  const showTargets = carrying !== null || live !== null;
  const guides = live
    ? {
        page: things.find(({ id }) => id === live.id)?.page ?? -1,
        lines: live.guides,
      }
    : ghost
      ? { page: ghost.page, lines: ghost.guides }
      : null;
  const repeated = things.find(({ id }) => id === repeating);
  const told = placing.told;
  const toldThing = told?.id
    ? things.find(({ id }) => id === told.id)
    : undefined;

  return (
    <div
      ref={layer}
      className={`absolute inset-0 ${
        carrying ? 'pointer-events-auto cursor-copy' : 'pointer-events-none'
      }`}
      onPointerMove={(event) => {
        if (carrying) setGhost(ghostAt(event.clientX, event.clientY));
      }}
      onPointerLeave={() => setGhost(null)}
      onClick={(event) => {
        if (carrying) placeAt(event.clientX, event.clientY);
      }}
    >
      {showTargets &&
        [...new Set([ghost?.page, ...range(drawn.first, drawn.last)])].map(
          (page) =>
            page === undefined || !boxes[page]
              ? null
              : usableTargets(targets(page)).map((target, i) => (
                  <TargetGlow
                    key={`${page}-${i}`}
                    rect={toPixels(target.box, boxes[page], scale)}
                    line={target.kind === 'line'}
                    on={ghost?.target === target}
                  />
                )),
        )}
      {shown.map((thing) => {
        const page = boxes[thing.page];
        if (!page) return null;
        const moving = live?.id === thing.id;
        const box = moving && !live.copy ? live.box : thing.box;
        const rect = toPixels(box, page, scale);
        const chosen = thing.id === selected;
        return (
          <div
            key={thing.id}
            ref={(node) => {
              if (node) elements.current.set(thing.id, node);
              else elements.current.delete(thing.id);
            }}
            data-thing={thing.id}
            role="button"
            tabIndex={0}
            aria-label={thingHeard({ ...thing, box }, pageName(thing.page))}
            aria-describedby={hintId}
            aria-pressed={chosen}
            onPointerDown={press}
            onFocus={() => placing.select(thing.id)}
            onKeyDown={onThingKey(thing)}
            onContextMenu={onMenu(thing)}
            // The focus ring shows on a chosen thing too, outside its
            // handles, so the keys can be seen to be with it and not with
            // something else that was chosen before.
            className={`absolute touch-none outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-solid focus-visible:outline-accent ${
              carrying ? '' : 'pointer-events-auto cursor-move'
            } ${chosen ? '' : 'hover:ring-1 hover:ring-brand/60'}`}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          >
            {drawnFace(thing)}
            {chosen && !carrying && (
              <Handles
                box={thing.box}
                size={sizes[thing.page]}
                scale={scale}
                keepShape={keepsShape(thing)}
                targets={targets(thing.page)}
                onLive={(snapped) =>
                  setLive(
                    snapped && {
                      id: thing.id,
                      box: snapped.box,
                      guides: snapped.guides,
                      copy: false,
                    },
                  )
                }
                onDone={(done) =>
                  placing.run({ do: 'set', id: thing.id, box: done })
                }
              />
            )}
          </div>
        );
      })}
      {live?.copy &&
        (() => {
          const thing = things.find(({ id }) => id === live.id);
          const page = thing && boxes[thing.page];
          if (!thing || !page) return null;
          const rect = toPixels(live.box, page, scale);
          return <Floating rect={rect}>{drawnFace(thing)}</Floating>;
        })()}
      {carrying && ghost && boxes[ghost.page] && (
        <Floating rect={toPixels(ghost.box, boxes[ghost.page], scale)}>
          {drawnFace(placed(carrying, ghost.page, ghost.box))}
        </Floating>
      )}
      {guides &&
        boxes[guides.page] &&
        guides.lines.map((guide, i) => (
          <GuideLine
            key={i}
            guide={guide}
            page={boxes[guides.page]}
            scale={scale}
          />
        ))}
      <p id={hintId} className="sr-only">
        Arrows move it, and ⇧ arrows by ten points. ⌥ and arrows resize it. ⌘D
        duplicates it, ⇧⌘D repeats it on other pages, and ⌫ removes it.
      </p>
      <div role="status" aria-live="polite" className="sr-only">
        {told
          ? toldThing
            ? `${told.words}. ${thingHeard(toldThing, pageName(toldThing.page))}.`
            : `${told.words}.`
          : ''}
      </div>
      {repeated && (
        <RepeatOnPages
          thing={repeated}
          name={pageName(repeated.page)}
          count={pages.length}
          labels={pages.map((page) =>
            page.doc === null
              ? ''
              : (docs.get(page.doc)?.pages[page.page]?.label ?? ''),
          )}
          onRepeat={(chosen) =>
            placing.run({ do: 'repeat', id: repeated.id, pages: chosen })
          }
          onClose={() => setRepeating(null)}
        />
      )}
    </div>
  );
}

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Something drawn where it would go, half see-through, that the pointer
 *  goes through. */
function Floating({ rect, children }: { rect: ViewBox; children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute opacity-50"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
    >
      {children}
    </div>
  );
}

/** A target that glows while something could snap to it; brighter while
 *  it would. A line glows as a band along it. */
function TargetGlow({
  rect,
  line,
  on,
}: {
  rect: ViewBox;
  line: boolean;
  on: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute rounded-sm ${
        on
          ? 'bg-brand/20 ring-2 ring-brand'
          : 'bg-brand-soft/70 ring-1 ring-brand/50'
      } ${line ? 'min-h-1' : ''}`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
    />
  );
}

/** A line something snapped to. */
function GuideLine({
  guide,
  page,
  scale,
}: {
  guide: Guide;
  page: ViewBox;
  scale: number;
}) {
  const across = guide.axis === 'x';
  const at = (across ? page.x : page.y) + guide.at * scale;
  const from = (across ? page.y : page.x) + guide.from * scale;
  const length = (guide.to - guide.from) * scale;
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute bg-brand ${across ? 'w-px' : 'h-px'}`}
      style={
        across
          ? { left: at, top: from, height: length }
          : { top: at, left: from, width: length }
      }
    />
  );
}

/** A thing as its kind is drawn, filling its box. */
function Face({
  thing,
  scale,
  pictures,
}: {
  thing: Thing;
  scale: number;
  pictures?: ReadonlyMap<string, string>;
}) {
  switch (thing.kind) {
    case 'picture': {
      const url = pictures?.get(thing.picture);
      return url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          className="pointer-events-none block size-full select-none"
        />
      ) : (
        <div className="size-full rounded-sm border border-dashed border-ink-faint" />
      );
    }
    case 'text':
      return (
        <span
          className="block size-full leading-[1.2] whitespace-pre text-ink"
          style={{ fontSize: thing.size * scale }}
        >
          {thing.text}
        </span>
      );
    case 'tick':
    case 'cross':
      return (
        <svg
          viewBox="0 0 24 24"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="block size-full fill-none stroke-ink"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        >
          <path
            vectorEffect="non-scaling-stroke"
            d={
              thing.kind === 'tick'
                ? 'M4 12.5 9.5 18 20 6'
                : 'M5 5 19 19M19 5 5 19'
            }
          />
        </svg>
      );
    default:
      return (
        <div className="size-full border-2 border-dashed border-ink bg-ink/10" />
      );
  }
}

/** What can take the focus inside the dialog, in order. */
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Repeat on Pages…: copies a thing to the same spot on other pages, typed
 * as a range ("all", "2-5, 8"), as initials go on every page. A small
 * dialog that keeps the keys inside it until it closes, then gives the
 * focus back.
 */
export function RepeatOnPages({
  thing,
  name,
  count,
  labels,
  onRepeat,
  onClose,
}: {
  thing: Thing;
  /** How its page is called. */
  name: string;
  count: number;
  labels: readonly string[];
  onRepeat: (pages: number[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('All');
  const dialog = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const problemId = useId();
  const read = parseRanges(text, { count, labels });
  const others = read.ok
    ? read.pages.filter((page) => page !== thing.page)
    : [];
  const problem = !read.ok
    ? read.problem.message
    : text.trim() !== '' && others.length === 0
      ? `It’s on ${name} already: choose other pages.`
      : '';
  const what = nameOf(thing);
  const button =
    others.length === 0
      ? 'Repeat'
      : `Repeat on ${others.length} ${others.length === 1 ? 'Page' : 'Pages'}`;

  useEffect(() => {
    const had = document.activeElement as HTMLElement | null;
    field.current?.focus();
    field.current?.select();
    return () => had?.focus({ preventScroll: true });
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (others.length === 0) {
      field.current?.focus();
      return;
    }
    onRepeat(others);
    onClose();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Keys typed here are the dialog's, not the thing's or the Viewer's.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const inside = [
      ...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
    ];
    if (inside.length === 0) return;
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 grid cursor-default place-items-center bg-ink/15 px-6"
      // Only a press outside the dialog closes it.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <form
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onKeyDown={onKeyDown}
        className="flex w-80 animate-pop-in flex-col gap-4 rounded-2xl bg-canvas p-5 shadow-popup motion-reduce:animate-none"
      >
        <h2 id={titleId} className="text-[15px] font-semibold">
          Repeat {what} on Pages
        </h2>
        <label className="flex flex-col gap-1.5 text-[13px]">
          <span>Pages</span>
          <input
            ref={field}
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-invalid={problem !== ''}
            aria-describedby={problemId}
            placeholder="All, or 2-5, 8"
            className="h-7 rounded-md bg-field px-2 text-[13px] outline-none select-text focus:ring-2 focus:ring-accent"
          />
        </label>
        <p
          id={problemId}
          role="status"
          aria-live="polite"
          className={`-mt-2 min-h-4 text-[12px] leading-4 ${
            problem ? 'text-red-600' : 'text-ink-soft'
          }`}
        >
          {problem || 'In the same place on each, from the nearer edges.'}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={smallButton}>
            Cancel
          </button>
          <button
            type="submit"
            aria-describedby={problemId}
            className="inline-flex h-7 cursor-pointer items-center rounded-lg bg-brand px-3 text-[12px] font-semibold text-white hover:opacity-90"
          >
            {button}
          </button>
        </div>
      </form>
    </div>
  );
}
