import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  LoaderCircle,
  PlayButton,
  PlayClock,
  Switch,
  type ToolEditorProps,
  useEditorPlayback,
  useEditorVideo,
  VideoWaiting,
  WaveTrack,
} from '../../ui';
import { maxWaveformPeaks } from 'offlane-core/shared/ipc';
import { clock } from 'offlane-core/shared/tools';
import type { PausesView } from '../../../shared/silences';
import {
  cutAt,
  LatestAsk,
  nearbyJoin,
  pauseValues,
  previewWords,
  problemWords,
  skipFrom,
} from '../../../shared/silencesPage';

/** Peaks the waveform is read in: more than the track has bars at any
 *  width it is drawn, as it isn't zoomed. */
const PEAKS = Math.min(maxWaveformPeaks, 2000);

/** How far Left and Right move the playhead, in seconds; with Shift. */
const STEP = 5;
const SHORT_STEP = 1;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/**
 * Cut Silences' editor, built as Trim's is: the video (none for a sound
 * file), and under it a card with the play button, how much would go
 * ("Removes 1 min 42 s") and the sound's waveform, with what would be cut
 * washed out on it. The core works out the cuts, as its run would make
 * them, and is asked again once the options stop changing; the answer to
 * an older ask is dropped. Playing skips what would be cut, unless Skip
 * Cuts is turned off, so the result can be heard before it is made.
 *
 * Keys: Space plays and pauses. On the playhead, Left and Right move it 5
 * seconds (1 with Shift), Up and Down to just before the next or previous
 * join, Home and End to either end.
 */
export function SilencesEditor({ media, values }: ToolEditorProps) {
  const { source, failed, mediaKey } = useEditorVideo(media);
  const { shown, time, duration, playing, toggle, videoProps } =
    useEditorPlayback(mediaKey);
  const element = videoProps.ref;

  /** The core's answer, and whether a newer one is being asked for. */
  const [view, setView] = useState<PausesView | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const [peaks, setPeaks] = useState<number[] | null>();
  const [skipping, setSkipping] = useState(true);

  const { shortest, leave } = pauseValues(values);
  const settings = { shortest, leave };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const asker = useRef<LatestAsk<typeof settings, PausesView> | null>(null);
  /** The settings last asked with, so the same ones aren't asked twice. */
  const asked = useRef('');

  // A new file is asked about at once; the options' changes, once they
  // rest (below).
  useEffect(() => {
    setView(null);
    setProblem('');
    if (!media) return;
    const ask = new LatestAsk<typeof settings, PausesView>({
      ask: (given) =>
        window.silences.pauses(media, given.shortest, given.leave),
      answer: (next) => {
        setView(next);
        setProblem('');
        setAsking(false);
      },
      fail: (error) => {
        setView(null);
        setProblem(problemWords(error));
        setAsking(false);
      },
    });
    asker.current = ask;
    asked.current = JSON.stringify(settingsRef.current);
    setAsking(true);
    ask.want(settingsRef.current, true);
    return () => {
      ask.stop();
      asker.current = null;
    };
    // Once per file: a new object for the same file is the same file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey]);
  useEffect(() => {
    const key = JSON.stringify(settings);
    if (!asker.current || key === asked.current) return;
    asked.current = key;
    setAsking(true);
    asker.current.want(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortest, leave]);

  // The waveform, once the file can play; the main process keeps it.
  useEffect(() => {
    setPeaks(undefined);
    if (!media || !source) return;
    let live = true;
    window.media
      .waveform(media, PEAKS)
      .then((found) => live && setPeaks(found))
      .catch(() => live && setPeaks(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey, source]);

  const length = duration ?? view?.length ?? 0;
  const cuts = view?.cuts ?? [];

  // Playing skips what would be cut: at each frame of the page, a moment
  // in a cut goes on from its end, and one that runs to the end stops.
  const cutsRef = useRef(cuts);
  cutsRef.current = cuts;
  useEffect(() => {
    if (!playing || !skipping || !length) return;
    let frame = 0;
    const tick = () => {
      const player = element.current;
      if (!player || player.paused) return;
      const next = skipFrom(cutsRef.current, player.currentTime, length);
      if (next === 'end') {
        player.pause();
        player.currentTime = length;
        return;
      }
      if (next !== null) player.currentTime = next;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, skipping, length, element]);

  /** The width the track is drawn at, in px. */
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const box = track.current;
    if (!box) return;
    const watch = new ResizeObserver(() => setWidth(box.clientWidth));
    watch.observe(box);
    setWidth(box.clientWidth);
    return () => watch.disconnect();
  }, []);

  const seek = (seconds: number) => {
    const player = element.current;
    if (!player || !length) return;
    player.currentTime = clamp(seconds, 0, length);
  };
  const timeAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || !box.width) return 0;
    return ((clientX - box.left) / box.width) * length;
  };
  /** Pressing or dragging on the track moves the playhead. */
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !length) return;
    event.preventDefault();
    const target = event.currentTarget;
    const id = event.pointerId;
    try {
      target.setPointerCapture(id);
    } catch {
      // Without it the moves are still heard while over the track.
    }
    seek(timeAt(event.clientX));
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== id) return;
      if ((next.buttons & 1) === 0) return end();
      seek(timeAt(next.clientX));
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (!length || event.metaKey || event.ctrlKey || event.altKey) return;
    const step = event.shiftKey ? SHORT_STEP : STEP;
    let to: number | null = null;
    switch (event.key) {
      case ' ':
        // The playhead is a slider, which the page's Space leaves alone.
        if (!event.repeat) toggle();
        break;
      case 'ArrowLeft':
        to = time - step;
        break;
      case 'ArrowRight':
        to = time + step;
        break;
      case 'ArrowUp':
        to = nearbyJoin(cuts, time, 1);
        break;
      case 'ArrowDown':
        to = nearbyJoin(cuts, time, -1);
        break;
      case 'Home':
        to = 0;
        break;
      case 'End':
        to = length;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (to !== null) seek(to);
  };

  const x = (seconds: number) =>
    length ? (clamp(seconds, 0, length) / length) * width : 0;
  // A sound file has no picture: only the card shows. Until it is known,
  // the player's word on the picture's size is taken.
  const sound = !!source && (duration ? !shown : !source.size);
  const words = view ? previewWords(view) : null;
  const inCut = cutAt(cuts, time) !== null && time < length;

  return (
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

      <div className="rounded-2xl bg-canvas px-3 pt-2.5 pb-3 shadow-card">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center px-1 pb-1.5 text-[12px] tabular-nums">
          <PlayClock time={time} duration={duration} />
          <PlayButton
            playing={playing}
            disabled={!source || !duration}
            onClick={toggle}
          />
          {/* Said as it changes; the last answer stays, dimmed, while a
              newer one is asked for. */}
          <span
            role="status"
            aria-busy={asking}
            className="flex items-center gap-1.5 justify-self-end font-medium text-ink"
          >
            {asking && (
              <LoaderCircle
                size={12}
                aria-hidden
                className="animate-spin text-ink-faint motion-reduce:animate-none"
              />
            )}
            <span className={asking && words ? 'text-ink-soft' : ''}>
              {words ? words.removes : asking ? 'Finding pauses…' : ''}
            </span>
          </span>
        </div>

        <div
          ref={track}
          onPointerDown={drag}
          className="relative h-20 touch-none overflow-hidden rounded-lg bg-group select-none"
        >
          {source && length ? (
            <WaveTrack
              peaks={peaks}
              duration={length}
              width={width}
              scrollLeft={0}
              viewWidth={width}
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center px-6 text-center text-[13px] text-ink-soft">
              {failed || (
                <span className="flex items-center gap-2">
                  <LoaderCircle
                    size={14}
                    className="animate-spin motion-reduce:animate-none"
                  />
                  Getting the sound ready…
                </span>
              )}
            </span>
          )}

          {/* What would be cut, washed out as Trim washes out what it
              cuts. */}
          {length
            ? cuts.map((cut) => (
                <span
                  key={`${cut.start}:${cut.end}`}
                  className={`pointer-events-none absolute inset-y-0 bg-canvas/70 ${asking ? 'opacity-60' : ''}`}
                  style={{
                    left: x(cut.start),
                    width: Math.max(1, x(cut.end) - x(cut.start)),
                  }}
                />
              ))
            : null}

          {/* The playhead. */}
          {length ? (
            <span
              role="slider"
              tabIndex={0}
              aria-label="Playhead"
              aria-valuemin={0}
              aria-valuemax={length}
              aria-valuenow={time}
              aria-valuetext={`${clock(time)}${inCut ? ', in a part that would be cut' : ''}`}
              onKeyDown={onKey}
              className="absolute inset-y-0 -ml-px w-0.5 bg-accent outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              style={{ left: x(time) }}
            />
          ) : null}
        </div>

        <div className="flex min-h-8 items-center justify-between gap-3 px-1 pt-2 text-[12px] text-ink-soft">
          <p className="leading-4">{problem || words?.note || ''}</p>
          <label className="flex shrink-0 items-center gap-2">
            <span aria-hidden>Skip Cuts</span>
            <Switch
              label="Skip Cuts While Playing"
              checked={skipping}
              onChange={setSkipping}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
