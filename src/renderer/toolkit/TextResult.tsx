import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import {
  type Cue,
  type OutputText,
  cueClock,
  isTimed,
  madeOnThisMac,
  parseCues,
  shownCues,
  shownPart,
  wordsOf,
} from '../../shared/textResult';
import type { ResultRef } from '../../shared/results';
import type { ToolJob } from '../../shared/tools';
import { Ellipsis } from '../components/icons';
import { revealLabel } from './ResultCard';
import { copyKey, dragProps } from './resultOut';

/**
 * A text tool's result card, which shows the text itself: its name and
 * details (with What's Next? under them among several results) and its
 * menu; then the text in a box that scrolls, the first few thousand
 * characters with a fade and Show All past them; then Copy, Open and Show
 * in Finder; and under them a line saying where it was made.
 *
 * A transcript (SRT or VTT) shows each line with its time on the left;
 * given `onSeek`, pressing a time plays the source from there in the
 * card's `player`, and Copy copies the words without the times. Given
 * `original`, the text is shown beside it (Original ⇄ Translation), one
 * above the other in a narrow window.
 *
 * The box takes focus, so the arrow keys and Page Up and Down scroll it.
 */
export function TextResult({
  title,
  details,
  text,
  original,
  problem,
  made,
  player,
  onSeek,
  onOpen,
  onReveal,
  onMenu,
  next,
  result,
}: {
  title: string;
  /** What it is: SRT · 12 KB · the tool's note. */
  details: string;
  /** Its text; null while it is read. */
  text: OutputText | null;
  /** The text it was made from, shown beside it: a translation's. */
  original?: OutputText | null;
  /** Why its text can't be shown, in place of the text. */
  problem?: string;
  /** Where it was made: "Transcribed on this Mac" (see madeOnThisMac). */
  made?: string | null;
  /** The source's player, for a transcript: above the text. */
  player?: ReactNode;
  /** Plays the source from `seconds` in, from a transcript's times. */
  onSeek?: (seconds: number) => void;
  onOpen?: () => void;
  onReveal?: () => void;
  /** Opens its menu; no menu without it. */
  onMenu?: () => void;
  /** What's Next? for it, when it is one of several. */
  next?: ReactNode;
  /** The result it is: its name drags out, and ⌘C copies the file. */
  result?: ResultRef;
}) {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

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
      .then(() => {
        setCopied(true);
        clearTimeout(copiedTimer.current);
        copiedTimer.current = setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => setCopied(false));
  };

  return (
    <div
      role="group"
      aria-label={`${title}, text`}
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
            aria-label="More actions"
            onClick={onMenu}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink-soft hover:bg-well hover:text-ink"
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
        <TextBox label={title} text={text} cues={cues} onSeek={onSeek} />
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={copy}
          disabled={!text}
          className="inline-flex h-8 cursor-pointer items-center rounded-full bg-ink px-3.5 text-[13px] font-semibold text-canvas hover:opacity-90 disabled:cursor-default disabled:opacity-40"
        >
          Copy
        </button>
        {onOpen && <SoftButton onClick={onOpen}>Open</SoftButton>}
        {onReveal && <SoftButton onClick={onReveal}>{revealLabel}</SoftButton>}
        {/* Said to a screen reader as well as shown. */}
        <span role="status" className="text-[12px] text-ink-soft">
          {copied ? 'Copied' : ''}
        </span>
      </div>

      {made && <p className="text-[12px] text-ink-soft">{made}</p>}
    </div>
  );
}

function SoftButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 cursor-pointer items-center rounded-full bg-well px-3.5 text-[13px] font-semibold text-ink hover:bg-field"
    >
      {children}
    </button>
  );
}

/**
 * The text in a box that scrolls and takes focus: the first part, with a
 * fade and Show All under it when there is more; a timed text as its lines,
 * each with its time.
 */
function TextBox({
  label,
  heading = false,
  text,
  cues,
  onSeek,
}: {
  /** Names the box for a screen reader, and heads it beside another. */
  label: string;
  /** Shows the label over the box, beside another. */
  heading?: boolean;
  text: OutputText;
  /** A timed text's lines, read already; read here if not given. */
  cues?: Cue[] | null;
  onSeek?: (seconds: number) => void;
}) {
  const [all, setAll] = useState(false);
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

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {heading && (
        <span className="text-[12px] font-semibold text-ink-soft">{label}</span>
      )}
      <div className="relative">
        <div
          role="region"
          aria-label={label}
          tabIndex={0}
          className="max-h-80 overflow-y-auto rounded-2xl bg-group px-4 py-3 text-[14px] leading-relaxed select-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid"
        >
          {empty ? (
            <p className="text-ink-soft">No text was found.</p>
          ) : part.cues ? (
            <ol className="flex flex-col gap-1">
              {part.cues.map((cue, index) => (
                <li key={index} className="flex gap-3">
                  {onSeek ? (
                    <button
                      type="button"
                      aria-label={`Play from ${cueClock(cue.start)}`}
                      onClick={() => onSeek(cue.start)}
                      className="-mx-1.5 h-fit min-w-12 shrink-0 cursor-pointer rounded-md px-1.5 text-left text-[12px] leading-[1.625rem] font-semibold text-ink-soft tabular-nums hover:bg-well hover:text-ink"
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
          onClick={() => setAll(true)}
          className="cursor-pointer self-start rounded-md text-[13px] font-semibold text-ink underline-offset-2 hover:underline"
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

/** A finished run's text output as its card (see TextResult), read from
 *  main, with the line saying which tool made it here. */
export function RunTextResult({
  job,
  details,
  onMenu,
  next,
}: {
  job: ToolJob;
  details: string;
  onMenu: () => void;
  next: ReactNode;
}) {
  const { text, problem } = useOutputText(job.id);
  const api = window.tools;
  return (
    <TextResult
      title={job.outputs[0]}
      details={details}
      text={text}
      problem={problem}
      made={madeOnThisMac(job.toolId)}
      onOpen={() => void api.open(job.id).catch(() => {})}
      onReveal={() => void api.reveal(job.id).catch(() => {})}
      onMenu={onMenu}
      next={next}
      result={{ source: 'tool', id: job.id }}
    />
  );
}
