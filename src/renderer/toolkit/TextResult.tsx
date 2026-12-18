import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type Cue,
  type OutputText,
  cueAt,
  cueClock,
  isTimed,
  lineAfterKey,
  madeOnThisMac,
  parseCues,
  playsSource,
  shownCues,
  shownPart,
  showsOriginal,
  wordsOf,
} from 'offlane-core/shared/textResult';
import type { ResultRef } from 'offlane-core/shared/results';
import type { ToolJob } from 'offlane-core/shared/tools';
import { savedLine } from '../../shared/savesTo';
import { Ellipsis } from '../components/icons';
import { takePlayFrom } from '../recordings/moments';
import { moreActionsLabel, revealLabel } from './ResultCard';
import { copyKey, dragProps } from './resultOut';
import { type PlayRequest, SourcePlayer, sourceFile } from './SourcePlayer';

/**
 * A text tool's result card, which shows the text itself: its name and
 * details (with What's Next? under them among several results) and its
 * menu; then the text in a box that scrolls, the first few thousand
 * characters with a fade and Show All past them; then Copy, Read Aloud,
 * Open and Show in Finder; and under them a line saying where it was made.
 *
 * A transcript (SRT or VTT) shows each line with its time on the left;
 * given `onSeek`, pressing a time plays the source from there in the
 * card's `player`, and Copy copies the words without the times; the line
 * being heard (`heard`) is marked. Given `original`, the text is shown
 * beside it (Original ⇄ Translation), one above the other in a narrow
 * window.
 *
 * The box takes focus, so the arrow keys and Page Up and Down scroll it. In
 * a transcript that plays, ↓ goes from the box to its lines' times, ↑ and ↓
 * move between them (Home and End to the first and last), and ↵ or Space
 * plays from the one with focus. Only one time is a Tab stop, so Tab leaves
 * the text in one press.
 */
export function TextResult({
  title,
  details,
  text,
  original,
  problem,
  made,
  saved,
  note,
  player,
  onSeek,
  heard,
  onOpen,
  onReveal,
  onReadAloud,
  onMenu,
  next,
  result,
}: {
  title: string;
  /** What it is: SRT · 12 KB. */
  details: string;
  /** Its text; null while it is read. */
  text: OutputText | null;
  /** The text it was made from, shown beside it: a translation's. */
  original?: OutputText | null;
  /** Why its text can't be shown, in place of the text. */
  problem?: string;
  /** Where it was made: "Transcribed on this Mac" (see madeOnThisMac). */
  made?: string | null;
  /** Why it was saved where it was, when not beside its original (see
   *  savedLine): at the foot of the card, and said with it and its Copy. */
  saved?: string | null;
  /** What the tool noted of it, or why it failed, in lines (see cardLines):
   *  at the foot of the card, each a paragraph in full, as a sentence cut
   *  short in the line under its name says only half of it. */
  note?: readonly string[];
  /** The source's player, for a transcript: above the text. */
  player?: ReactNode;
  /** Plays the source from `seconds` in, from a transcript's times. */
  onSeek?: (seconds: number) => void;
  /** Where the source is as it plays, to mark the line being heard; null
   *  before it has started. */
  heard?: number | null;
  onOpen?: () => void;
  onReveal?: () => void;
  /** Has the text read aloud by one of the Mac's voices; what to tell the
   *  person ("Reading the first part"), or null. Rejects with why it can't
   *  be read, such as no voice here for its language. */
  onReadAloud?: () => Promise<string | null>;
  /** Opens its menu; no menu without it. */
  onMenu?: () => void;
  /** What's Next? for it, when it is one of several. */
  next?: ReactNode;
  /** The result it is: its name drags out, and ⌘C copies the file. */
  result?: ResultRef;
}) {
  const savedId = useId();
  const describedBy = saved ? savedId : undefined;
  // What was just done, or why it couldn't be: said for a while beside the
  // buttons, a reason for longer, as it takes longer to read.
  const [said, setSaid] = useState('');
  const saidTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(saidTimer.current), []);
  const say = (words: string, ms = 1500) => {
    setSaid(words);
    clearTimeout(saidTimer.current);
    saidTimer.current = setTimeout(() => setSaid(''), ms);
  };

  // The words a timed text is read for once, not on every render.
  const cues = useMemo(
    () => (text && isTimed(text.kind) ? parseCues(text.text) : null),
    [text],
  );
  const copy = () => {
    if (!text) return;
    const words = cues ? wordsOf(cues) : text.text;
    navigator.clipboard
      .writeText(words)
      .then(() => say('Copied'))
      .catch(() => setSaid(''));
  };
  const readAloud = () => {
    onReadAloud?.()
      .then((note) => {
        if (note) say(note, 4000);
      })
      .catch((error: unknown) =>
        say(
          error instanceof Error && error.message
            ? error.message
            : 'This text can’t be read aloud.',
          8000,
        ),
      );
  };

  return (
    <div
      role="group"
      aria-label={`${title}, text`}
      aria-describedby={describedBy}
      onKeyDown={(event) => copyKey(event, result)}
      className="flex flex-col gap-3 rounded-3xl bg-canvas px-4 py-3 shadow-card"
    >
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            title={title}
            {...dragProps(result)}
            className="truncate text-[14px] font-semibold"
          >
            {title}
          </span>
          <span title={details} className="truncate text-[12px] text-ink-soft">
            {details}
          </span>
          {next}
        </div>
        {onMenu && (
          <button
            type="button"
            aria-label={moreActionsLabel(title)}
            aria-describedby={describedBy}
            // Never where a run's end puts the focus (see RESULT_FOCUS).
            data-result-menu
            onClick={onMenu}
            className="grid size-8 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-well hover:text-ink"
          >
            <Ellipsis size={16} />
          </button>
        )}
      </div>

      {player}

      {problem ? (
        <p className="rounded-2xl bg-group px-4 py-3 text-[13px] text-ink-soft">
          {problem}
        </p>
      ) : !text ? (
        <p
          role="status"
          className="rounded-2xl bg-group px-4 py-3 text-[13px] text-ink-soft"
        >
          Reading the text…
        </p>
      ) : original ? (
        <div className="grid grid-cols-1 gap-3 min-[940px]:grid-cols-2">
          <TextBox label="Original" heading text={original} />
          <TextBox label="Translation" heading text={text} cues={cues} />
        </div>
      ) : (
        <TextBox
          label={title}
          text={text}
          cues={cues}
          onSeek={onSeek}
          heard={heard}
        />
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={copy}
          disabled={!text}
          // Its own action, where a run's end puts the focus.
          data-result-action
          aria-describedby={describedBy}
          className="inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-[13px] font-semibold text-canvas disabled:opacity-40"
        >
          Copy
        </button>
        {onReadAloud && text && (
          <SoftButton onClick={readAloud} describedBy={describedBy}>
            Read Aloud
          </SoftButton>
        )}
        {onOpen && (
          <SoftButton onClick={onOpen} describedBy={describedBy}>
            Open
          </SoftButton>
        )}
        {onReveal && (
          <SoftButton onClick={onReveal} describedBy={describedBy}>
            {revealLabel}
          </SoftButton>
        )}
        {/* Said to a screen reader as well as shown. */}
        <span role="status" className="text-[12px] text-ink-soft">
          {said}
        </span>
      </div>

      {made && <p className="text-[12px] text-ink-soft">{made}</p>}
      {saved && (
        <p id={savedId} className="text-[12px] text-ink-soft">
          {saved}
        </p>
      )}
      {note
        ?.filter((line) => line.trim() !== '')
        .map((line, at) => (
          // A line's place is its key: the same words can come twice.
          <p key={at} className="text-[12px] leading-4 text-ink-soft">
            {line}
          </p>
        ))}
    </div>
  );
}

function SoftButton({
  onClick,
  describedBy,
  children,
}: {
  onClick: () => void;
  /** What describes the result it acts on (see TextResult's `saved`). */
  describedBy?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-describedby={describedBy}
      className="inline-flex h-8 items-center rounded-full bg-well px-3.5 text-[13px] font-semibold text-ink"
    >
      {children}
    </button>
  );
}

/**
 * The text in a box that scrolls and takes focus: the first part, with a
 * fade and Show All under it when there is more; a timed text as its lines,
 * each with its time, which plays from there given `onSeek`.
 */
function TextBox({
  label,
  heading = false,
  text,
  cues,
  onSeek,
  heard = null,
}: {
  /** Names the box for a screen reader, and heads it beside another. */
  label: string;
  /** Shows the label over the box, beside another. */
  heading?: boolean;
  text: OutputText;
  /** A timed text's lines, read already; read here if not given. */
  cues?: Cue[] | null;
  onSeek?: (seconds: number) => void;
  /** Where the source is as it plays (see TextResult). */
  heard?: number | null;
}) {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** The line whose time is the Tab stop: the last one moved to. */
  const [stop, setStop] = useState(0);
  /** Whether the pointer is over the box, when it isn't scrolled for it. */
  const pointer = useRef(false);
  const lines = useMemo(
    () => cues ?? (isTimed(text.kind) ? parseCues(text.text) : null),
    [cues, text],
  );
  const part = useMemo(() => {
    if (lines) {
      const { shown, more } = all
        ? { shown: lines, more: false }
        : shownCues(lines);
      return { cues: shown, words: '', more };
    }
    const { shown, more } = all
      ? { shown: text.text, more: false }
      : shownPart(text.text);
    return { cues: null, words: shown, more };
  }, [all, lines, text]);
  const empty = lines ? lines.length === 0 : !text.text.trim();
  const shown = part.cues ?? [];
  const playing = heard === null ? null : cueAt(shown, heard);

  // The line being heard is kept in view as it plays, by scrolling the box
  // alone (never the page around it), unless the pointer is over the box,
  // where the person may be scrolling it themselves.
  useEffect(() => {
    const at = box.current;
    if (playing === null || !at || pointer.current) return;
    const line = at.querySelectorAll('li')[playing];
    if (!line) return;
    // The box is positioned, so a line's offset is from its top.
    const top = line.offsetTop;
    if (top < at.scrollTop) at.scrollTop = top;
    else if (top + line.offsetHeight > at.scrollTop + at.clientHeight) {
      at.scrollTop = top + line.offsetHeight - at.clientHeight;
    }
  }, [playing]);

  /** Puts the focus on line `index`'s time, which brings it into view. */
  const focusLine = (index: number) => {
    setStop(index);
    box.current
      ?.querySelectorAll<HTMLButtonElement>('li button')
      [index]?.focus();
  };

  // ↑ and ↓ between the times; from the box itself, ↓ to the line being
  // heard, or the first. ↵ and Space are the time's own, as a button's.
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (!onSeek || shown.length === 0) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return;
    }
    const time = (event.target as HTMLElement).closest('li button');
    let to: number | null;
    if (time) {
      const at = Number((time as HTMLElement).dataset.line);
      to = lineAfterKey(at, event.key, shown.length);
    } else if (event.target === box.current && event.key === 'ArrowDown') {
      to = playing ?? Math.min(stop, shown.length - 1);
    } else {
      return;
    }
    if (to === null) return;
    event.preventDefault();
    focusLine(to);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {heading && (
        <span className="text-[12px] font-semibold text-ink-soft">{label}</span>
      )}
      <div className="relative">
        <div
          ref={box}
          role="region"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerEnter={() => (pointer.current = true)}
          onPointerLeave={() => (pointer.current = false)}
          className="relative max-h-80 overflow-y-auto rounded-2xl bg-group px-4 py-3 text-[14px] leading-relaxed select-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid"
        >
          {empty ? (
            <p className="text-ink-soft">No text was found.</p>
          ) : part.cues ? (
            <ol className="flex flex-col gap-1">
              {part.cues.map((cue, index) => (
                <li
                  key={index}
                  aria-current={index === playing ? 'time' : undefined}
                  className={`-mx-2 flex gap-3 rounded-lg px-2 ${
                    index === playing ? 'bg-canvas' : ''
                  }`}
                >
                  {onSeek ? (
                    <button
                      type="button"
                      data-line={index}
                      tabIndex={
                        index === Math.min(stop, shown.length - 1) ? 0 : -1
                      }
                      aria-label={`Play from ${cueClock(cue.start)}`}
                      onClick={() => {
                        setStop(index);
                        onSeek(cue.start);
                      }}
                      className={`-mx-1.5 h-fit min-w-12 shrink-0 rounded-md px-1.5 text-left text-[12px] leading-[1.625rem] font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid ${
                        index === playing ? 'text-ink' : 'text-ink-soft'
                      }`}
                    >
                      {cueClock(cue.start)}
                    </button>
                  ) : (
                    <span className="min-w-9 shrink-0 text-[12px] leading-[1.625rem] font-medium text-ink-soft tabular-nums">
                      {cueClock(cue.start)}
                    </span>
                  )}
                  <p dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap">
                    {cue.text}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p dir="auto" className="break-words whitespace-pre-wrap">
              {part.words}
            </p>
          )}
        </div>
        {part.more && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 rounded-b-2xl bg-linear-to-t from-group to-transparent" />
        )}
      </div>
      {part.more && (
        <button
          type="button"
          onClick={() => {
            setAll(true);
            // The button goes once pressed, so the focus moves to the text
            // it showed rather than falling out of the page.
            box.current?.focus({ preventScroll: true });
          }}
          className="self-start rounded-md text-[13px] font-semibold text-ink underline-offset-2 hover:underline"
        >
          Show All
        </button>
      )}
    </div>
  );
}

/**
 * What a run has made so far, under its card while it runs: a transcript's
 * newest words as they are heard, kept scrolled to the newest. A screen
 * reader isn't read every line as it comes; the box can be focused and
 * read.
 */
export function LiveText({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = box.current;
    if (at) at.scrollTop = at.scrollHeight;
  }, [text]);
  return (
    <div
      ref={box}
      role="region"
      aria-label="Heard so far"
      tabIndex={0}
      className="max-h-40 overflow-y-auto rounded-2xl bg-group px-4 py-3 text-[14px] leading-relaxed text-ink-soft select-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid"
    >
      <p dir="auto" className="break-words whitespace-pre-wrap">
        {text}
      </p>
    </div>
  );
}

/**
 * Reads a finished run's text output for its card, from main, which gives
 * it only to the page that ran it. Says why, in words, when it can't.
 */
export function useOutputText(jobId: string, index = 0) {
  const [text, setText] = useState<OutputText | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    setText(null);
    setProblem('');
    window.tools
      .outputText(jobId, index)
      .then((found) => live && setText(found))
      .catch((error: unknown) => {
        if (!live) return;
        // Main's own reasons are sentences; a refusal ("Forbidden") is
        // put in words here.
        const message = error instanceof Error ? error.message : '';
        setProblem(
          /[.!?]$/.test(message)
            ? message
            : 'This text can’t be shown here. Open it to read it.',
        );
      });
    return () => {
      live = false;
    };
  }, [jobId, index]);
  return { text, problem };
}

/**
 * What a finished run's text was made from, for a tool whose card shows it
 * beside (see showsOriginal); null while it is read, for any other tool,
 * and when it can't be read (gone or changed since), as the card then
 * shows the text alone.
 */
function useOriginalText(job: ToolJob) {
  const [original, setOriginal] = useState<OutputText | null>(null);
  const shows = showsOriginal(job.toolId);
  useEffect(() => {
    let live = true;
    setOriginal(null);
    if (!shows) return;
    window.tools
      .originalText(job.id)
      .then((found) => live && setOriginal(found))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [job.id, shows]);
  return original;
}

/** A finished run's text output as its card (see TextResult), read from
 *  main, with the line saying which tool made it here, and what it was
 *  made from beside it where the tool shows that. A transcript of a file
 *  plays that file from its times, in a player above the text. */
export function RunTextResult({
  job,
  details,
  note,
  onMenu,
  next,
}: {
  job: ToolJob;
  details: string;
  /** Its note in lines (see TextResult's `note`). */
  note?: readonly string[];
  onMenu: () => void;
  next: ReactNode;
}) {
  const { text, problem } = useOutputText(job.id);
  const original = useOriginalText(job);
  const api = window.tools;
  const plays = !!text && isTimed(text.kind) && playsSource(job.toolId);
  const [request, setRequest] = useState<PlayRequest | null>(null);
  const [heard, setHeard] = useState<number | null>(null);
  // Made once per run, so the player readies its file once.
  const file = useMemo(() => sourceFile(job.id), [job.id]);
  // Opened from Search Recordings at a moment: it plays from there, once,
  // as soon as the transcript shows that it plays.
  useEffect(() => {
    if (!plays) return;
    const at = takePlayFrom({ job: job.id });
    if (at !== null) setRequest((last) => ({ at, id: (last?.id ?? 0) + 1 }));
  }, [plays, job.id]);
  // Only where the Mac's voices can be reached; main reads the text itself.
  const reader = window.readAloud;
  return (
    <TextResult
      title={job.outputs[0]}
      details={details}
      text={text}
      original={original}
      problem={problem}
      made={madeOnThisMac(job.toolId)}
      saved={savedLine(job)}
      {...(note && { note })}
      {...(plays && {
        player: (
          <SourcePlayer file={file} request={request} onTime={setHeard} />
        ),
        onSeek: (at: number) =>
          setRequest((last) => ({ at, id: (last?.id ?? 0) + 1 })),
        heard,
      })}
      onOpen={() => void api.open(job.id).catch(() => {})}
      onReveal={() => void api.reveal(job.id).catch(() => {})}
      {...(reader && {
        onReadAloud: () => reader.result(job.id).then(({ note }) => note),
      })}
      onMenu={onMenu}
      next={next}
      result={{ source: 'tool', id: job.id }}
    />
  );
}
