import { useEffect, useRef, useState } from 'react';

import {
  RECORD_WORDS,
  type RecordOptions,
  type RecordTarget,
} from 'offlane-core/shared/capture/recording';
import {
  type RecordAct,
  type RecordingView,
  type RecordScreenState,
  secondsAt,
} from '../../../shared/recordScreen';
import {
  CircleDot,
  FlowNode,
  FlowNotice,
  Play,
  ReasonCard,
  Square,
  Switch,
  type ToolPageProps,
  ToolLayout,
  formatClock,
  styles,
} from '../../ui';

const { smallButton, zone, tile, row, rowLabel } = styles;

/** The three ways to start, as the launcher's commands name them. */
const TARGETS: { target: RecordTarget; title: string }[] = [
  { target: 'area', title: 'Record Area' },
  { target: 'window', title: 'Record Window' },
  { target: 'screen', title: 'Record Screen' },
];

/** The sound and camera choices, in the order they are shown. */
const SOUND: { key: keyof RecordOptions; label: string; note: string }[] = [
  {
    key: 'systemAudio',
    label: 'The Mac’s Sound',
    note: 'What your Mac plays',
  },
  { key: 'microphone', label: 'Microphone', note: 'Your voice' },
  {
    key: 'camera',
    label: 'Camera',
    note: 'You, in a round bubble in a corner',
  },
  {
    key: 'shortcuts',
    label: 'Note Shortcuts',
    note: 'To show them on the recording later',
  },
];

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Seconds recorded, counted on from what main last said while recording. */
function useSeconds(view: RecordingView): number {
  const [now, setNow] = useState(() => Date.now());
  const running = view.state === 'recording';
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);
  return secondsAt(view, now);
}

/**
 * Record Screen: an area, a window or the whole screen, with the Mac's
 * sound, the microphone and the camera as choices. The core records, and a
 * small bar over every app shows the time with Pause and Stop; this page
 * shows the same while it runs. When a recording stops, the core hands it
 * to the launcher with the tools for a video, as for any file. On a Mac
 * older than macOS 15 the page says so in place of its buttons.
 */
function RecordScreenPage({ tool }: ToolPageProps) {
  const [state, setState] = useState<RecordScreenState | null>(null);
  const [notice, setNotice] = useState('');
  /** A start or a stop asked for and not yet answered. */
  const [asking, setAsking] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const stop = window.recordScreen.onChanged((recording) => {
      setState((now) => (now ? { ...now, recording } : now));
      if (recording.state === 'idle' && recording.note) {
        setNotice(recording.note);
      }
    });
    window.recordScreen
      .state()
      .then((answer) => alive.current && setState(answer))
      .catch((error: unknown) => alive.current && setNotice(errorText(error)));
    return () => {
      alive.current = false;
      stop();
    };
  }, []);

  const view: RecordingView = state?.recording ?? { state: 'idle' };
  const seconds = useSeconds(view);

  /** Runs a request, saying what went wrong; one at a time. */
  const ask = async (request: () => Promise<unknown>) => {
    if (asking) return;
    setAsking(true);
    setNotice('');
    try {
      await request();
    } catch (error) {
      if (alive.current) setNotice(errorText(error));
    } finally {
      if (alive.current) setAsking(false);
    }
  };

  const start = (target: RecordTarget) =>
    ask(async () => {
      if (!state) return;
      const recording = await window.recordScreen.start(target, state.sound);
      if (alive.current) setState((now) => (now ? { ...now, recording } : now));
    });
  const act = (what: RecordAct) =>
    ask(async () => {
      const recording = await window.recordScreen.act(what);
      if (alive.current) setState((now) => (now ? { ...now, recording } : now));
    });
  const setSound = (key: keyof RecordOptions, on: boolean) =>
    void window.recordScreen
      .setSound({ [key]: on })
      .then(
        (sound) =>
          alive.current && setState((now) => (now ? { ...now, sound } : now)),
      )
      .catch((error: unknown) => alive.current && setNotice(errorText(error)));

  const taking = view.state === 'recording' || view.state === 'paused';
  const idle = view.state === 'idle';

  return (
    <ToolLayout tool={tool}>
      <FlowNode>
        {state?.unable ? (
          <ReasonCard
            fill
            reason={{
              code: 'macos-too-old',
              words: state.unable,
              action: 'software-update',
            }}
          />
        ) : (
          <div className={`${zone} border-line`}>
            <span className={tile}>
              <CircleDot size={18} />
            </span>
            <p className="pt-2 font-medium tabular-nums">
              {idle
                ? 'Ready to record'
                : view.state === 'starting'
                  ? 'Starting…'
                  : view.state === 'saving'
                    ? 'Saving…'
                    : formatClock(seconds)}
            </p>
            <p role="status" className="pt-0.5 text-ink-soft">
              {view.state === 'starting'
                ? 'Click a window, or drag over the area to record. Esc gives up.'
                : view.state === 'paused'
                  ? 'Paused'
                  : taking && view.low
                    ? 'The disk is nearly full'
                    : taking && view.keysRefused
                      ? RECORD_WORDS.keys
                      : taking
                        ? 'The bar at the top of the screen pauses and stops it too.'
                        : view.state === 'saving'
                          ? ''
                          : 'Offlane’s own windows are left out.'}
            </p>

            {idle && state && (
              <div className="mt-3 flex w-full max-w-72 flex-col border-t border-line pt-2 text-left">
                {SOUND.map(({ key, label, note }) => (
                  <div key={key} className={row}>
                    <div className="min-w-0 flex-1">
                      <p className={rowLabel}>{label}</p>
                      <p className="truncate text-xs text-ink-soft">{note}</p>
                    </div>
                    <Switch
                      label={label}
                      checked={state.sound[key]}
                      onChange={(on) => setSound(key, on)}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="mt-2 flex flex-wrap justify-center gap-1">
              {idle &&
                TARGETS.map(({ target, title }) => (
                  // Said to be off while asking, never made so: pressing
                  // one would otherwise throw the focus out of the page.
                  <button
                    key={target}
                    type="button"
                    aria-disabled={asking || !state}
                    onClick={() => void start(target)}
                    className={`${smallButton} aria-disabled:opacity-40`}
                  >
                    {title}
                  </button>
                ))}
              {view.state === 'starting' && (
                <button
                  type="button"
                  onClick={() =>
                    void window.recordScreen
                      .cancel()
                      .catch((error: unknown) => setNotice(errorText(error)))
                  }
                  className={smallButton}
                >
                  Cancel
                </button>
              )}
              {taking && (
                <>
                  <button
                    type="button"
                    aria-disabled={asking}
                    onClick={() =>
                      void act(view.state === 'paused' ? 'resume' : 'pause')
                    }
                    className={`${smallButton} aria-disabled:opacity-40`}
                  >
                    {view.state === 'paused' ? 'Resume' : 'Pause'}
                    {view.state === 'paused' && <Play size={13} filled />}
                  </button>
                  <button
                    type="button"
                    aria-disabled={asking}
                    onClick={() => void act('stop')}
                    className={`${smallButton} aria-disabled:opacity-40`}
                  >
                    Stop
                    <Square size={13} />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        <FlowNotice>{notice}</FlowNotice>
      </FlowNode>
    </ToolLayout>
  );
}

export default RecordScreenPage;
