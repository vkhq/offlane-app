import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ChevronDown,
  PenLine,
  PlayButton,
  PlayClock,
  Redo2,
  RotateCcw,
  Search,
  styles,
  type ToolEditorProps,
  Undo2,
  useDraft,
  useEditorPlayback,
  useEditorVideo,
  type Loaded,
  toolButton,
  useTabState,
  VideoWaiting,
  WordsWaiting,
} from '../../ui';
import {
  canRedo,
  canUndo,
  findWords,
  FIX_TOO_MANY,
  fixProblem,
  fixWord,
  MAX_FIND,
  MAX_FIXES,
  noEdits,
  redoEdit,
  restoreAll,
  skipAt,
  spansToKeep,
  struckCount,
  undoEdit,
  type WordEdits,
  wordText,
} from 'offlane-core/shared/media/wordEdits';
import { spaced } from 'offlane-core/shared/text/words';
import type { MediaRef } from 'offlane-core/shared/types';
import {
  type Choice,
  chosenRun,
  cutsValue,
  editsFromCuts,
  type FileWords,
  foundWords,
  type Move,
  moveChoice,
  nextFound,
  readAllWords,
  removesOf,
  rowOf,
  rowsInView,
  scrollToRow,
  toggleStruck,
  wordAt,
  wrapRows,
} from '../../../shared/cutWordsPage';
import { ROW_HEIGHT, Transcript, WORD_GAP, WORD_PAD } from './Transcript';

/** What the page keeps of a file while its tab is behind another. */
type Kept = { key: string; loaded: Loaded; edits: WordEdits };

/**
 * Hearings under way, by the file's key: a tab left while its file is
 * heard finds it again when it comes back, as the hearing goes on.
 */
const hearings = new Map<
  string,
  { ticket: string; since: number; words: Promise<FileWords | null> }
>();

/** No edits, the same each time, so what is worked out from them is kept. */
const NO_EDITS = noEdits();

/** A ticket for one call for words (see CutWordsApi). */
const newTicket = () => crypto.randomUUID();

/** Every word of `media`, a page at a time; heard first where `hear`. */
const readWords = (media: MediaRef, hear: boolean, ticket: string) =>
  readAllWords((from) =>
    window.cutWords.words(media, from, hear && from === 0, ticket),
  );

/** Keys that move the choice in the transcript. */
const MOVES: Record<string, Move> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Home: 'rowStart',
  End: 'rowEnd',
};

const field =
  'h-7 min-w-0 rounded-lg bg-field px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

/**
 * Cut by Words' editor: the player, and beside it the transcript, read from
 * the core (kept with the recording, or heard on the Mac once the person
 * presses Hear the Words). Words are chosen by a click, a drag, or Shift
 * with the arrow keys; Delete strikes them out, and again puts them back.
 * Playing skips what is struck out, the word being said is marked, and a
 * click on a word plays from it. Undo and Redo, Find, Correct Word and
 * Restore All work on the edits, which the core's functions make; the
 * page hands the tool the plan they give, and says how much time goes.
 *
 * Keys, in the transcript: the arrows, Home and End move (with Shift, the
 * choice grows); Delete or ⌫ strikes out or puts back; ↵ plays from the
 * word; ⌘A chooses every word. Anywhere in the editor but a field: ⌘Z and
 * ⇧⌘Z undo and redo, ⌘F finds, ⌘G and ⇧⌘G go to the next and previous
 * found.
 */
export function WordsEditor({
  media,
  values,
  onChange,
  locked,
  onUnsaved,
}: ToolEditorProps) {
  const { source, failed, mediaKey } = useEditorVideo(media);
  const { shown, time, duration, playing, toggle, videoProps } =
    useEditorPlayback(mediaKey);
  const player = videoProps.ref;

  // What is kept with the tab for this file, restored as it comes back.
  // A view of the page's, never saved with its session: the words can be
  // many, and the plan the tool is given (Cuts) holds the edits.
  const [kept, setKept] = useTabState<Kept | null>('view:cut-words', null);
  const mine = kept?.key === mediaKey ? kept : null;
  const loaded: Loaded = mine?.loaded ?? { kind: 'reading' };
  const edits = mine?.edits ?? NO_EDITS;
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const keyRef = useRef(mediaKey);
  keyRef.current = mediaKey;
  /** Changes what is kept for the file now shown; one for another file
   *  (an answer come late) is dropped. */
  const update = useCallback(
    (key: string, change: (now: Kept) => Kept) => {
      if (keyRef.current !== key) return;
      setKept((now) =>
        change(
          now?.key === key
            ? now
            : { key, loaded: { kind: 'reading' }, edits: noEdits() },
        ),
      );
    },
    [setKept],
  );
  const setLoaded = (key: string, next: Loaded) =>
    update(key, (now) => ({ ...now, loaded: next }));
  const setEdits = (next: WordEdits) =>
    update(mediaKey, (now) => ({ ...now, edits: next }));

  // The plan the page opened with, from History: what it struck out is
  // shown again once the words are read.
  const opened = useRef(values.cuts);
  /** The words, once read: struck out as the tool's plan says where the
   *  page was saved with one (History). */
  const ready = (key: string, words: FileWords) =>
    update(key, (now) => ({
      ...now,
      loaded: { kind: 'ready', words },
      edits:
        now.edits.struck.length === 0 && now.edits.fixes.size === 0
          ? (editsFromCuts(words.words, opened.current, words.print) ??
            now.edits)
          : now.edits,
    }));

  /** Waits for a hearing under way (or reading) of the file `key`. */
  const follow = (
    key: string,
    words: Promise<FileWords | null>,
    ticket: string,
  ) => {
    words.then(
      (found) => {
        if (found) ready(key, found);
        else setLoaded(key, { kind: 'none' });
      },
      (error: unknown) => {
        // Stopped by Cancel: the page already went back to Hear the Words.
        // Asked of what is kept now, as another tab may have been shown
        // since, and another hearing begun.
        update(key, (now) =>
          now.loaded.kind === 'hearing' && now.loaded.ticket === ticket
            ? {
                ...now,
                loaded: {
                  kind: 'failed',
                  message:
                    error instanceof Error ? error.message : String(error),
                  heard: true,
                },
              }
            : now,
        );
      },
    );
  };

  // The words, as the file is shown: those kept with it or heard already.
  // Never heard only by opening the page: that waits for the person.
  useEffect(() => {
    if (!media) return;
    const key = mediaKey;
    const going = hearings.get(key);
    if (going) {
      setLoaded(key, {
        kind: 'hearing',
        since: going.since,
        ticket: going.ticket,
      });
      follow(key, going.words, going.ticket);
      return;
    }
    if (keptRef.current?.key === key) {
      const was = keptRef.current.loaded;
      if (was.kind === 'ready' || was.kind === 'none') return;
      // The hearing failed while another tab was showing: said here.
      if (was.kind === 'failed' && was.heard) return;
    }
    setLoaded(key, { kind: 'reading' });
    let live = true;
    readWords(media, false, newTicket()).then(
      (found) => {
        if (!live) return;
        if (found) ready(key, found);
        else setLoaded(key, { kind: 'none' });
      },
      (error: unknown) => {
        if (!live) return;
        setLoaded(key, {
          kind: 'failed',
          message: error instanceof Error ? error.message : String(error),
          heard: false,
        });
      },
    );
    return () => {
      live = false;
    };
    // Once per file: a new object for the same file is the same file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey]);

  /** Hear the Words: the file is heard on the Mac, which takes a while. */
  const hear = () => {
    if (!media || hearings.has(mediaKey)) return;
    const key = mediaKey;
    const ticket = newTicket();
    const since = Date.now();
    const words = readWords(media, true, ticket).finally(() => {
      if (hearings.get(key)?.ticket === ticket) hearings.delete(key);
    });
    hearings.set(key, { ticket, since, words });
    setLoaded(key, { kind: 'hearing', since, ticket });
    follow(key, words, ticket);
  };
  /** Cancel: the hearing stops, and Hear the Words is offered again. */
  const cancelHearing = () => {
    const going = hearings.get(mediaKey);
    hearings.delete(mediaKey);
    setLoaded(mediaKey, { kind: 'none' });
    if (going) window.cutWords.stop(going.ticket).catch(() => {});
  };

  // How long the hearing has taken, said as it goes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (loaded.kind !== 'hearing') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [loaded.kind]);

  const fileWords = loaded.kind === 'ready' ? loaded.words : null;
  const words = useMemo(() => fileWords?.words ?? [], [fileWords]);
  const count = words.length;
  const unspaced = fileWords ? !spaced(fileWords.language) : false;
  const length =
    duration ?? (count > 0 ? words.reduce((m, w) => Math.max(m, w.end), 0) : 0);

  // What playing keeps, and what the tool is given.
  const keptSpans = useMemo(
    () => (count > 0 && length > 0 ? spansToKeep(words, edits, length) : []),
    [words, edits, length, count],
  );
  // None until the words and the file's length are known, so a plan made
  // for another file is never left for the tool to run.
  const cuts = useMemo(
    () =>
      fileWords && duration
        ? cutsValue(words, edits, duration, fileWords.print)
        : '',
    [words, edits, duration, fileWords],
  );
  useEffect(() => {
    if (locked) return;
    if (values.cuts !== cuts) onChange({ cuts });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cuts, locked]);

  // Unsaved while there are edits a run hasn't been given: closing the tab
  // or starting over asks first.
  const saved = useRef<string | null>(null);
  useEffect(() => {
    if (locked) saved.current = String(values.cuts ?? '');
  }, [locked, values.cuts]);
  const edited = edits.struck.length > 0 || edits.fixes.size > 0;
  const held = edited && !locked && cuts !== saved.current;
  useEffect(() => {
    onUnsaved?.(held);
  }, [held, onUnsaved]);

  // Laying out: each word's width in the transcript's own font, and the
  // rows they make at its width.
  const grid = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0, font: '' });
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const inner =
        element.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      setBox((was) =>
        was.width === inner &&
        was.height === element.clientHeight &&
        was.font === style.font
          ? was
          : { width: inner, height: element.clientHeight, font: style.font },
      );
    };
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    measure();
    return () => watch.disconnect();
  }, [fileWords]);
  const widths = useMemo(() => {
    if (!box.font || count === 0) return [];
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return [];
    context.font = box.font;
    const known = new Map<string, number>();
    return words.map((_, index) => {
      const text = wordText(words, edits, index);
      let wide = known.get(text);
      if (wide === undefined) {
        wide = context.measureText(text).width + WORD_PAD;
        known.set(text, wide);
      }
      return wide;
    });
    // Words put right change widths; striking out doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, edits.fixes, box.font, count]);
  const starts = useMemo(
    () =>
      box.width > 0
        ? wrapRows(words, widths, box.width, unspaced ? 0 : WORD_GAP)
        : [],
    [words, widths, box.width, unspaced],
  );

  // Only the rows in view are drawn, worked out again as it scrolls.
  const [top, setTop] = useState(0);
  const inView = rowsInView(top, box.height, ROW_HEIGHT, starts.length);
  const onScroll = () => setTop(grid.current?.scrollTop ?? 0);
  /** Scrolls the word at `index` into view. */
  const reveal = (index: number) => {
    const element = grid.current;
    if (!element || starts.length === 0) return;
    const to = scrollToRow(
      element.scrollTop,
      box.height,
      ROW_HEIGHT,
      rowOf(starts, index),
    );
    if (to !== element.scrollTop) {
      element.scrollTop = to;
      setTop(to);
    }
  };

  // The choice, kept to this file's words.
  const [choice, setChoice] = useState<Choice | null>(null);
  useEffect(() => setChoice(null), [mediaKey, count]);
  const choose = (next: Choice | null) => {
    setChoice(next);
    if (next) reveal(next.focus);
  };

  // Playing skips what is struck out, and marks the word being said.
  const keptRef2 = useRef(keptSpans);
  keptRef2.current = keptSpans;
  const struck = edits.struck.length > 0;
  useEffect(() => {
    if (!playing || !struck || !length) return;
    let frame = 0;
    const tick = () => {
      const element = player.current;
      if (!element || element.paused) return;
      const next = skipAt(keptRef2.current, element.currentTime);
      if (next === null) {
        element.pause();
        element.currentTime = length;
        return;
      }
      if (next > element.currentTime + 0.001) element.currentTime = next;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, struck, length, player]);
  const saying = count > 0 ? wordAt(words, time) : null;
  // The word being said stays in view while it plays.
  useEffect(() => {
    if (playing && saying !== null) reveal(saying);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saying, playing]);

  /** Plays from the word at `index`. */
  const playFrom = (index: number) => {
    const element = player.current;
    const word = words[index];
    if (!element || !word || !duration) return;
    element.currentTime = Math.min(word.start, duration);
    void element.play().catch(() => {});
  };

  // Editing.
  const strike = () => {
    if (locked || !choice) return;
    setEdits(toggleStruck(edits, count, choice));
  };
  const undo = () => !locked && setEdits(undoEdit(edits));
  const redo = () => !locked && setEdits(redoEdit(edits));
  const restore = () => !locked && setEdits(restoreAll(edits));

  // Find.
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<number | null>(null);
  const findField = useRef<HTMLInputElement>(null);
  const found = useMemo(
    () =>
      fileWords && query.trim()
        ? findWords(words, edits, query, fileWords.language)
        : [],
    [words, edits, query, fileWords],
  );
  const go = (by: 1 | -1) => {
    const from =
      current !== null && found[current]
        ? found[current].from
        : (choice?.focus ?? -1);
    const at = nextFound(found, from, by);
    if (at === null) return;
    setCurrent(at);
    const run = found[at];
    choose({ anchor: run.from, focus: run.to });
  };

  // Correct Word: the one word chosen, typed as it was said.
  const [fixing, setFixing] = useState<string | null>(null);
  const [fixSaid, setFixSaid] = useState('');
  const run = choice ? chosenRun(choice) : null;
  const one = run && run.from === run.to ? run.from : null;
  /** The word being corrected: another can be chosen meanwhile, which what
   *  is typed isn't for unless the person says so. */
  const fixingOf = useRef<number | null>(null);
  const startFix = () => {
    if (one === null || locked) return;
    fixingOf.current = one;
    setFixSaid('');
    setFixing(wordText(words, edits, one));
  };
  const finishFix = () => {
    if (one === null || fixing === null) return;
    const problem = fixProblem(fixing);
    if (problem) return setFixSaid(problem);
    const next = fixWord(edits, words, one, fixing);
    if (
      next === edits &&
      edits.fixes.size >= MAX_FIXES &&
      !edits.fixes.has(one)
    ) {
      return setFixSaid(FIX_TOO_MANY);
    }
    setEdits(next);
    setFixing(null);
    grid.current?.focus();
  };
  useDraft(
    !locked &&
      one !== null &&
      one === fixingOf.current &&
      fixing !== null &&
      fixing.trim() !== wordText(words, edits, one) &&
      !fixProblem(fixing),
    finishFix,
  );

  // Keys anywhere in the editor but a field: Undo, Redo, Find.
  const onEditorKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const inField = target.closest('input, textarea') !== null;
    const key = event.key.toLowerCase();
    if (key === 'f') {
      event.preventDefault();
      findField.current?.focus();
      findField.current?.select();
    } else if (key === 'g' && found.length > 0) {
      event.preventDefault();
      go(event.shiftKey ? -1 : 1);
    } else if (key === 'z' && !inField) {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    }
  };

  // Keys in the transcript.
  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const move = MOVES[event.key];
    if (move && !event.altKey && !event.ctrlKey) {
      event.preventDefault();
      const whole =
        event.metaKey &&
        (event.key === 'ArrowUp' || event.key === 'Home'
          ? 'first'
          : event.key === 'ArrowDown' || event.key === 'End'
            ? 'last'
            : null);
      choose(moveChoice(choice, whole || move, event.shiftKey, starts, count));
      return;
    }
    if (event.metaKey && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      return choose({ anchor: 0, focus: count - 1 });
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      return strike();
    }
    if (event.key === 'Enter' && choice && !event.metaKey) {
      event.preventDefault();
      playFrom(chosenRun(choice).from);
    }
  };

  // A press chooses a word, a drag a run of them, Shift a run from the
  // choice; a press that doesn't move plays from the word.
  const wordUnder = (x: number, y: number): number | null => {
    const found = document.elementFromPoint(x, y)?.closest('[data-word]');
    const index = Number(found?.getAttribute('data-word'));
    return found && Number.isInteger(index) ? index : null;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const index = wordUnder(event.clientX, event.clientY);
    if (index === null) return;
    event.preventDefault();
    grid.current?.focus();
    if (event.shiftKey && choice) {
      setChoice({ anchor: choice.anchor, focus: index });
      return;
    }
    setChoice({ anchor: index, focus: index });
    const target = event.currentTarget;
    const id = event.pointerId;
    try {
      target.setPointerCapture(id);
    } catch {
      // Without it the moves are still heard while over the transcript.
    }
    let moved = false;
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== id) return;
      const box = target.getBoundingClientRect();
      // Near an edge, the transcript scrolls on to the words past it.
      if (next.clientY < box.top + ROW_HEIGHT / 2) {
        target.scrollTop -= ROW_HEIGHT;
      } else if (next.clientY > box.bottom - ROW_HEIGHT / 2) {
        target.scrollTop += ROW_HEIGHT;
      }
      const over = wordUnder(next.clientX, next.clientY);
      if (over === null) return;
      if (over !== index) moved = true;
      setChoice({ anchor: index, focus: over });
    };
    const end = (last: globalThis.PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      if (!moved && last.type === 'pointerup') playFrom(index);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  const id = useId().replace(/:/g, '');
  const sound = !!source && (duration ? !shown : !source.size);
  const goes = struck ? struckCount(edits) : 0;
  const removes =
    fileWords && length ? removesOf(keptSpans, length) : 'Removes nothing';

  return (
    <div
      onKeyDown={onEditorKey}
      className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-3"
    >
      {/* The player: the video (none for a sound file), and under it the
          play button, where it has played to, and how much time goes. */}
      <div className="flex flex-col gap-3">
        <div
          className={`relative aspect-video overflow-hidden rounded-2xl bg-black ${sound ? 'hidden' : ''}`}
        >
          {source && (
            <video
              {...videoProps}
              src={source.url}
              preload="auto"
              playsInline
              className="size-full object-contain"
            />
          )}
          {!source && <VideoWaiting failed={failed} />}
        </div>
        <div className="rounded-2xl bg-canvas px-3 py-2.5 shadow-card">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center text-[12px] tabular-nums">
            <PlayClock time={time} duration={duration} />
            <PlayButton
              playing={playing}
              disabled={!source || !duration}
              onClick={toggle}
            />
            <span
              role="status"
              className="justify-self-end font-medium text-ink"
            >
              {fileWords ? removes : ''}
            </span>
          </div>
          {sound && failed && (
            <p className="pt-2 text-[12px] text-ink-soft">{failed}</p>
          )}
        </div>
      </div>

      {/* The transcript, with what works on it above. */}
      <div className="flex min-w-0 flex-col gap-2 rounded-2xl bg-canvas p-2.5 shadow-card">
        <div
          role="toolbar"
          aria-label="Edits"
          aria-controls={id}
          className="flex flex-wrap items-center gap-1"
        >
          <button
            type="button"
            onClick={undo}
            disabled={locked || !canUndo(edits)}
            title="Undo (⌘Z)"
            className={toolButton}
          >
            <Undo2 size={12} aria-hidden />
            Undo
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={locked || !canRedo(edits)}
            title="Redo (⇧⌘Z)"
            className={toolButton}
          >
            <Redo2 size={12} aria-hidden />
            Redo
          </button>
          <button
            type="button"
            onClick={startFix}
            disabled={locked || one === null}
            title="Type a misheard word as it was said"
            className={toolButton}
          >
            <PenLine size={12} aria-hidden />
            Correct Word…
          </button>
          <button
            type="button"
            onClick={restore}
            disabled={locked || !struck}
            className={toolButton}
          >
            <RotateCcw size={12} aria-hidden />
            Restore All
          </button>
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <Search size={12} aria-hidden className="shrink-0 text-ink-faint" />
            <input
              ref={findField}
              type="search"
              aria-label="Find in Transcript"
              placeholder="Find"
              value={query}
              maxLength={MAX_FIND}
              disabled={!fileWords}
              onChange={(event) => {
                setQuery(event.target.value);
                setCurrent(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  go(event.shiftKey ? -1 : 1);
                } else if (event.key === 'Escape' && query) {
                  event.preventDefault();
                  setQuery('');
                  setCurrent(null);
                  grid.current?.focus();
                }
              }}
              className={`${field} w-32`}
            />
            <button
              type="button"
              aria-label="Previous Found (⇧⌘G)"
              title="Previous Found (⇧⌘G)"
              onClick={() => go(-1)}
              disabled={found.length === 0}
              className={toolButton}
            >
              <ChevronDown size={12} aria-hidden className="rotate-180" />
            </button>
            <button
              type="button"
              aria-label="Next Found (⌘G)"
              title="Next Found (⌘G)"
              onClick={() => go(1)}
              disabled={found.length === 0}
              className={toolButton}
            >
              <ChevronDown size={12} aria-hidden />
            </button>
          </div>
        </div>
        <p
          role="status"
          className="min-h-4 px-1 text-[12px] leading-4 text-ink-soft"
        >
          {query.trim()
            ? foundWords(query, found, current)
            : goes > 0
              ? `${goes} ${goes === 1 ? 'word' : 'words'} struck out`
              : ''}
        </p>

        {fixing !== null && one !== null && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              finishFix();
            }}
            className="flex items-center gap-2 px-1"
          >
            <label htmlFor={`${id}-fix`} className="text-[12px] text-ink-soft">
              “{words[one]?.text}” was
            </label>
            <input
              id={`${id}-fix`}
              autoFocus
              value={fixing}
              maxLength={400}
              aria-invalid={fixSaid ? true : undefined}
              aria-describedby={fixSaid ? `${id}-fix-said` : undefined}
              onChange={(event) => {
                setFixing(event.target.value);
                setFixSaid('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setFixing(null);
                  grid.current?.focus();
                }
              }}
              className={`${field} flex-1`}
            />
            <button type="submit" className={styles.goButton}>
              Correct
            </button>
            {fixSaid && (
              <span
                id={`${id}-fix-said`}
                role="alert"
                className="text-[12px] text-ink-soft"
              >
                {fixSaid}
              </span>
            )}
          </form>
        )}

        {fileWords ? (
          <Transcript
            id={id}
            words={words}
            edits={edits}
            starts={starts}
            shown={inView}
            unspaced={unspaced}
            choice={choice}
            saying={saying}
            found={found}
            current={current}
            locked={locked}
            scrollRef={grid}
            onScroll={onScroll}
            onKeyDown={onGridKey}
            onPointerDown={onPointerDown}
          />
        ) : (
          <WordsWaiting
            loaded={loaded}
            now={now}
            onHear={hear}
            onCancel={cancelHearing}
            onTryAgain={() => {
              if (loaded.kind === 'failed' && loaded.heard) hear();
              else if (media) {
                setLoaded(mediaKey, { kind: 'reading' });
                const key = mediaKey;
                readWords(media, false, newTicket()).then(
                  (found) =>
                    found
                      ? ready(key, found)
                      : setLoaded(key, { kind: 'none' }),
                  (error: unknown) =>
                    setLoaded(key, {
                      kind: 'failed',
                      message:
                        error instanceof Error ? error.message : String(error),
                      heard: false,
                    }),
                );
              }
            }}
          />
        )}
        {fileWords && (
          <p className="px-1 text-[11px] leading-4 text-ink-faint">
            Click a word to play from it; drag or ⇧ with the arrows to choose
            more. ⌫ strikes out, and again puts back.
          </p>
        )}
      </div>
    </div>
  );
}
