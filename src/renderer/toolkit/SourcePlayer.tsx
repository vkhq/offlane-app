import { type RefObject, useEffect, useRef, useState } from 'react';

import { cueClock } from 'offlane-core/shared/textResult';
import { LoaderCircle, Play } from '../components/icons';
import { type PlayerFile, usePlayback } from './PlayerModal';
import { Pause } from './playerIcons';
import { rangeFill } from './rangeFill';

/** A request to play from `at` seconds in; a new `id` each time, so the
 *  same time pressed twice plays from there again. */
export type PlayRequest = { at: number; id: number };

/** The one source sounding now, so starting another pauses it. */
let sounding: HTMLMediaElement | null = null;

/**
 * The file a transcript was made from, as main readies it for the run's
 * card (see tools.playSource): by the run's id, never a path.
 */
export const sourceFile = (jobId: string): PlayerFile => ({
  // As main names it, so its progress reaches this player.
  id: `source-${jobId}`,
  prepare: () => window.tools.playSource(jobId),
  cancel: () => void window.tools.cancelSource(jobId).catch(() => {}),
  onProgress: (cb) => window.tools.onPlaybackProgress(cb),
});

/**
 * The source of a transcript, on its card above the text: Play, a bar to
 * go anywhere in it, and the time; a video's picture above them once it
 * plays. A line's time sends `request`, which plays from there.
 *
 * The file is readied the first time it is played, not when the card
 * shows, so a list of transcripts costs nothing until then. Only one plays
 * at a time. `onTime` hears where it is as it plays (null until it has
 * started), so the card can mark the line being heard.
 */
export function SourcePlayer({
  file,
  request,
  onTime,
}: {
  file: PlayerFile;
  request: PlayRequest | null;
  onTime: (seconds: number | null) => void;
}) {
  /** Asked to play: from then on it is readied and loaded. */
  const [wanted, setWanted] = useState(false);
  const media = useRef<HTMLVideoElement>(null);
  /** Where to start once loaded, if asked before it was. */
  const startAt = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  // The latest, for the effect that runs once per request.
  const heard = useRef(onTime);
  heard.current = onTime;

  // A line's time: there at once if loaded, else once it is.
  useEffect(() => {
    if (!request) return;
    const m = media.current;
    if (m && m.readyState >= 1) {
      m.currentTime = Math.min(request.at, m.duration || request.at);
      setTime(m.currentTime);
      void m.play().catch(() => {});
    } else {
      startAt.current = request.at;
      setWanted(true);
    }
  }, [request]);

  // Gone from the page: no longer the one sounding, and no line heard.
  useEffect(
    () => () => {
      if (sounding === media.current) sounding = null;
      heard.current(null);
    },
    [],
  );

  const toggle = () => {
    const m = media.current;
    if (!m) return setWanted(true);
    if (m.paused || m.ended) void m.play().catch(() => {});
    else m.pause();
  };

  const seek = (seconds: number) => {
    const m = media.current;
    if (!m) return;
    m.currentTime = seconds;
    setTime(seconds);
    heard.current(seconds);
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-group px-3 py-2">
      {wanted && (
        <Loader
          file={file}
          media={media}
          onLoaded={(m) => {
            setDuration(m.duration);
            if (startAt.current !== null) {
              m.currentTime = Math.min(startAt.current, m.duration || 0);
              startAt.current = null;
            }
          }}
          onTime={(seconds) => {
            setTime(seconds);
            heard.current(seconds);
          }}
          onDuration={setDuration}
          onPlaying={setPlaying}
        />
      )}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause' : 'Play'}
          onClick={toggle}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-canvas transition-[scale] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {playing ? (
            <Pause size={14} />
          ) : (
            <Play size={14} filled className="translate-x-px" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step="any"
          value={Math.min(time, duration || 0)}
          disabled={!duration}
          aria-label="Position"
          aria-valuetext={`${cueClock(time)} of ${cueClock(duration)}`}
          onChange={(event) => seek(Number(event.target.value))}
          style={rangeFill(time, 0, duration || 0)}
          className="min-w-0 flex-1 range-brand disabled:opacity-40"
        />
        <span className="min-w-[4.5rem] shrink-0 text-right text-[11px] font-medium text-ink-soft tabular-nums">
          {cueClock(time)} / {duration ? cueClock(duration) : '–:––'}
        </span>
      </div>
    </div>
  );
}

/**
 * Readies the file once it is first wanted, then holds its element, which
 * starts playing at once: a video's picture shows, a sound's doesn't. Says
 * how readying is going, or why it can't play, in place of nothing.
 */
function Loader({
  file,
  media,
  onLoaded,
  onTime,
  onDuration,
  onPlaying,
}: {
  file: PlayerFile;
  media: RefObject<HTMLVideoElement | null>;
  onLoaded: (media: HTMLVideoElement) => void;
  onTime: (seconds: number) => void;
  onDuration: (duration: number) => void;
  onPlaying: (playing: boolean) => void;
}) {
  const [state] = usePlayback(file);
  const [error, setError] = useState('');

  if (state.kind === 'failed' || error) {
    // Main's own reasons are sentences; a refusal ("Forbidden") is put in
    // words here.
    const reason = state.kind === 'failed' ? state.message : '';
    return (
      <p role="status" className="text-[12px] font-medium">
        {error ||
          (/[.!?]$/.test(reason)
            ? reason
            : 'The file it was made from can’t be played here.')}
      </p>
    );
  }
  if (state.kind === 'preparing') {
    return (
      <p
        role="status"
        className="flex items-center gap-1.5 text-[12px] text-ink-soft"
      >
        <LoaderCircle size={13} className="motion-safe:animate-spin" />
        {state.stage === 'transcode' ? 'Converting for playback' : 'Loading'}
        {state.percent !== null && ` · ${Math.floor(state.percent)}%`}
      </p>
    );
  }
  // A <video> plays a sound as well; only a picture is shown.
  const picture = state.source.aspect !== null;
  return (
    <video
      ref={media}
      src={state.url}
      autoPlay
      playsInline
      aria-hidden={!picture}
      className={
        picture
          ? 'max-h-56 w-full rounded-xl bg-black object-contain'
          : 'hidden'
      }
      onLoadedMetadata={(event) => onLoaded(event.currentTarget)}
      onDurationChange={(event) => onDuration(event.currentTarget.duration)}
      onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
      onSeeked={(event) => onTime(event.currentTarget.currentTime)}
      onPlay={(event) => {
        // One at a time: another card's source stops.
        if (sounding && sounding !== event.currentTarget) sounding.pause();
        sounding = event.currentTarget;
        onPlaying(true);
      }}
      onPause={() => onPlaying(false)}
      onEnded={() => onPlaying(false)}
      onError={() => {
        onPlaying(false);
        setError('This file can’t be played in the app.');
      }}
    />
  );
}
