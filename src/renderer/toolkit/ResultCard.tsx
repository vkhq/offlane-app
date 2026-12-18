import { type ReactNode, useId, useState } from 'react';

import { type AppIcon, Ellipsis, Play } from '../components/icons';
import { ProgressBar } from '../components/ProgressBar';
import { GifPlayerModal } from './GifView';
import type { ResultRef } from 'offlane-core/shared/results';
import { type PlayerFile, PlayerModal } from './PlayerModal';
import { copyKey, dragProps } from './resultOut';
import { button } from './styles';

/**
 * What a tool's page knows of one of its results beyond what the core
 * said, shown under its note: a warning, as Convert PDF gives for a scan
 * whose text may not have come through, and a button for what to do about
 * it (Make Searchable PDF).
 */
export type ResultHelp = {
  warning?: string;
  /** Warned of with no line of the page's own, as the core's note says
   *  it already: counted with those warned of all the same. */
  warned?: boolean;
  action?: { label: string; run: () => void };
};

/** What a card's Play plays, in the app's player. */
export type Playable = {
  file: PlayerFile;
  title: string;
  /** A GIF: its bytes, for the GIF player (see GifView), which shows it
   *  in place of the video player. */
  gif?: () => Promise<Uint8Array>;
};

/**
 * One result, the same card for every tool's and every download's: a
 * picture of it flush on the left (its length on it; a play badge on hover
 * when it plays), its name, a line of what it is or how it is going (a
 * progress bar under the name while under way), what to know of it in a
 * sentence when there is something, and its actions: Play once
 * it plays, else the action it has now (Pause, Retry, Cancel), then a menu
 * with the rest. Among several results, What's Next? sits under its line.
 *
 * Tools never draw their own: the results section (see Results.tsx) makes
 * one for each run, so a new tool gets all of this without a line of code.
 */
export function ResultCard({
  thumbnail,
  page = false,
  icon: Icon,
  duration,
  title,
  hint,
  details,
  note,
  saved,
  failed = false,
  help,
  progress,
  play,
  action,
  onMenu,
  next,
  result,
}: {
  /** A picture of it, as a data: URL; its kind's icon until there is one. */
  thumbnail?: string | null;
  /** The picture is a page (a PDF's first): shown whole, upright in the
   *  space, rather than filling it. */
  page?: boolean;
  icon: AppIcon;
  /** Seconds, shown on the picture. */
  duration?: number | null;
  title: string;
  /** The title's tooltip, when it says more than the title (a file name). */
  hint?: string;
  /** What it is (MP4 · 12 MB), or how it is going. */
  details: string;
  /** What the person should know of what was made, in a sentence or two
   *  ("Any fonts the converter doesn’t have are swapped…"): under its
   *  details, in full, as a line cut short would say only half of it.
   *  Several are each a paragraph of their own, so notes on different
   *  things don't read as one sentence. */
  note?: string | readonly string[];
  /** Why it was saved where it was, when not beside its original ("Saved
   *  in your Download Folder: …", see savedLine): under its details, and
   *  said with each of its buttons, so a screen reader hears it with the
   *  result rather than only by reading on past it. */
  saved?: string | null;
  /** The line is an error. */
  failed?: boolean;
  /** What the page knows of it beyond what the core said, under the note:
   *  a warning, and a button for what to do about it (see ResultHelp). */
  help?: ResultHelp;
  /** 0–100 or null while it can't tell, to show a bar; left out for none. */
  progress?: number | null;
  /** Set once it can play in the app. */
  play?: Playable;
  /** Its one action besides Play: Pause, Resume, Retry, Cancel. */
  action?: { label: string; run: () => void; danger?: boolean };
  /** Opens its menu; `play` plays it, for a menu's Play item. */
  onMenu: (play: () => void) => void;
  /** What's Next? for it, when it is one of several. */
  next?: ReactNode;
  /** What it made, once saved: its picture and name drag out, and ⌘C
   *  copies it. */
  result?: ResultRef;
}) {
  const [playing, setPlaying] = useState(false);
  const start = () => setPlaying(true);
  const notes = (typeof note === 'string' ? [note] : (note ?? [])).filter(
    Boolean,
  );
  const savedId = useId();
  const describedBy = saved ? savedId : undefined;

  return (
    <div
      onKeyDown={(event) => copyKey(event, result)}
      className="flex flex-col overflow-hidden rounded-3xl bg-canvas shadow-card"
    >
      <div className="flex items-center gap-4 pr-4">
        {/* Flush with the card's edges; once it plays, pressing it plays it,
          with a play badge on hover. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          disabled={!play && !result}
          onClick={play && start}
          {...dragProps(result)}
          className={`group relative grid aspect-video w-40 shrink-0 place-items-center self-stretch overflow-hidden bg-group text-ink-faint`}
        >
          {thumbnail ? (
            <img
              src={thumbnail}
              alt=""
              draggable={false}
              className={`absolute inset-0 size-full ${page ? 'object-contain py-2' : 'object-cover'}`}
            />
          ) : (
            <Icon size={20} />
          )}
          {duration ? (
            <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] leading-tight font-semibold text-white tabular-nums backdrop-blur-sm">
              {clock(duration)}
            </span>
          ) : null}
          {play && (
            <span className="absolute inset-0 grid place-items-center bg-black/30 text-white opacity-0 transition-opacity group-hover:opacity-100">
              <Play size={22} />
            </span>
          )}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1 py-3">
          <span
            title={hint ?? title}
            {...dragProps(result)}
            className="truncate text-[14px] font-semibold"
          >
            {title}
          </span>
          {progress !== undefined && (
            // Named by its file, so among several bars each is told apart.
            <ProgressBar value={progress} label={title} />
          )}
          <span
            className={`truncate text-[12px] ${failed ? 'text-brand-text' : 'text-ink-soft'}`}
          >
            {details}
          </span>
          {next}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {play ? (
            <button
              type="button"
              aria-label="Play"
              title="Play"
              aria-describedby={describedBy}
              onClick={start}
              className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-canvas"
            >
              <Play size={14} filled className="translate-x-px" />
            </button>
          ) : (
            action && (
              <button
                type="button"
                data-result-action
                aria-describedby={describedBy}
                onClick={action.run}
                className={`inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[13px] font-semibold ${
                  action.danger ? 'text-brand-text' : 'bg-well text-ink'
                }`}
              >
                {action.label}
              </button>
            )
          )}
          <button
            type="button"
            aria-label={moreActionsLabel(title)}
            aria-describedby={describedBy}
            // Never where a run's end puts the focus (see RESULT_FOCUS).
            data-result-menu
            onClick={() => onMenu(start)}
            className="grid size-8 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-well hover:text-ink"
          >
            <Ellipsis size={16} />
          </button>
        </div>
      </div>
      {/* Why it was saved where it was, the note, and the page's help,
          across the card's whole width: a sentence or two reads badly in
          the column beside the picture. */}
      {(saved || notes.length > 0 || help) && (
        <div className="flex flex-col items-start gap-2 border-t border-hairline px-4 py-2.5">
          {saved && (
            // Wraps rather than being cut short: the reason is the point.
            <p id={savedId} className="text-[12px] leading-4 text-ink-soft">
              {saved}
            </p>
          )}
          {notes.map((line, at) => (
            // A line's place is its key: the same words can come twice.
            <p key={at} className="text-[12px] leading-4 text-ink-soft">
              {line}
            </p>
          ))}
          {help && <HelpLines help={help} />}
        </div>
      )}
      {playing && play?.gif && (
        <GifPlayerModal
          load={play.gif}
          title={play.title}
          onClose={() => setPlaying(false)}
        />
      )}
      {playing && play && !play.gif && (
        <PlayerModal
          file={play.file}
          title={play.title}
          onClose={() => setPlaying(false)}
        />
      )}
    </div>
  );
}

/** A result's help (see ResultHelp): its warning, then its button. */
export function HelpLines({ help }: { help: ResultHelp }) {
  return (
    <>
      {help.warning && (
        <p className="text-[12px] leading-4 font-medium text-ink">
          {help.warning}
        </p>
      )}
      {help.action && (
        <button
          type="button"
          onClick={help.action.run}
          // Not where a run's end puts the focus: it is the page's offer,
          // not the result (see RESULT_FOCUS).
          data-result-help
          className={button}
        >
          {help.action.label}
        </button>
      )}
    </>
  );
}

/** A result's menu button's name: its file's too, as among several
 *  results a bare "More actions" doesn't say whose. */
export const moreActionsLabel = (name: string) => `More actions for ${name}`;

/** Seconds as a video's length reads: 0:42, 3:07, 1:02:09. */
export function clock(seconds: number) {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** The menu's label for showing a file where it was saved. */
export const revealLabel = navigator.userAgent.includes('Mac')
  ? 'Show in Finder'
  : 'Show in Folder';
