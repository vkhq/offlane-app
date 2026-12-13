import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  BackdropFrame,
  LoaderCircle,
  type ToolEditorProps,
  useEditorPicture,
  useTabState,
} from '../../ui';
import {
  type Backdrop,
  DEFAULT_BACKDROP,
  TOO_LARGE,
} from 'offlane-core/shared/images/backdrop';
import {
  type Box,
  DEFAULT_COLOUR,
  DEFAULT_COVER,
  GONE_FOR_GOOD,
  lettersUsed,
  type Mark,
  MOST_POINTS,
  MOST_STROKE_POINTS,
  NARROWEST_CROP,
  type Point,
  pixelBox,
  readWork,
  replacesPixels,
} from 'offlane-core/shared/images/markup';
import {
  addMark,
  canRedo,
  canUndo,
  changeMark,
  type Editing,
  nextStep,
  redo,
  removeMark,
  setCrop,
  startEditing,
  undo,
} from 'offlane-core/shared/images/markupEdit';
import { backdropView } from '../../../shared/markup/backdropView';
import {
  addPoint,
  boxOfDrag,
  CLICK_SLOP,
  dragSides,
  fitZoom,
  frameOf,
  gripOf,
  type HandleId,
  isDragged,
  keptZoom,
  markAt,
  markAtPoint,
  markOfDrag,
  movedOn,
  onPicture,
  resizeMark,
  zoomStep,
} from '../../../shared/markup/geometry';
import { keyAction, nextPicked, type Tool } from '../../../shared/markup/keys';
import { lookFor, restyled, SIZES, spanFor } from '../../../shared/markup/look';
import { isEmpty, restore, valueOf, workOf } from '../../../shared/markup/work';
import {
  BLUR_NOTE,
  cropWords,
  describeMark,
  done,
  pictureLabel,
  toolHelp,
} from '../../../shared/markup/words';
import { BackdropBar, StyleBar, ToolBar } from './Controls';
import { MarkLayers } from './MarkLayers';
import { useMeasure } from './measure';
import { CropFrame, Picked } from './Overlays';
import { TextField } from './TextField';

/** Room round the picture in the stage, in px. */
const PAD = 24;

/** How near the pointer must be to a mark to pick it, in screen px. */
const PICK_SLOP = 6;

/** The work kept with the tab, for the picture it was made on. */
type Kept = { key: string; state: Editing; backdrop: Backdrop | null };

/** A mark being drawn, moved or resized, before it is let go: `id` null
 *  for a new one. */
type Draft = { id: number | null; mark: Mark };

/** Words being typed: for a new text at `at`, or the text mark `id`. */
type Typing = {
  at: Point;
  id: number | null;
  text: string;
  colour: string;
  size: number;
};

/**
 * Follows a press until it is let go, heard on the window so a drag past
 * the stage's edge still counts: `move` with how far the pointer is from
 * where it was pressed, in screen px; then `end`, told whether it moved
 * further than a click.
 */
function follow(
  event: PointerEvent<HTMLElement>,
  move: (clientX: number, clientY: number, shift: boolean) => void,
  end: (moved: boolean) => void,
) {
  const start = { x: event.clientX, y: event.clientY };
  const id = event.pointerId;
  let moved = false;
  const onMove = (next: globalThis.PointerEvent) => {
    if (next.pointerId !== id) return;
    if (
      Math.hypot(next.clientX - start.x, next.clientY - start.y) > CLICK_SLOP
    ) {
      moved = true;
    }
    move(next.clientX, next.clientY, next.shiftKey);
  };
  const onEnd = (next: globalThis.PointerEvent) => {
    if (next.pointerId !== id) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
    end(moved && next.type === 'pointerup');
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
}

/**
 * Mark Up Image's editor: the picture, at a zoom that can be changed and
 * scrolled for a long page, with the marks drawn over it by the core's own
 * drawing, and the tools above. Every mark can be picked, moved, resized,
 * recoloured and deleted, and every change undone, until the picture is
 * saved; the work is kept in the tool's `marks` value, so the save sends
 * exactly what is shown, and with the tab.
 *
 * It all works by keyboard: the tools' letters, Return to put a mark in
 * the middle of the view, Tab through the marks, arrow keys to move and
 * Option with them to resize, ⌫ to delete. A screen reader is told what
 * is picked (the picture is a list of its marks) and what each key did.
 */
export function MarkUpEditor({
  media,
  values,
  onChange,
  locked,
}: ToolEditorProps) {
  const { picture, failed, mediaKey } = useEditorPicture(media);
  const [kept, setKept] = useTabState<Kept | null>('markUp', null);
  const [tool, setTool] = useTabState<Tool>('markUpTool', 'select');
  const [colour, setColour] = useTabState('markUpColour', DEFAULT_COLOUR);
  const [cover, setCover] = useTabState('markUpCover', DEFAULT_COVER);
  const [size, setSize] = useTabState('markUpSize', 'Medium');
  const [picked, setPicked] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cropDraft, setCropDraft] = useState<Box | null>(null);
  const [typing, setTyping] = useState<Typing | null>(null);
  const [zoomSet, setZoomSet] = useState<number | null>(null);
  const [backdropOpen, setBackdropOpen] = useState(false);
  const [said, setSaid] = useState('');
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const ids = useId();

  const width = picture?.width ?? 0;
  const height = picture?.height ?? 0;
  const key = picture ? `${mediaKey}:${width}x${height}` : '';
  const state = kept?.key === key ? kept.state : null;
  const backdrop = kept?.key === key ? kept.backdrop : null;
  const marks = useMemo(() => state?.marks ?? [], [state]);
  const measure = useMeasure(
    lettersUsed(marks.map(({ mark }) => mark)).join('') + (typing?.text ?? ''),
  );
  const times = SIZES.find((one) => one.name === size)?.times ?? 1;
  const look = { ...lookFor(width, height, times, colour), cover };
  const cropping = tool === 'crop';

  // The work for this picture: what the tab kept, else what the value
  // holds (History opening it again), else nothing yet. A value made on
  // another picture is let go of.
  useEffect(() => {
    if (!picture || kept?.key === key) return;
    const back = restore(values.marks, width, height);
    setKept({
      key,
      state: back?.state ?? startEditing(width, height),
      backdrop: back?.backdrop ?? null,
    });
    setPicked(null);
    if (!back && values.marks && !locked) onChange({ marks: '' });
    // Once per picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // The picture, for working out what a blur shows.
  useEffect(() => {
    setImage(null);
    if (!picture) return;
    let live = true;
    const element = new Image();
    element.src = picture.url;
    element
      .decode()
      .then(() => live && setImage(element))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [picture]);

  // The stage's size, for the zoom that fits.
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measureRoom = () =>
      setRoom({ width: element.clientWidth, height: element.clientHeight });
    const watch = new ResizeObserver(measureRoom);
    watch.observe(element);
    measureRoom();
    return () => watch.disconnect();
  }, [picture]);

  /** Says `words` to a screen reader, once, even if said before. */
  const say = (words: string) =>
    setSaid((last) => (last === words ? `${words} ` : words));

  // What is shown: the part kept (all of it while cropping), on its
  // backdrop when there is one.
  const crop = state?.crop ?? null;
  const region: Box = cropping || !crop ? [0, 0, width, height] : crop;
  const shownBackdrop = backdrop && !cropping ? backdrop : null;
  const whole = shownBackdrop
    ? backdropView(region[2], region[3], shownBackdrop, 1)
    : null;
  const fit = fitZoom(
    whole?.width ?? region[2],
    whole?.height ?? region[3],
    room.width - PAD * 2,
    room.height - PAD * 2,
  );
  const zoom = zoomSet ?? fit;
  const sheet = shownBackdrop
    ? backdropView(region[2], region[3], shownBackdrop, zoom)
    : null;

  // The latest of everything, for drags and the text field, which finish
  // after the render that started them.
  const latest = useRef({ state, backdrop, values, locked, zoom, region });
  latest.current = { state, backdrop, values, locked, zoom, region };

  /**
   * Keeps a change: with the tab, and in the tool's value, which is what a
   * save sends. Work the core wouldn't take is never kept, so what is
   * shown can always be saved; it is said instead.
   */
  const commit = (
    next: Editing,
    nextBackdrop: Backdrop | null = latest.current.backdrop,
    words?: string,
  ): boolean => {
    if (latest.current.locked || !kept || kept.key !== key) return false;
    const value = valueOf(next, nextBackdrop);
    if (!isEmpty(workOf(next, nextBackdrop)) && !readWork(value)) {
      say(
        'That can’t be saved: there are too many marks, or one is too large.',
      );
      return false;
    }
    setKept({ key, state: next, backdrop: nextBackdrop });
    if (value !== latest.current.values.marks) onChange({ marks: value });
    if (words) say(words);
    return true;
  };

  /** Adds a mark, picks it and says so. */
  const add = (mark: Mark) => {
    const now = latest.current.state;
    if (!now) return;
    const { state: next, id } = addMark(now, mark);
    if (id === null) {
      say('No more marks fit on this picture.');
      return;
    }
    if (commit(next, undefined, done(mark, 'added'))) setPicked(id);
  };

  const pickedMark = marks.find(({ id }) => id === picked)?.mark ?? null;

  /** Where a place on the screen is on the picture. */
  const toPicture = (clientX: number, clientY: number): Point => {
    const rect = area.current?.getBoundingClientRect();
    const { zoom: z, region: r } = latest.current;
    if (!rect) return [0, 0];
    return [(clientX - rect.left) / z + r[0], (clientY - rect.top) / z + r[1]];
  };

  /** The middle of what is in view, on the picture, and how much of the
   *  picture is in view across. */
  const inView = (): { at: Point; seen: number } => {
    const element = stage.current;
    const rect = element?.getBoundingClientRect();
    if (!rect) return { at: [width / 2, height / 2], seen: width };
    const at = onPicture(
      toPicture(rect.left + rect.width / 2, rect.top + rect.height / 2),
      width,
      height,
    );
    return { at, seen: Math.min(region[2], rect.width / zoom) };
  };

  // The zoom, kept about a point: the middle of the view, or the pointer
  // for a pinch. The scroll is put right once the new size is laid out.
  const anchor = useRef<{
    x: number;
    y: number;
    px: number;
    py: number;
  } | null>(null);
  const zoomTo = (next: number | null, at?: { x: number; y: number }) => {
    const element = stage.current;
    if (element) {
      const rect = element.getBoundingClientRect();
      const px = at ? at.x - rect.left : element.clientWidth / 2;
      const py = at ? at.y - rect.top : element.clientHeight / 2;
      anchor.current = {
        x: (element.scrollLeft + px) / zoom,
        y: (element.scrollTop + py) / zoom,
        px,
        py,
      };
    }
    setZoomSet(next === null ? null : keptZoom(next));
  };
  useLayoutEffect(() => {
    const element = stage.current;
    const point = anchor.current;
    anchor.current = null;
    if (!element || !point) return;
    element.scrollLeft = Math.max(0, point.x * zoom - point.px);
    element.scrollTop = Math.max(0, point.y * zoom - point.py);
  }, [zoom]);

  // A pinch zooms the picture, not the page's canvas, about the pointer.
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const zoomToRef = useRef(zoomTo);
  zoomToRef.current = zoomTo;
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      zoomToRef.current(zoomRef.current * Math.exp(-event.deltaY * 0.01), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [picture]);

  const chooseTool = (next: Tool) => {
    setTool(next);
    // A new tool is for a new mark: one left picked would catch the press,
    // and its own colours would be shown in place of the tool's.
    if (next !== 'select') setPicked(null);
    say(toolHelp(next));
  };

  // Pointer.

  /** Moves the mark `id` with the pointer, as one change once let go. */
  const startMove = (id: number, event: PointerEvent<HTMLElement>) => {
    const from = marks.find((one) => one.id === id)?.mark;
    if (!from) return;
    const z = zoom;
    let last = from;
    follow(
      event,
      (x, y) => {
        last = movedOn(
          from,
          (x - event.clientX) / z,
          (y - event.clientY) / z,
          width,
          height,
          measure,
        );
        setDraft({ id, mark: last });
      },
      (moved) => {
        setDraft(null);
        const now = latest.current.state;
        if (moved && now)
          commit(changeMark(now, id, last), undefined, done(from, 'moved'));
      },
    );
  };

  /** Resizes the picked mark by one of its handles. */
  const startResize = (handle: HandleId, event: PointerEvent<HTMLElement>) => {
    event.stopPropagation();
    event.preventDefault();
    if (locked || picked === null || !pickedMark) return;
    const id = picked;
    const from = pickedMark;
    const start = onPicture(
      toPicture(event.clientX, event.clientY),
      width,
      height,
    );
    let last = from;
    follow(
      event,
      (x, y) => {
        const p = onPicture(toPicture(x, y), width, height);
        last = resizeMark(
          from,
          handle,
          p[0] - start[0],
          p[1] - start[1],
          measure,
        );
        setDraft({ id, mark: last });
      },
      (moved) => {
        setDraft(null);
        const now = latest.current.state;
        if (moved && now)
          commit(changeMark(now, id, last), undefined, done(from, 'resized'));
      },
    );
  };

  /** Draws the crop, moves it or resizes it, as one change once let go. */
  const startCrop = (
    handle: HandleId | 'move' | 'new',
    event: PointerEvent<HTMLElement>,
  ) => {
    event.stopPropagation();
    event.preventDefault();
    if (locked || !state) return;
    const from: Box = state.crop ?? [0, 0, width, height];
    const start = onPicture(
      toPicture(event.clientX, event.clientY),
      width,
      height,
    );
    let last: Box = from;
    follow(
      event,
      (x, y, shift) => {
        const p = onPicture(toPicture(x, y), width, height);
        const dx = p[0] - start[0];
        const dy = p[1] - start[1];
        if (handle === 'new') last = boxOfDrag(start, p, shift);
        else if (handle === 'move') {
          last = [
            Math.min(Math.max(0, from[0] + dx), width - from[2]),
            Math.min(Math.max(0, from[1] + dy), height - from[3]),
            from[2],
            from[3],
          ];
        } else last = dragSides(from, handle, dx, dy);
        setCropDraft(last);
      },
      (moved) => {
        setCropDraft(null);
        if (moved) keepCrop(last);
      },
    );
  };

  /** Keeps a crop, in whole pixels on the picture, if it is large enough. */
  const keepCrop = (box: Box) => {
    const now = latest.current.state;
    const whole = pixelBox(box, width, height);
    if (!now || !whole) return;
    if (whole[2] < NARROWEST_CROP || whole[3] < NARROWEST_CROP) {
      say('That is too small to keep.');
      return;
    }
    commit(setCrop(now, whole), undefined, cropWords(whole));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || locked || !state || typing) return;
    stage.current?.focus({ preventScroll: true });
    event.preventDefault();
    const p = toPicture(event.clientX, event.clientY);
    const at = onPicture(p, width, height);
    if (cropping) return startCrop('new', event);
    const hit = markAt(marks, p, measure, PICK_SLOP / zoom);
    if (tool === 'select' || (hit !== null && hit === picked)) {
      setPicked(hit);
      if (hit !== null) startMove(hit, event);
      return;
    }
    const hitMark = marks.find(({ id }) => id === hit)?.mark;
    if (tool === 'text') {
      if (hit !== null && hitMark?.kind === 'text')
        return editText(hit, hitMark);
      setPicked(null);
      setTyping({ at, id: null, text: '', colour, size: look.text });
      return;
    }
    if (tool === 'step') {
      const made = markAtPoint('step', at, look, nextStep(state), 0);
      if (made) add(made);
      return;
    }
    if (tool === 'pen' || tool === 'highlighter') {
      const kind = tool;
      const used = marks.reduce(
        (sum, { mark }) =>
          sum +
          (mark.kind === 'pen' || mark.kind === 'highlighter'
            ? mark.points.length
            : 0),
        0,
      );
      const most = Math.min(MOST_STROKE_POINTS, MOST_POINTS - used);
      if (most < 1)
        return say('No more lines drawn by hand fit on this picture.');
      let points: Point[] = [at];
      const line = (): Mark => ({
        kind,
        points,
        colour: look.colour,
        width: kind === 'pen' ? look.width : look.highlighter,
      });
      setDraft({ id: null, mark: line() });
      follow(
        event,
        (x, y) => {
          const next = addPoint(
            points,
            onPicture(toPicture(x, y), width, height),
            1.5 / zoom,
            most,
          );
          if (!next) return;
          points = next;
          setDraft({ id: null, mark: line() });
        },
        () => {
          setDraft(null);
          add(line());
        },
      );
      return;
    }
    if (isDragged(tool)) {
      const kind = tool;
      let last: Mark | null = null;
      follow(
        event,
        (x, y, shift) => {
          last = markOfDrag(
            kind,
            at,
            onPicture(toPicture(x, y), width, height),
            look,
            shift,
          );
          setDraft(last ? { id: null, mark: last } : null);
        },
        (moved) => {
          setDraft(null);
          const made =
            moved && last
              ? last
              : markAtPoint(kind, at, look, 0, spanFor(region[2] / 2));
          if (made) add(made);
        },
      );
    }
  };

  // Text.

  const editText = (id: number, mark: Extract<Mark, { kind: 'text' }>) => {
    setPicked(id);
    setTyping({
      at: mark.at,
      id,
      text: mark.text,
      colour: mark.colour,
      size: mark.size,
    });
  };

  const finishTyping = (text: string | null) => {
    const was = typing;
    setTyping(null);
    stage.current?.focus({ preventScroll: true });
    const now = latest.current.state;
    if (!was || !now || text === null) return;
    const words = text.replace(/\s+$/, '');
    if (was.id !== null) {
      const mark = now.marks.find(({ id }) => id === was.id)?.mark;
      if (mark?.kind !== 'text' || mark.text === words) return;
      if (!words.trim()) {
        commit(removeMark(now, was.id), undefined, done(mark, 'deleted'));
        setPicked(null);
      } else
        commit(
          changeMark(now, was.id, { ...mark, text: words }),
          undefined,
          done(mark, 'changed'),
        );
      return;
    }
    if (words.trim()) {
      add({
        kind: 'text',
        at: was.at,
        text: words,
        colour: was.colour,
        size: was.size,
      });
    }
  };

  // Style.

  const pickColour = (hex: string) => {
    const coverish = pickedMark
      ? pickedMark.kind === 'cover'
      : tool === 'cover';
    if (coverish) setCover(hex);
    else setColour(hex);
    if (state && picked !== null && pickedMark) {
      commit(
        changeMark(state, picked, restyled(pickedMark, { colour: hex })),
        undefined,
        done(pickedMark, 'recoloured'),
      );
    }
  };

  const pickSize = (name: string) => {
    setSize(name);
    const k = SIZES.find((one) => one.name === name)?.times ?? 1;
    if (state && picked !== null && pickedMark) {
      commit(
        changeMark(
          state,
          picked,
          restyled(pickedMark, { look: lookFor(width, height, k) }),
        ),
        undefined,
        done(pickedMark, 'resized'),
      );
    }
  };

  // Keys.

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!state || event.target !== event.currentTarget) return;
    const order = marks.map(({ id }) => id);
    const more = nextPicked(order, picked, event.shiftKey) !== null;
    let action = keyAction(
      {
        key: event.key,
        meta: event.metaKey,
        ctrl: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
      },
      { picked: picked !== null, cropping, more },
    );
    if (!action) {
      if (event.key === 'Tab') setPicked(null);
      return;
    }
    // Zooming and looking are allowed once saved; nothing else is.
    if (locked && action.kind !== 'zoom' && action.kind !== 'actualSize')
      return;
    event.preventDefault();
    event.stopPropagation();
    // Return edits a picked text; with anything else picked (such as the
    // mark just added) it places another, as it does with nothing picked.
    if (action.kind === 'edit' && pickedMark?.kind !== 'text')
      action = { kind: 'place' };
    switch (action.kind) {
      case 'tool':
        return chooseTool(action.tool);
      case 'undo':
      case 'redo': {
        const next = action.kind === 'undo' ? undo(state) : redo(state);
        if (next === state) return say(`Nothing to ${action.kind}`);
        commit(next, undefined, action.kind === 'undo' ? 'Undone' : 'Redone');
        if (!next.marks.some(({ id }) => id === picked)) setPicked(null);
        return;
      }
      case 'delete':
        return deletePicked();
      case 'next': {
        const id = nextPicked(order, picked, action.back);
        setPicked(id);
        const index = order.indexOf(id ?? -1);
        const mark = marks[index]?.mark;
        if (mark)
          say(describeMark(mark, index, order.length, width, height, measure));
        return;
      }
      case 'move':
      case 'resize': {
        const dx = action.dx / zoom;
        const dy = action.dy / zoom;
        if (cropping) {
          const from: Box = state.crop ?? [0, 0, width, height];
          const box: Box =
            action.kind === 'move'
              ? [
                  Math.min(Math.max(0, from[0] + dx), width - from[2]),
                  Math.min(Math.max(0, from[1] + dy), height - from[3]),
                  from[2],
                  from[3],
                ]
              : dragSides(from, 'se', dx, dy);
          return keepCrop([
            box[0],
            box[1],
            Math.min(box[2], width - box[0]),
            Math.min(box[3], height - box[1]),
          ]);
        }
        if (picked === null || !pickedMark) return;
        let next: Mark;
        if (action.kind === 'move')
          next = movedOn(pickedMark, dx, dy, width, height, measure);
        else {
          const grip = gripOf(pickedMark.kind);
          const by = dx !== 0 ? dx : -dy;
          next =
            grip === 'ends'
              ? resizeMark(pickedMark, 'to', dx, dy, measure)
              : grip === 'corners'
                ? resizeMark(pickedMark, 'se', by, by, measure)
                : resizeMark(pickedMark, 'se', dx, dy, measure);
        }
        const [x, y, w, h] = frameOf(next, measure);
        commit(
          changeMark(state, picked, next),
          undefined,
          action.kind === 'move'
            ? `${Math.round(x)} across, ${Math.round(y)} down`
            : `${Math.round(w)} by ${Math.round(h)} pixels`,
        );
        return;
      }
      case 'place': {
        if (tool === 'select' || cropping) return say(toolHelp(tool));
        const { at, seen } = inView();
        if (tool === 'text') {
          setTyping({ at, id: null, text: '', colour, size: look.text });
          return;
        }
        const made = markAtPoint(
          tool,
          at,
          look,
          nextStep(state),
          spanFor(seen),
        );
        if (made) add(made);
        return;
      }
      case 'edit':
        if (pickedMark?.kind === 'text' && picked !== null)
          editText(picked, pickedMark);
        return;
      case 'escape':
        if (picked !== null) {
          setPicked(null);
          return say('Nothing picked');
        }
        if (cropping) chooseTool('select');
        return;
      case 'zoom':
        return zoomTo(action.by === 0 ? null : zoomStep(zoom, action.by));
      case 'actualSize':
        return zoomTo(1);
    }
  };

  const deletePicked = () => {
    if (!state || picked === null || !pickedMark) return;
    commit(removeMark(state, picked), undefined, done(pickedMark, 'deleted'));
    setPicked(null);
  };

  const toggleBackdrop = () => {
    if (!state) return;
    if (!backdrop) {
      if (commit(state, DEFAULT_BACKDROP, 'Backdrop added'))
        setBackdropOpen(true);
      return;
    }
    setBackdropOpen((open) => !open);
  };

  // What is shown.

  if (!picture) {
    return (
      <div
        role="status"
        className="grid aspect-video place-items-center rounded-2xl bg-group px-6 text-center text-[13px] text-ink-soft"
      >
        {failed ? (
          failed
        ) : (
          <LoaderCircle
            size={20}
            className="animate-spin"
            aria-label="Getting the picture ready"
          />
        )}
      </div>
    );
  }

  const hidden = draft?.id ?? typing?.id ?? null;
  const shownMarks = marks
    .filter(({ id }) => id !== hidden)
    .map(({ mark }) => mark);
  const styleKind = pickedMark?.kind ?? tool;
  const blurry = styleKind === 'blur';
  const styled =
    !locked && !blurry && styleKind !== 'select' && styleKind !== 'crop';
  const styleColour = styleKind === 'cover' ? cover : colour;
  const shownColour =
    pickedMark && 'colour' in pickedMark ? pickedMark.colour : styleColour;
  const cropShown = cropDraft ?? crop ?? ([0, 0, width, height] as Box);
  const allMarks = marks.map(({ mark }) => mark);
  const tooLarge = !!shownBackdrop && !sheet;

  const picturePart = (
    <div
      ref={area}
      onPointerDown={onPointerDown}
      className={`relative size-full touch-none overflow-hidden select-none ${cropping ? 'cursor-crosshair' : tool === 'select' ? 'cursor-default' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair'}`}
    >
      <div
        className="absolute"
        style={{
          left: -region[0] * zoom,
          top: -region[1] * zoom,
          width: width * zoom,
          height: height * zoom,
        }}
      >
        <img
          src={picture.url}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full max-w-none"
        />
        <MarkLayers
          marks={shownMarks}
          width={width}
          height={height}
          zoom={zoom}
          measure={measure}
          image={image}
        />
        {draft && (
          <MarkLayers
            marks={[draft.mark]}
            width={width}
            height={height}
            zoom={zoom}
            measure={measure}
            image={image}
          />
        )}
        {!locked &&
          !cropping &&
          !typing &&
          (draft?.id != null ? draft.mark : pickedMark) && (
            <Picked
              mark={(draft?.id != null ? draft.mark : pickedMark)!}
              zoom={zoom}
              measure={measure}
              onHandle={startResize}
            />
          )}
        {cropping && !locked && (
          <CropFrame crop={cropShown} zoom={zoom} onHandle={startCrop} />
        )}
        {typing && (
          <TextField
            at={typing.at}
            initial={typing.text}
            colour={typing.colour}
            size={typing.size}
            zoom={zoom}
            onDone={finishTyping}
          />
        )}
      </div>
    </div>
  );

  const pickedIndex = marks.findIndex(({ id }) => id === picked);
  const status = pickedMark
    ? describeMark(
        pickedMark,
        pickedIndex,
        marks.length,
        width,
        height,
        measure,
      )
    : locked
      ? `${marks.length === 1 ? '1 mark' : `${marks.length} marks`}`
      : toolHelp(tool);
  const keptSize = crop ? `${crop[2]} × ${crop[3]} kept` : '';

  return (
    <div className="flex flex-col gap-3">
      <ToolBar
        tool={tool}
        onTool={chooseTool}
        locked={locked}
        canUndo={!!state && canUndo(state)}
        canRedo={!!state && canRedo(state)}
        canDelete={picked !== null}
        onUndo={() => {
          if (!state) return;
          commit(undo(state), undefined, 'Undone');
          setPicked(null);
        }}
        onRedo={() => {
          if (!state) return;
          commit(redo(state), undefined, 'Redone');
          setPicked(null);
        }}
        onDelete={deletePicked}
        zoom={zoom}
        onZoom={(by) => zoomTo(by === 0 ? null : zoomStep(zoom, by))}
        backdropShown={!!backdrop && backdropOpen}
        onBackdrop={toggleBackdrop}
      />
      {/* As tall with nothing in it, so the picture stays where it is as a
          tool is chosen or a mark picked. */}
      <div className="flex min-h-11 items-center justify-center">
        {styled && (
          <StyleBar
            colour={shownColour}
            size={size}
            showSize={styleKind !== 'cover'}
            disabled={locked}
            onColour={pickColour}
            onSize={pickSize}
          />
        )}
        {blurry && !locked && (
          <p role="note" className="px-2 text-center text-[12px] text-ink-soft">
            {BLUR_NOTE}
          </p>
        )}
      </div>
      {backdrop && backdropOpen && (
        <BackdropBar
          backdrop={backdrop}
          disabled={locked}
          onChange={(next) => state && commit(state, next)}
          onRemove={() => {
            if (state && commit(state, null, 'Backdrop removed'))
              setBackdropOpen(false);
          }}
          note={tooLarge ? TOO_LARGE : ''}
        />
      )}

      {/* The picture: a list of its marks to a screen reader, the one
          picked read out as it is picked. */}
      <div
        ref={stage}
        tabIndex={0}
        role="listbox"
        aria-roledescription="picture"
        aria-label={pictureLabel(width, height, marks.length, tool)}
        aria-activedescendant={
          picked !== null ? `${ids}-mark-${picked}` : undefined
        }
        onKeyDown={onKeyDown}
        className="relative h-[min(68vh,680px)] overflow-auto rounded-2xl bg-group outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <div className="flex min-h-full w-max min-w-full items-center justify-center p-6">
          {sheet ? (
            <BackdropFrame view={sheet}>{picturePart}</BackdropFrame>
          ) : (
            <div
              className="relative shrink-0 bg-canvas shadow-card"
              style={{ width: region[2] * zoom, height: region[3] * zoom }}
            >
              {picturePart}
            </div>
          )}
        </div>
        <div className="sr-only">
          {marks.map(({ id, mark }, index) => (
            <div
              key={id}
              id={`${ids}-mark-${id}`}
              role="option"
              aria-selected={id === picked}
            >
              {describeMark(mark, index, marks.length, width, height, measure)}
            </div>
          ))}
        </div>
      </div>

      {/* What is picked or what the tool does, and the picture's size. */}
      <div className="flex items-center justify-between gap-4 rounded-2xl bg-canvas px-4 py-1.5 text-[12px] shadow-card">
        <span className="min-w-0 truncate text-ink-soft" title={status}>
          {status}
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="font-medium text-ink">
            {width} × {height}
          </span>
          {keptSize && <span className="text-ink-soft"> ({keptSize})</span>}
        </span>
      </div>
      {replacesPixels(allMarks) && (
        <p className="px-2 text-center text-[12px] text-ink-soft">
          {GONE_FOR_GOOD}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  );
}
