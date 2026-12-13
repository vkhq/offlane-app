// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  addedWords,
  headingOf,
  type MeetingNotes,
  type MeetingNotesState,
  makingShare,
  makingWords,
  type NotePoint,
  POINT_KINDS,
  pointTime,
  remindedWords,
} from '../../shared/meetingNotes';
import { Play } from '../components/icons';
import { ProgressBar } from '../components/ProgressBar';
import { goButton, smallButton } from '../toolkit/styles';

/** What went wrong, in the words it came with. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A quiet button that can be said to be off and say why. */
const offButton = `${smallButton} aria-disabled:opacity-40`;

/** How often how far the notes have got is asked, while they are made. */
const POLL_MS = 1000;

/** Notes made while this page is open, by recording, so closing and
 *  opening a recording again shows them without making them twice. The
 *  core keeps a few sets too, but names them only by their own id. */
const madeHere = new Map<string, MeetingNotes>();

/** Forgets every set of notes this page holds: Make Notes was turned off,
 *  and the core forgot them too. */
export const forgetNotes = () => madeHere.clear();

/**
 * Make Notes for one recording of the Recordings Library: the button, how
 * far the notes have got with Cancel while they are made, then the notes.
 * The core writes them with the model on this Mac, and refuses in its own
 * words, shown as they come: while Make Notes is off in Settings, with no
 * engine, no transcript, or notes being made elsewhere. Nothing here asks
 * macOS for anything; only Remind Me can, as the person presses it.
 *
 * Shown only where `window.meetingNotes` exists. `playFrom` plays the
 * recording from a point's moment; `openSettings`, where given, opens
 * Settings on Make Notes' switch.
 */
export function MakeNotes({
  recording,
  playFrom,
  openSettings,
}: {
  recording: string;
  playFrom: (at: number) => void;
  openSettings?: () => void;
}) {
  const api = window.meetingNotes;
  const [state, setState] = useState<MeetingNotesState | null>(null);
  const [notes, setNotes] = useState<MeetingNotes | null>(
    () => madeHere.get(recording) ?? null,
  );
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState('');

  const refresh = useCallback(() => {
    if (!api) return Promise.resolve();
    return api.state().then(setState, () => {});
  }, [api]);

  // Asked again as the window comes forward: Make Notes may have been
  // turned off in Settings, in another window, meanwhile.
  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  useEffect(() => {
    let live = true;
    api?.state().then(
      (fresh) => live && setState(fresh),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api]);

  // While notes are made, here or in another window, how far they have got
  // is asked each second.
  const busy = making || state?.making != null;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  // Turned off, the core forgets every set it made; so does this page.
  const off = state !== null && !state.on;
  useEffect(() => {
    if (!off) return;
    forgetNotes();
    setNotes(null);
  }, [off]);

  if (!api || !state) return null;

  const make = async () => {
    if (making) return;
    setProblem('');
    setMaking(true);
    void refresh();
    try {
      const made = await api.make(recording);
      madeHere.set(recording, made);
      setNotes(made);
    } catch (error) {
      setProblem(wordsOf(error));
    } finally {
      setMaking(false);
      void refresh();
    }
  };

  const cancel = () => {
    api.cancel().catch((error: unknown) => setProblem(wordsOf(error)));
  };

  const elsewhere =
    !making && state.making !== null && state.making.recording !== recording;
  const why = off || !state.engine ? state.problem : null;

  return (
    <div className="flex flex-col gap-3">
      {!notes && !making && (
        <div className="flex flex-wrap items-center gap-1">
          {/* Said to be off where the core said why, never made so: pressed,
              it says why below rather than doing nothing. */}
          <button
            type="button"
            aria-disabled={why !== null || elsewhere}
            title={why ?? undefined}
            onClick={() => {
              if (why !== null) return setProblem(why);
              void make();
            }}
            className={offButton}
          >
            Make Notes
          </button>
          {off && openSettings && (
            <button
              type="button"
              onClick={openSettings}
              className={smallButton}
            >
              Turn On in Settings…
            </button>
          )}
          {elsewhere && (
            <p role="status" className="px-2 text-[12px] text-ink-soft">
              {makingWords(state.making)}
            </p>
          )}
        </div>
      )}

      {making && (
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p role="status" className="text-[12px] text-ink-soft">
              {makingWords(state.making)}
            </p>
            <ProgressBar
              label="Making notes"
              value={Math.round(makingShare(state.making) * 100)}
            />
          </div>
          <button type="button" onClick={cancel} className={smallButton}>
            Cancel
          </button>
        </div>
      )}

      {problem && (
        <p role="alert" className="text-[12px] text-ink-soft">
          {problem}
        </p>
      )}

      {notes && (
        <NotesView
          notes={notes}
          playFrom={playFrom}
          onMakeAgain={() => {
            madeHere.delete(recording);
            setNotes(null);
            void make();
          }}
        />
      )}
    </div>
  );
}

/**
 * The notes: Summary, Decisions and To Do, each point with the moment it
 * was said, which plays the recording from there, and Remind Me. Above
 * them, the core's words that a model made them and can be wrong, kept in
 * view as the notes scroll, with Copy as Markdown, Open in Pad and Add to
 * Today's Note.
 */
export function NotesView({
  notes,
  playFrom,
  onMakeAgain,
}: {
  notes: MeetingNotes;
  playFrom: (at: number) => void;
  onMakeAgain?: () => void;
}) {
  const api = window.meetingNotes;
  const [said, setSaid] = useState<{ words: string; bad: boolean } | null>(
    null,
  );
  /** What is being done, so a second press waits for it. */
  const [doing, setDoing] = useState(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const run = async (work: () => Promise<string>) => {
    if (doing) return;
    setDoing(true);
    setSaid(null);
    try {
      const words = await work();
      if (live.current) setSaid({ words, bad: false });
    } catch (error) {
      if (live.current) setSaid({ words: wordsOf(error), bad: true });
    } finally {
      if (live.current) setDoing(false);
    }
  };

  const copy = () =>
    void run(async () => {
      await navigator.clipboard.writeText(notes.markdown);
      return 'Copied as Markdown.';
    });

  const pad = () =>
    void run(async () => {
      if (!api) throw new Error('Pad isn’t in this version of Offlane.');
      await api.openInPad(notes.id);
      return 'Opened in Pad.';
    });

  const today = () =>
    void run(async () => {
      if (!api) throw new Error('Notes can’t be added here.');
      return addedWords(await api.addToFolder(notes.id));
    });

  const remind = (point: NotePoint) =>
    void run(async () => {
      if (!api) throw new Error('Reminders can’t be added here.');
      return remindedWords(await api.remind(notes.id, point.id));
    });

  const empty = POINT_KINDS.every(({ key }) => notes[key].length === 0);

  return (
    <section
      aria-label={`Notes from ${notes.title}`}
      className="flex flex-col gap-3 text-[13px]"
    >
      <header className="sticky top-0 z-10 flex flex-col gap-2 bg-canvas pt-1 pb-2">
        <div className="flex flex-wrap items-center gap-1">
          <h3 className="mr-auto text-[13px] font-semibold">Notes</h3>
          <button
            type="button"
            aria-disabled={doing}
            onClick={copy}
            className={offButton}
          >
            Copy as Markdown
          </button>
          <button
            type="button"
            aria-disabled={doing}
            onClick={pad}
            className={offButton}
          >
            Open in Pad
          </button>
          <button
            type="button"
            aria-disabled={doing}
            onClick={today}
            className={offButton}
          >
            Add to Today’s Note
          </button>
          {onMakeAgain && (
            <button
              type="button"
              aria-disabled={doing}
              onClick={() => !doing && onMakeAgain()}
              className={offButton}
            >
              Make Again
            </button>
          )}
        </div>
        {/* The core's own words: made by a model, and what was left out. */}
        <p className="rounded-lg bg-group px-3 py-2 text-[12px] text-ink-soft">
          {notes.note}
          <span className="sr-only">. Written by {notes.engine}.</span>
        </p>
        {said && (
          <p
            role={said.bad ? 'alert' : 'status'}
            className="text-[12px] text-ink-soft"
          >
            {said.words}
          </p>
        )}
      </header>

      {empty && (
        <p role="status" className="text-ink-soft">
          Nothing to note.
        </p>
      )}

      {POINT_KINDS.map(({ kind, key }) =>
        notes[key].length === 0 ? null : (
          <div key={kind} className="flex flex-col gap-1.5">
            <h4
              id={`notes-${notes.id}-${kind}`}
              className="text-[12px] font-semibold text-ink-soft"
            >
              {headingOf(kind)}
            </h4>
            <ul
              aria-labelledby={`notes-${notes.id}-${kind}`}
              className="flex flex-col gap-1"
            >
              {notes[key].map((point) => (
                <li key={point.id} className="flex items-start gap-2">
                  <button
                    type="button"
                    aria-label={`Play from ${pointTime(point.at)}`}
                    title="Play from Here"
                    onClick={() => playFrom(point.at)}
                    className={`${smallButton} tabular-nums`}
                  >
                    <Play size={11} filled />
                    {pointTime(point.at)}
                  </button>
                  <p className="min-w-0 flex-1 pt-1 select-text">
                    {point.text}
                  </p>
                  <button
                    type="button"
                    aria-disabled={doing}
                    aria-label={`Remind Me: ${point.text}`}
                    title="Remind Me"
                    onClick={() => remind(point)}
                    className={offButton}
                  >
                    Remind Me
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ),
      )}
    </section>
  );
}

/**
 * The core's reminder to tell the others they are being recorded, shown
 * once before the first meeting is recorded: until the person presses
 * Got It, or records. Gives the reminder while it is still to show, and
 * what marks it seen.
 */
export function useRecordingReminder() {
  const api = window.meetingNotes;
  const [reminder, setReminder] = useState<{
    title: string;
    text: string;
  } | null>(null);

  useEffect(() => {
    let live = true;
    api?.reminder().then(
      (found) => live && setReminder(found.show ? found : null),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api]);

  const seen = useCallback(() => {
    setReminder(null);
    api?.reminderSeen().catch(() => {});
  }, [api]);

  return { reminder, seen };
}

/** The reminder as it shows above Record. */
export function RecordingReminderNote({
  reminder,
  onSeen,
}: {
  reminder: { title: string; text: string };
  onSeen: () => void;
}) {
  return (
    <div
      role="note"
      aria-label={reminder.title}
      className="flex flex-col gap-2 rounded-lg bg-group px-3 py-2.5"
    >
      <p className="font-semibold">{reminder.title}</p>
      <p className="text-ink-soft">{reminder.text}</p>
      <div className="flex justify-end">
        <button type="button" onClick={onSeen} className={goButton}>
          Got It
        </button>
      </div>
    </div>
  );
}
