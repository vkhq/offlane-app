// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { MeetingSource } from 'offlane-core/shared/meetings/mix';
import {
  inOrderSaid,
  meetingTime,
  SPEAKERS,
} from 'offlane-core/shared/meetings/transcript';
import {
  chooseMicrophone,
  type Microphone,
} from 'offlane-core/shared/recordings/library';
import {
  doneWords,
  elapsedWords,
  MEETING_CHOICE_ORDER,
  MEETING_CHOICES,
  type MeetingChoice,
  needsSystemSound,
  stateWords,
} from '../../shared/meetings';
import { type LibraryView, SYSTEM_MICROPHONE } from '../../shared/recordings';
import { ChevronDown, Mic, Square } from '../components/icons';
import { useMicrophones } from '../recordings/useMicrophones';
import { SelectMenu } from '../toolkit/SelectMenu';
import { goButton, smallButton } from '../toolkit/styles';
import {
  MakeNotes,
  RecordingReminderNote,
  useRecordingReminder,
} from './MeetingNotes';
import { useMeetingCapture } from './useMeetingCapture';
import { useTranscript } from './useTranscript';

/** What went wrong, in the words it came with. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A menu's trigger before a meeting: what is chosen, and a chevron. */
const menuTrigger = `${smallButton} aria-expanded:bg-ink/5 aria-expanded:text-ink`;

/** Ticks while `running`, so the clock moves. */
function useNow(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

/**
 * Record Meeting's window: the main window's page on a route of its own.
 * It records the microphone and the Mac's sound together (see
 * useMeetingCapture) and shows the transcript as the core writes it, each
 * line with who said it (Me for the microphone, Others for the Mac's
 * sound) and when. Stop keeps the meeting in the Recordings Library, the
 * transcript as a text file beside it.
 */
export function MeetingWindow() {
  const { state, lines, showMeeting } = useTranscript();
  const capture = useMeetingCapture(showMeeting);
  const { phase, done, meters } = capture;
  const [choice, setChoice] = useState<MeetingChoice>('both');
  const [view, setView] = useState<LibraryView>();
  const [failure, setFailure] = useState('');
  const [discarding, setDiscarding] = useState(false);
  /** Why the Mac's own sound can't be recorded here, null when it can, and
   *  undefined until main has said. */
  const [systemReason, setSystemReason] = useState<string | null>();
  const microphones = useMicrophones(phase);
  /** The core's reminder to tell the others, before the first meeting. */
  const { reminder, seen } = useRecordingReminder();
  const microphone = chooseMicrophone(microphones, view?.microphone ?? null);

  // Asked once: where meetings are kept, and whether the Mac's own sound
  // can be had, for the menu of what to record.
  useEffect(() => {
    let current = true;
    window.recordings.state().then(
      (now) => current && setView(now),
      (error: unknown) => current && setFailure(wordsOf(error)),
    );
    Promise.resolve()
      .then(() => window.tools.recording.systemAudio())
      .then(
        (reason) => {
          if (!current) return;
          setSystemReason(reason);
          // Where it can't be had, the microphone alone is offered first.
          if (reason) setChoice('microphone');
        },
        () => {},
      );
    return () => {
      current = false;
    };
  }, []);

  const chooseFolder = () => {
    setFailure('');
    window.recordings.chooseFolder().then(
      (chosen) => chosen && setView(chosen),
      (error: unknown) => setFailure(wordsOf(error)),
    );
  };

  const pickMicrophone = (id: string) => {
    const picked: Microphone | null =
      microphones.find((each) => each.id === id) ?? null;
    window.recordings
      .setMicrophone(picked)
      .then(setView, (error: unknown) => setFailure(wordsOf(error)));
  };

  const show = (what: 'recording' | 'take') => {
    window.meetings
      .show(what)
      .catch((error: unknown) => setFailure(wordsOf(error)));
  };

  const ours = phase === 'recording';
  const recording = state.recording || ours;
  const now = useNow(recording);
  const elsewhere = (state.recording || state.saving) && phase === 'idle';
  const canStart =
    phase === 'idle' && !elsewhere && view !== undefined && !!view.folder;
  const clock =
    recording && state.started !== null
      ? elapsedWords(now - state.started)
      : null;
  const error = capture.error || failure;

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header className="app-drag flex h-13 shrink-0 items-center gap-3 border-b border-rule pr-4 pl-24">
        <h1 className="text-[13px] font-semibold">Record Meeting</h1>
        {clock && (
          <p className="text-[12px] text-ink-soft tabular-nums">{clock}</p>
        )}
      </header>

      <section className="flex shrink-0 flex-col gap-3 border-b border-rule px-5 py-4 text-[13px]">
        <p role="status" className="text-ink-soft">
          {phase === 'starting'
            ? 'Starting…'
            : elsewhere && !state.saving
              ? 'A meeting is being recorded in another window.'
              : stateWords(state)}
        </p>
        {state.note && <p className="text-ink-soft">{state.note}</p>}

        {ours && (
          <div className="flex flex-col gap-1.5">
            {state.sources.map((source: MeetingSource) => (
              <div key={source} className="flex items-center gap-2">
                <span className="w-12 text-[12px] text-ink-soft">
                  {SPEAKERS[source]}
                </span>
                <span
                  aria-hidden
                  className="block h-1 w-40 overflow-hidden rounded-full bg-ink/10"
                >
                  <span
                    ref={(meter) => {
                      meters.current.set(source, meter);
                    }}
                    className="block h-full w-full origin-left scale-x-0 rounded-full bg-brand transition-transform duration-75 motion-reduce:transition-none"
                  />
                </span>
              </div>
            ))}
          </div>
        )}

        {view !== undefined && !view.folder && !recording && (
          <div className="flex items-center gap-2">
            <p className="text-ink-soft">
              Choose a folder for Recordings first: meetings are kept there.
            </p>
            <button
              type="button"
              onClick={chooseFolder}
              className={smallButton}
            >
              Choose Folder…
            </button>
          </div>
        )}

        {phase === 'idle' && !elsewhere && reminder && (
          <RecordingReminderNote reminder={reminder} onSeen={seen} />
        )}

        {phase === 'idle' && !elsewhere && (
          <div className="flex flex-wrap items-center gap-1">
            <SelectMenu
              label="Record"
              hint={`Record: ${MEETING_CHOICES[choice].label}`}
              value={choice}
              choices={MEETING_CHOICE_ORDER.map((one) =>
                needsSystemSound(one) && systemReason
                  ? [one, MEETING_CHOICES[one].label, systemReason, true]
                  : [one, MEETING_CHOICES[one].label],
              )}
              onChange={(value) => setChoice(value as MeetingChoice)}
              className={menuTrigger}
            >
              <span className="text-ink-soft">Record:</span>
              {MEETING_CHOICES[choice].label}
              <ChevronDown size={12} strokeWidth={2.25} />
            </SelectMenu>
            {choice !== 'system' && (
              <SelectMenu
                label="Microphone"
                hint={`Microphone: ${microphone?.label ?? 'System Default'}`}
                value={microphone?.id ?? SYSTEM_MICROPHONE}
                choices={[
                  [SYSTEM_MICROPHONE, 'System Default'],
                  ...microphones.map(({ id, label }): [string, string] => [
                    id,
                    label,
                  ]),
                ]}
                onChange={pickMicrophone}
                className={menuTrigger}
              >
                <span className="text-ink-soft">Microphone:</span>
                {microphone?.label ?? 'System Default'}
                <ChevronDown size={12} strokeWidth={2.25} />
              </SelectMenu>
            )}
            {/* Said to be off until it can start, never made so: pressing
                it would otherwise throw the focus out of the page. */}
            <button
              type="button"
              aria-disabled={!canStart}
              onClick={() => {
                if (!canStart) return;
                // Shown before this first meeting, the reminder is seen.
                if (reminder) seen();
                setDiscarding(false);
                void capture.start(choice, systemReason, microphone?.id);
              }}
              className={`${goButton} ml-auto aria-disabled:opacity-40`}
            >
              <Mic size={14} />
              Record
            </button>
          </div>
        )}

        {ours && !discarding && (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => setDiscarding(true)}
              className={smallButton}
            >
              Discard…
            </button>
            <button
              type="button"
              onClick={() => void capture.stop()}
              className={goButton}
            >
              <Square size={13} />
              Stop
            </button>
          </div>
        )}

        {ours && discarding && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-end gap-2"
          >
            <p className="mr-auto">
              Discard this meeting? Its recording and transcript are deleted.
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => setDiscarding(false)}
              className={smallButton}
            >
              Keep Recording
            </button>
            <button
              type="button"
              onClick={() => {
                setDiscarding(false);
                void capture.discard();
              }}
              className={smallButton}
            >
              Discard
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-ink-soft">
            {error}
          </p>
        )}

        {done && phase === 'idle' && (
          <div role="status" className="flex flex-wrap items-center gap-2">
            <p className="mr-auto">{doneWords(done)}</p>
            {done.recording && (
              <button
                type="button"
                onClick={() => show('recording')}
                className={smallButton}
              >
                Show in Recordings
              </button>
            )}
            {done.take && (
              <button
                type="button"
                onClick={() => show('take')}
                className={smallButton}
              >
                Open the Take in Convert Audio
              </button>
            )}
          </div>
        )}

        {done?.recording && done.transcriptKept && phase === 'idle' && (
          <div className="max-h-80 overflow-y-auto">
            <MakeNotes
              key={done.recording.id}
              recording={done.recording.id}
              playFrom={(at) => {
                const id = done.recording?.id;
                if (!id) return;
                window.meetingNotes
                  ?.play(id, at)
                  .catch((error: unknown) => setFailure(wordsOf(error)));
              }}
            />
          </div>
        )}
      </section>

      <Transcript lines={lines} />
    </div>
  );
}

/**
 * The lines in the order they were said, kept scrolled to the newest while
 * the person hasn't scrolled up to read.
 */
function Transcript({ lines }: { lines: Parameters<typeof inOrderSaid>[0] }) {
  const scroller = useRef<HTMLDivElement>(null);
  /** Whether the newest line is in view, so new ones keep it there. */
  const atEnd = useRef(true);
  const said = inOrderSaid(lines);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && atEnd.current) box.scrollTop = box.scrollHeight;
  }, [lines]);

  return (
    <div
      ref={scroller}
      onScroll={(event) => {
        const box = event.currentTarget;
        atEnd.current =
          box.scrollHeight - box.scrollTop - box.clientHeight < 24;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-5 py-4"
    >
      {said.length === 0 ? (
        <p className="pt-6 text-center text-[13px] text-ink-faint">
          What is said shows here as it is written down.
        </p>
      ) : (
        <ol
          role="log"
          aria-label="Transcript"
          className="flex flex-col gap-3 text-[13px]"
        >
          {said.map((line) => (
            <li key={line.id} className="flex flex-col gap-0.5">
              <p className="flex items-baseline gap-2 text-[12px] text-ink-soft">
                <span className="font-semibold text-ink">
                  {SPEAKERS[line.source]}
                </span>
                <span className="tabular-nums">{meetingTime(line.start)}</span>
              </p>
              <p className="select-text">{line.text}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
