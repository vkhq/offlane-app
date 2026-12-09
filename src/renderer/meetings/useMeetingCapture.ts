// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';

import { pcm16 } from 'offlane-core/shared/media/wav';
import {
  isMeetingRate,
  type MeetingSource,
} from 'offlane-core/shared/meetings/mix';
import {
  HeldPieces,
  MEETING_CHOICES,
  type MeetingChoice,
  type MeetingDone,
  monoOf,
  needsSystemSound,
  placePiece,
} from '../../shared/meetings';
import { micError, stopTracks, systemSound } from '../toolkit/Recorder';

/** Samples taken from the graph at a time: about a tenth of a second. */
const BUFFER_FRAMES = 4096;

/** How often what each stream holds is sent: a crash loses at most this. */
const SEND_EVERY_MS = 1000;

/** The rate asked for where the Mac's own isn't one a meeting is recorded
 *  at. */
const FALLBACK_RATE = 48_000;

export type CapturePhase = 'idle' | 'starting' | 'recording' | 'saving';

/** One stream as it is taken: its node in the graph, and what it holds. */
type Stream = {
  source: MeetingSource;
  input: MediaStreamAudioSourceNode;
  node: ScriptProcessorNode;
  analyser: AnalyserNode;
  held: HeldPieces;
};

type Live = {
  id: string;
  audio: AudioContext;
  media: MediaStream[];
  streams: Stream[];
  timer: ReturnType<typeof setInterval>;
  frame: number;
  /** The pieces sent so far, in order: finishing waits for them. */
  writes: Promise<void>;
  /** Stopped or thrown away: nothing more is taken or sent. */
  ended: boolean;
};

/** A run's samples as the bytes the core takes, and no more. */
const bytesOf = (samples: Int16Array): ArrayBuffer =>
  samples.buffer.slice(
    samples.byteOffset,
    samples.byteOffset + samples.byteLength,
  ) as ArrayBuffer;

/**
 * Takes a meeting's sound for the core: the microphone and the Mac's own,
 * each a stream of its own in one Web Audio graph. Each stream's pieces are
 * stamped with where they fall on that graph's clock from the moment the
 * meeting began, so the core puts both on one timeline whichever arrives
 * first; what each holds is sent every second, in order. The microphone is
 * taken as it is: no echo cancelling, noise suppression or levelling.
 *
 * Stop ends the meeting and the core keeps it; Discard throws it away.
 * Leaving the window ends it too: main asks the core to keep it (see
 * main/meetings.ts). `meters` are bars, one for each stream, whose width
 * follows its level, drawn without re-rendering the page.
 */
export function useMeetingCapture(started: (id: string) => void) {
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [error, setError] = useState('');
  const [done, setDone] = useState<MeetingDone | null>(null);
  const meters = useRef(new Map<MeetingSource, HTMLSpanElement | null>());
  const live = useRef<Live | null>(null);
  /** A start or an end is under way: a second press, however quick, waits. */
  const busy = useRef(false);
  /** The latest, as a meeting outlasts the render it was started in. */
  const onStarted = useRef(started);
  onStarted.current = started;

  /** Lets go of what it records from, the graph and the meters. */
  const release = (current: Live) => {
    current.ended = true;
    clearInterval(current.timer);
    cancelAnimationFrame(current.frame);
    for (const stream of current.streams) {
      stream.node.onaudioprocess = null;
      try {
        stream.input.disconnect();
        stream.node.disconnect();
      } catch {
        // Already let go of, with its graph.
      }
      const meter = meters.current.get(stream.source);
      if (meter) meter.style.transform = 'scaleX(0)';
    }
    stopTracks(current.media);
    void current.audio.close().catch(() => {});
  };

  /** Sends what each stream holds, after what was sent before it. */
  const send = (current: Live) => {
    for (const stream of current.streams) {
      for (const run of stream.held.take()) {
        current.writes = current.writes.then(() =>
          window.meetings.append(
            current.id,
            stream.source,
            run.at,
            bytesOf(run.samples),
          ),
        );
      }
    }
    // A piece that can't be sent (the disk is full, the meeting was ended
    // elsewhere) ends the meeting there; what was sent is kept.
    current.writes.catch((sendError: unknown) => {
      if (live.current !== current || current.ended) return;
      setError(micError(sendError));
      void stop();
    });
  };

  /** Ends the meeting: the last pieces are sent, and the core keeps it. */
  const stop = async () => {
    const current = live.current;
    if (!current || current.ended) return;
    send(current);
    release(current);
    setPhase('saving');
    await current.writes.catch(() => {});
    try {
      setDone(await window.meetings.finish(current.id));
    } catch (finishError) {
      setError(micError(finishError));
    } finally {
      if (live.current === current) live.current = null;
      setPhase('idle');
    }
  };

  /** Throws the meeting away: its sound and its transcript. */
  const discard = async () => {
    const current = live.current;
    if (!current || current.ended) return;
    release(current);
    setPhase('saving');
    await current.writes.catch(() => {});
    try {
      await window.meetings.discard(current.id);
    } catch (discardError) {
      setError(micError(discardError));
    } finally {
      if (live.current === current) live.current = null;
      setPhase('idle');
    }
  };

  /** Starts a meeting from what `choice` names, on the microphone
   *  `microphone` names, or the Mac's own choice. */
  const start = async (
    choice: MeetingChoice,
    systemReason: string | null | undefined,
    microphone?: string,
  ) => {
    if (live.current || busy.current) return;
    // Known not to work here: said, and nothing is asked of macOS.
    if (needsSystemSound(choice) && systemReason) {
      setError(systemReason);
      return;
    }
    busy.current = true;
    setError('');
    setDone(null);
    setPhase('starting');
    const sources = MEETING_CHOICES[choice].sources;
    const media: MediaStream[] = [];
    const taken = new Map<MeetingSource, MediaStream>();
    let audio: AudioContext | null = null;
    let id: string | null = null;
    try {
      // The Mac's sound first, while the click that asked for it still
      // counts as one: main gives it only at a click.
      if (sources.some((one) => one === 'system')) {
        const system = await systemSound();
        media.push(system);
        taken.set('system', system);
      }
      if (sources.some((one) => one === 'microphone')) {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            ...(microphone && { deviceId: { exact: microphone } }),
          },
        });
        media.push(mic);
        taken.set('microphone', mic);
      }
      audio = new AudioContext();
      if (!isMeetingRate(audio.sampleRate)) {
        void audio.close().catch(() => {});
        audio = new AudioContext({ sampleRate: FALLBACK_RATE });
      }
      const graph = audio;
      const rate = graph.sampleRate;
      const state = await window.meetings.begin(rate, [...taken.keys()]);
      if (state.id === null) throw new Error('The meeting couldn’t start.');
      id = state.id;
      // Everything from here on is the meeting's: the moment it began, on
      // the graph's own clock.
      const origin = graph.currentTime;
      const streams: Stream[] = [...taken].map(([source, stream]) => {
        const input = graph.createMediaStreamSource(stream);
        // Two channels in, so the Mac's stereo sound is heard whole; one
        // voice out, its output left silent and connected only so the
        // graph runs it.
        const node = graph.createScriptProcessor(BUFFER_FRAMES, 2, 1);
        const analyser = graph.createAnalyser();
        analyser.fftSize = 1024;
        input.connect(node);
        input.connect(analyser);
        node.connect(graph.destination);
        const held = new HeldPieces();
        node.onaudioprocess = (event) => {
          const { inputBuffer } = event;
          const channels: Float32Array[] = [];
          for (let at = 0; at < inputBuffer.numberOfChannels; at++) {
            channels.push(inputBuffer.getChannelData(at));
          }
          const mono = monoOf(channels);
          const placed = placePiece(
            event.playbackTime,
            origin,
            rate,
            mono.length,
          );
          if (!placed) return;
          const bytes = pcm16([mono.subarray(placed.skip)]);
          held.push(placed.at, new Int16Array(bytes.buffer));
        };
        return { source, input, node, analyser, held };
      });
      void graph.resume().catch(() => {});
      const current: Live = {
        id,
        audio: graph,
        media,
        streams,
        timer: setInterval(() => send(current), SEND_EVERY_MS),
        frame: 0,
        writes: Promise.resolve(),
        ended: false,
      };
      // Each stream's level: the loudest sample of each frame.
      const samples = new Float32Array(1024);
      const tick = () => {
        for (const stream of streams) {
          stream.analyser.getFloatTimeDomainData(samples);
          let peak = 0;
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
          const meter = meters.current.get(stream.source);
          if (meter) meter.style.transform = `scaleX(${Math.min(1, peak)})`;
        }
        current.frame = requestAnimationFrame(tick);
      };
      current.frame = requestAnimationFrame(tick);
      live.current = current;
      // What it records from going away (the microphone unplugged, macOS
      // ending the Mac's sound) ends the meeting there, kept.
      for (const stream of media) {
        for (const track of stream.getAudioTracks()) {
          track.addEventListener('ended', () => {
            if (live.current === current) void stop();
          });
        }
      }
      onStarted.current(id);
      setPhase('recording');
    } catch (startError) {
      stopTracks(media);
      void audio?.close().catch(() => {});
      // Begun before it failed: nothing of it is kept.
      if (id !== null) void window.meetings.discard(id).catch(() => {});
      setError(micError(startError));
      setPhase('idle');
    } finally {
      busy.current = false;
    }
  };

  // The window going: what it records from is let go of. Main ends the
  // meeting and keeps it.
  useEffect(
    () => () => {
      if (live.current) release(live.current);
    },
    [],
  );

  return { phase, error, done, meters, start, stop, discard };
}
