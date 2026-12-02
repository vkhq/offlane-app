import { useCallback, useEffect, useRef, useState } from 'react';

import type { SavedFile } from '../../shared/types';
import { Mic, Square } from '../components/icons';
import type { RecordInput } from './inputs';
import { leftoverQuestion } from './leftover';
import { smallButton, tile, zone } from './styles';

export type RecordState = 'idle' | 'starting' | 'recording' | 'saving' | 'done';

/** A recording the app didn't finish when it last ran (see `useRecording`). */
type LeftoverRecording = { id: string; when: number };

/** What `useRecording` gives a page. */
export type Recording = ReturnType<typeof useRecording>;

/** The formats asked of MediaRecorder, best first. */
const formats = ['audio/webm;codecs=opus', 'audio/mp4'];

/** Why the microphone couldn't be used, in words a person can act on. */
function micError(error: unknown) {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return navigator.userAgent.includes('Mac')
      ? 'Offlane isn’t allowed to use the microphone. Allow it in System Settings › Privacy & Security › Microphone, then try again.'
      : 'Offlane isn’t allowed to use the microphone.';
  }
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotReadableError') {
    return 'The microphone is in use by another app.';
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Records from the default microphone, as it is: no echo cancelling, noise
 * suppression or volume levelling (Clean Up Audio does that, if wanted).
 * Each second's piece is written to disk by the main process as it comes,
 * so a crash or a closed window keeps the recording; on stop it is
 * finished and `file` is set, and a tool then runs on it like a dropped
 * file. Leaving the page throws away a recording in progress. `meter` is a
 * bar whose width follows the input level, drawn without re-rendering the
 * page.
 *
 * `leftover` is a recording the app didn't finish when it last ran, offered
 * once (see `Recorder`): `keepLeftover` makes it this page's file,
 * `deleteLeftover` throws it away.
 */
export function useRecording() {
  const [state, setState] = useState<RecordState>('idle');
  const [file, setFile] = useState<SavedFile | null>(null);
  const [error, setError] = useState('');
  const [leftover, setLeftover] = useState<LeftoverRecording | null>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const live = useRef<{
    stream: MediaStream;
    recorder: MediaRecorder;
    audio: AudioContext;
    frame: number;
    /** The recording's id in main, which each piece is sent with. */
    id: string;
    /** The pieces sent so far, in order: finishing waits for them. */
    writes: Promise<void>;
    /** Thrown away: pieces still to come are dropped. */
    dropped: boolean;
  } | null>(null);
  /** Asked once for a recording left from before, however often the
   *  recorder is shown. */
  const askedLeftover = useRef(false);
  /** The offer has been answered, Keep or Delete: a second press of
   *  either, however quick, does nothing. */
  const answered = useRef(false);
  /** Moves on at each Start Over and when the page is left: what was on
   *  its way from before (a start, a save) then comes to nothing. */
  const epoch = useRef(0);
  /** A start, or an answer to the offer, is under way: a second press,
   *  however quick, waits. */
  const busy = useRef(false);
  const seconds = useStopwatch(state === 'recording');

  /** Lets go of the microphone and stops the meter. */
  const release = () => {
    const current = live.current;
    if (!current) return;
    live.current = null;
    cancelAnimationFrame(current.frame);
    for (const track of current.stream.getTracks()) track.stop();
    void current.audio.close();
    if (meter.current) meter.current.style.transform = 'scaleX(0)';
  };

  /** Stops a recording in progress and throws it away, on disk too. */
  const drop = () => {
    const current = live.current;
    if (!current) return;
    current.dropped = true;
    current.recorder.onstop = null;
    if (current.recorder.state !== 'inactive') current.recorder.stop();
    release();
    // After the pieces already on their way, so none comes after it.
    void current.writes
      .then(() => window.tools.recording.discard(current.id))
      .catch(() => {});
  };

  // Leaving the page: what was recorded is thrown away.
  useEffect(
    () => () => {
      epoch.current += 1;
      drop();
    },
    [],
  );

  const start = async () => {
    if (state === 'starting' || state === 'recording' || busy.current) return;
    busy.current = true;
    const started = epoch.current;
    setError('');
    setFile(null);
    setState('starting');
    try {
      await begin(started);
    } finally {
      busy.current = false;
    }
  };

  const begin = async (started: number) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const mimeType = formats.find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(stream, {
        ...(mimeType && { mimeType }),
        audioBitsPerSecond: 256_000,
      });
      let id: string;
      try {
        id = await window.tools.recording.begin(
          recorder.mimeType || mimeType || 'audio/webm',
        );
      } catch (beginError) {
        for (const track of stream.getTracks()) track.stop();
        throw beginError;
      }
      // Left, or started over, while the microphone was being asked for:
      // nothing is recorded.
      if (epoch.current !== started) {
        for (const track of stream.getTracks()) track.stop();
        void window.tools.recording.discard(id).catch(() => {});
        return;
      }
      recorder.ondataavailable = (event) => {
        const current = live.current;
        if (event.data.size === 0 || !current || current.dropped) return;
        const piece = event.data;
        current.writes = current.writes.then(async () =>
          window.tools.recording.append(id, await piece.arrayBuffer()),
        );
        // A piece that can't be written (the disk is full) ends the
        // recording there; what was written is kept.
        current.writes.catch((writeError: unknown) => {
          if (live.current !== current || current.dropped) return;
          setError(micError(writeError));
          if (recorder.state !== 'inactive') recorder.stop();
        });
      };
      recorder.onstop = async () => {
        const current = live.current;
        release();
        if (!current) return;
        setState('saving');
        // Every piece written that could be; one that failed has said so.
        await current.writes.catch(() => {});
        try {
          const saved = await window.tools.recording.finish(id);
          if (epoch.current !== started) return;
          setFile(saved);
          setState('done');
        } catch (saveError) {
          if (epoch.current !== started) return;
          setError(micError(saveError));
          setState('idle');
        }
      };

      // The level: the loudest sample of each frame.
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const current = {
        stream,
        recorder,
        audio,
        frame: 0,
        id,
        writes: Promise.resolve(),
        dropped: false,
      };
      const tick = () => {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        if (meter.current) {
          meter.current.style.transform = `scaleX(${Math.min(1, peak)})`;
        }
        current.frame = requestAnimationFrame(tick);
      };
      current.frame = requestAnimationFrame(tick);
      live.current = current;

      // In one-second pieces, each written as it comes, so a long recording
      // isn't held in memory and a crash loses at most the last second.
      recorder.start(1000);
      setState('recording');
    } catch (startError) {
      if (epoch.current !== started) return;
      release();
      setError(micError(startError));
      setState('idle');
    }
  };

  const stop = () => {
    const recorder = live.current?.recorder;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  };

  /** Back to the start, as Start Over does. */
  const reset = () => {
    epoch.current += 1;
    drop();
    setFile(null);
    setError('');
    setState('idle');
  };

  /** Asks main, once, for a recording the app didn't finish last time. */
  const askLeftover = useCallback(() => {
    if (askedLeftover.current) return;
    askedLeftover.current = true;
    window.tools.recording
      .leftover()
      .then(setLeftover)
      .catch(() => {});
  }, []);

  /** Keeps the recording left from before: it becomes this page's file,
   *  as one just recorded would. */
  const keepLeftover = async () => {
    if (!leftover || state !== 'idle' || busy.current || answered.current) {
      return;
    }
    answered.current = true;
    busy.current = true;
    const started = epoch.current;
    setLeftover(null);
    setError('');
    setState('saving');
    try {
      const saved = await window.tools.recording.finish(leftover.id);
      if (epoch.current !== started) return;
      setFile(saved);
      setState('done');
    } catch (keepError) {
      if (epoch.current !== started) return;
      setError(micError(keepError));
      setState('idle');
    } finally {
      busy.current = false;
    }
  };

  /** Throws the recording left from before away. */
  const deleteLeftover = () => {
    if (!leftover || answered.current) return;
    answered.current = true;
    setLeftover(null);
    void window.tools.recording.discard(leftover.id).catch(() => {});
  };

  return {
    state,
    seconds,
    file,
    error,
    meter,
    start,
    stop,
    reset,
    leftover,
    askLeftover,
    keepLeftover,
    deleteLeftover,
  };
}

/** A record button, a running clock and the input level. */
export function Recorder({
  input,
  recording,
  locked = false,
}: {
  input: RecordInput;
  recording: Recording;
  /** Once its recording has been run: no recording again. */
  locked?: boolean;
}) {
  const { state, seconds, meter, leftover } = recording;
  const recordingNow = state === 'recording';
  const busy = state === 'starting' || state === 'saving';
  const offered = leftover !== null && state === 'idle' && !locked;

  // Shown, it asks once whether a recording was left from before.
  const { askLeftover } = recording;
  useEffect(() => {
    if (!locked) askLeftover();
  }, [locked, askLeftover]);

  return (
    <div className={`${zone} border-line`}>
      <span className={tile}>
        <Mic size={18} />
      </span>
      <p className="pt-2 font-medium tabular-nums">
        {state === 'idle'
          ? input.title
          : state === 'starting'
            ? 'Starting…'
            : state === 'saving'
              ? 'Saving…'
              : formatClock(seconds)}
      </p>
      {recordingNow ? (
        <span
          aria-hidden
          className="mt-2 block h-1 w-40 overflow-hidden rounded-full bg-ink/10"
        >
          <span
            ref={meter}
            className="block h-full w-full origin-left scale-x-0 rounded-full bg-brand transition-transform duration-75"
          />
        </span>
      ) : (
        <p className="pt-0.5 text-ink-soft">{input.note}</p>
      )}
      {!locked && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            recordingNow ? recording.stop() : void recording.start()
          }
          className={`${smallButton} mt-2 disabled:opacity-40`}
        >
          {recordingNow ? 'Stop' : state === 'done' ? 'Record Again' : 'Record'}
          {recordingNow ? <Square size={13} /> : <Mic size={15} />}
        </button>
      )}
      {offered && (
        <div className="mt-3 flex flex-col items-center gap-2 border-t border-line pt-3">
          <p role="status">{leftoverQuestion(leftover.when)}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={recording.deleteLeftover}
              className={smallButton}
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => void recording.keepLeftover()}
              className={smallButton}
            >
              Keep
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export const formatClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Seconds since `running` last turned on; holds when it turns off. */
export function useStopwatch(running: boolean) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  return seconds;
}
