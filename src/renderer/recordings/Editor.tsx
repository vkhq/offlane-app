// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { LibraryRecording } from 'offlane-core/shared/recordings/library';
import type { MediaRef } from 'offlane-core/shared/types';
import {
  editOffers,
  lengthWords,
  markEnd,
  marksWords,
  markStart,
  momentWords,
  NO_MARKS,
  selectionOf,
  shareOf,
  stepped,
  titleProblem,
  WAVE_PEAKS,
} from '../../shared/recordings';
import { Play } from '../components/icons';
import { Pause } from '../toolkit/playerIcons';
import { goButton, smallButton } from '../toolkit/styles';
import { takePlayFrom } from './moments';
import { Wave } from './Wave';
import { useWave } from './waves';

/** What went wrong, in the words it came with. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A quiet button that can be said to be off and say why. */
const offButton = `${smallButton} aria-disabled:opacity-40`;

/**
 * One recording, opened in the list: its waveform with the playhead, Play,
 * and what can be done with it. Pressing or dragging on the waveform moves
 * the playhead; Mark Start and Mark End set a selection at it, which Trim
 * keeps alone and Cut Out takes away; Split at Playhead makes two. Each
 * edit makes new recordings beside this one, which stays as it was.
 *
 * Keys, on the waveform: Space plays and pauses, ← and → move a second
 * (five with ⇧), Home and End go to either end, I and O mark the start
 * and the end.
 */
export function Editor({
  recording,
  onMade,
  onRenamed,
  onTranscribe,
  search,
  notes,
}: {
  recording: LibraryRecording;
  /** An edit made these, the first of which is shown next. */
  onMade: (made: LibraryRecording[]) => void;
  onRenamed: (recording: LibraryRecording) => void;
  /** Hands it to the tool that writes it down as text. */
  onTranscribe: () => Promise<void>;
  /** Its button for Search Recordings, told how to say how it went. */
  search?: (say: (words: string, bad: boolean) => void) => ReactNode;
  /** Make Notes and the notes, told how to play from a moment. */
  notes?: (playFrom: (at: number) => void) => ReactNode;
}) {
  const sound = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  /** Where it plays from, or why it can't; null while it is readied. */
  const [source, setSource] = useState<
    { url: string } | { problem: string } | null
  >(null);
  const [time, setTime] = useState(0);
  /** Its length as its sound says, once loaded. */
  const [loaded, setLoaded] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [marks, setMarks] = useState(NO_MARKS);
  /** What is being done ("Trimming…"), while it is. */
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ words: string; bad: boolean } | null>(
    null,
  );
  /** The name being typed, while it is renamed. */
  const [naming, setNaming] = useState<string | null>(null);
  const peaks = useWave(recording, true);
  /** Where it starts playing once it is readied: a moment Search
   *  Recordings found what was said at, if it was opened for one. */
  const startAt = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const length = recording.duration ?? (loaded || null);
  const chosen = selectionOf(marks);
  const offers = editOffers(recording.duration, time, marks);

  // Readied to play as it opens, so the playhead can be moved at once. The
  // page is given a token and a URL for it, never where it is.
  useEffect(() => {
    let live = true;
    let ref: MediaRef | null = null;
    setSource(null);
    window.recordings
      .file(recording.id)
      .then((file) => {
        ref = { source: 'file', token: file.token };
        return window.media.play(ref);
      })
      .then(
        (found) => live && setSource({ url: found.url }),
        (error: unknown) => live && setSource({ problem: wordsOf(error) }),
      );
    return () => {
      live = false;
      if (ref) void window.media.cancelPlay(ref).catch(() => {});
    };
    // Renamed, it is another file to play.
  }, [recording.id, recording.title, recording.modified]);

  // Opened from Search Recordings: the moment is taken once, and played
  // from as soon as the sound is readied, or at once if it already is.
  useEffect(() => {
    const at = takePlayFrom({ recording: recording.id });
    if (at === null) return;
    box.current?.scrollIntoView({ block: 'center' });
    const s = sound.current;
    if (s && s.readyState >= HTMLMediaElement.HAVE_METADATA) {
      s.currentTime = Math.min(at, s.duration || at);
      setTime(s.currentTime);
      void s.play().catch(() => {});
    } else {
      startAt.current = at;
    }
  }, [recording.id]);

  const seek = (at: number) => {
    const to = stepped(at, 0, length ?? 0);
    if (sound.current) sound.current.currentTime = to;
    setTime(to);
  };

  /** Plays from a moment a point of the notes was said at. */
  const playFrom = (at: number) => {
    seek(at);
    void sound.current?.play().catch(() => {});
  };

  const toggle = () => {
    const s = sound.current;
    if (!s) return;
    if (s.paused || s.ended) void s.play().catch(() => {});
    else s.pause();
  };

  /** Where along the waveform the pointer is, in seconds. */
  const at = (event: ReactPointerEvent) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return 0;
    const share = (event.clientX - box.left) / box.width;
    return Math.min(1, Math.max(0, share)) * (length ?? 0);
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const by = event.shiftKey ? 5 : 1;
    switch (event.key) {
      case ' ':
        toggle();
        break;
      case 'ArrowLeft':
        seek(time - by);
        break;
      case 'ArrowRight':
        seek(time + by);
        break;
      case 'Home':
        seek(0);
        break;
      case 'End':
        seek(length ?? 0);
        break;
      case 'i':
      case 'I':
        setMarks(markStart(marks, time));
        break;
      case 'o':
      case 'O':
        setMarks(markEnd(marks, time));
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  /** Makes an edit, one at a time, saying how it went. */
  const edit = async (
    doing: string,
    problem: string | null,
    make: () => Promise<LibraryRecording[]>,
  ) => {
    if (busy) return;
    if (problem) return setNote({ words: problem, bad: true });
    sound.current?.pause();
    setBusy(doing);
    setNote(null);
    try {
      onMade(await make());
    } catch (error) {
      setNote({ words: wordsOf(error), bad: true });
    } finally {
      setBusy('');
    }
  };

  const rename = async () => {
    if (naming === null || busy) return;
    if (naming.trim() === recording.title) return setNaming(null);
    const problem = titleProblem(naming);
    if (problem) return setNote({ words: problem, bad: true });
    setBusy('Renaming…');
    setNote(null);
    try {
      onRenamed(await window.recordings.rename(recording.id, naming));
      setNaming(null);
    } catch (error) {
      setNote({ words: wordsOf(error), bad: true });
    } finally {
      setBusy('');
    }
  };

  const transcribe = async () => {
    if (busy) return;
    setBusy('Opening Transcribe…');
    setNote(null);
    try {
      await onTranscribe();
    } catch (error) {
      setNote({ words: wordsOf(error), bad: true });
    } finally {
      setBusy('');
    }
  };

  const ready = source !== null && 'url' in source;

  return (
    <div
      ref={box}
      role="group"
      aria-label={`${recording.title}, recording`}
      className="flex flex-col gap-3 border-t border-line px-4 pt-3 pb-4"
    >
      {ready && (
        <audio
          ref={sound}
          src={source.url}
          preload="auto"
          onLoadedMetadata={(event) => {
            const s = event.currentTarget;
            if (Number.isFinite(s.duration)) setLoaded(s.duration);
            // Opened at a moment: it plays from there, once.
            const from = startAt.current;
            if (from !== null) {
              startAt.current = null;
              s.currentTime = Number.isFinite(s.duration)
                ? Math.min(from, s.duration)
                : from;
              setTime(s.currentTime);
              void s.play().catch(() => {});
            }
          }}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() =>
            setSource({ problem: 'This recording can’t be played.' })
          }
        />
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
          aria-disabled={!ready}
          onClick={toggle}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-canvas aria-disabled:opacity-40"
        >
          {playing ? (
            <Pause size={16} />
          ) : (
            <Play size={16} filled className="translate-x-px" />
          )}
        </button>
        <div
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuemax={Math.round(length ?? 0)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${momentWords(time)} of ${lengthWords(length)}`}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            seek(at(event));
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              seek(at(event));
            }
          }}
          className="h-16 min-w-0 flex-1 rounded-lg bg-group outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Wave
            peaks={peaks}
            bars={WAVE_PEAKS}
            played={shareOf(time, length)}
            selection={
              chosen && {
                from: shareOf(chosen.from, length),
                to: shareOf(chosen.to, length),
              }
            }
            playhead
            className="size-full"
          />
        </div>
        <span className="min-w-[5.5rem] shrink-0 text-right text-[12px] font-medium text-ink-soft tabular-nums">
          {momentWords(time)} / {lengthWords(length)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          title="Mark Start (I)"
          onClick={() => setMarks(markStart(marks, time))}
          className={smallButton}
        >
          Mark Start
        </button>
        <button
          type="button"
          title="Mark End (O)"
          onClick={() => setMarks(markEnd(marks, time))}
          className={smallButton}
        >
          Mark End
        </button>
        {(marks.start !== null || marks.end !== null) && (
          <button
            type="button"
            onClick={() => setMarks(NO_MARKS)}
            className={smallButton}
          >
            Clear Selection
          </button>
        )}
        <span className="px-2 text-[12px] text-ink-soft tabular-nums">
          {marksWords(marks)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <EditButton
          why={offers.trim}
          busy={busy !== ''}
          onClick={() =>
            void edit('Trimming…', offers.trim, () =>
              window.recordings.trim(
                recording.id,
                chosen?.from ?? 0,
                chosen?.to ?? 0,
              ),
            )
          }
        >
          Trim
        </EditButton>
        <EditButton
          why={offers.cutOut}
          busy={busy !== ''}
          onClick={() =>
            void edit('Cutting Out…', offers.cutOut, () =>
              window.recordings.cutOut(
                recording.id,
                chosen?.from ?? 0,
                chosen?.to ?? 0,
              ),
            )
          }
        >
          Cut Out
        </EditButton>
        <EditButton
          why={offers.split}
          busy={busy !== ''}
          onClick={() =>
            void edit('Splitting…', offers.split, () =>
              window.recordings.split(recording.id, time),
            )
          }
        >
          Split at Playhead
        </EditButton>
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <button
          type="button"
          onClick={() => {
            setNote(null);
            setNaming(naming === null ? recording.title : null);
          }}
          aria-expanded={naming !== null}
          className={smallButton}
        >
          Rename
        </button>
        <button
          type="button"
          onClick={() => void transcribe()}
          className={smallButton}
        >
          Transcribe
        </button>
        {search?.((words, bad) => setNote({ words, bad }))}
      </div>

      {naming !== null && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void rename();
          }}
          className="flex items-center gap-2"
        >
          <input
            autoFocus
            aria-label="Name"
            value={naming}
            onChange={(event) => setNaming(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setNaming(null);
              }
            }}
            className="h-7 min-w-0 flex-1 rounded-lg bg-field px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
          <button type="submit" className={goButton}>
            Rename ↵
          </button>
          <button
            type="button"
            onClick={() => setNaming(null)}
            className={smallButton}
          >
            Cancel
          </button>
        </form>
      )}

      {busy ? (
        <p role="status" className="text-[12px] text-ink-soft">
          {busy}
        </p>
      ) : note ? (
        <p
          role={note.bad ? 'alert' : 'status'}
          className="text-[12px] text-ink-soft"
        >
          {note.words}
        </p>
      ) : source && 'problem' in source ? (
        <p role="alert" className="text-[12px] text-ink-soft">
          {source.problem}
        </p>
      ) : null}

      {notes?.(playFrom)}
    </div>
  );
}

/** An edit's button: said to be off, with why, where it can't be made;
 *  pressed then, it says why below, rather than doing nothing. */
function EditButton({
  why,
  busy,
  onClick,
  children,
}: {
  why: string | null;
  busy: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-disabled={why !== null || busy}
      title={why ?? undefined}
      onClick={onClick}
      className={offButton}
    >
      {children}
    </button>
  );
}
