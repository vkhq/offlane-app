// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  chooseMicrophone,
  type LibraryRecording,
} from 'offlane-core/shared/recordings/library';
import type { SavedFile } from 'offlane-core/shared/types';
import {
  countWords,
  lengthWords,
  type LibraryView,
  type Listed,
  NOTHING_LISTED,
  ROW_BARS,
  SYSTEM_MICROPHONE,
  whenWords,
  withMade,
  withPage,
  withRenamed,
} from '../../shared/recordings';
import { ChevronDown, Mic } from '../components/icons';
import { MAKE_NOTES_SECTION } from '../components/MeetingNotesSettings';
import { formatBytes } from '../downloads';
import { OpenSeededContext, useTabScroll, useTabState } from '../tabState';
import { Recorder, useRecording } from '../toolkit/Recorder';
import { SelectMenu } from '../toolkit/SelectMenu';
import { smallButton } from '../toolkit/styles';
import { tools } from '../tools';
import { MakeNotes } from '../meetings/MeetingNotes';
import { openSettings } from '../settingsModal';
import { Editor } from './Editor';
import { waitsFor } from './moments';
import { SearchButton, useRecordingSearch } from './SearchButton';
import { useMicrophones } from './useMicrophones';
import { Wave } from './Wave';
import { useSeen, useWave } from './waves';

/** What went wrong, in the words it came with. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The tool a take that couldn't be kept is offered to, so it isn't lost. */
const RESCUE_TOOL = 'convert-audio';

/** A plain button on the page: Choose Folder, Show More. */
const pageButton =
  'h-7.5 shrink-0 rounded-lg bg-group px-3 text-[13px] font-medium';

/** How many more pages are read to find a recording opened at a moment. */
const SEEK_PAGES = 40;

/** What the recorder says before a take. */
const recordInput = {
  kind: 'record',
  title: 'Ready to Record',
  note: 'Records from the microphone until you stop, then keeps it here.',
} as const;

/**
 * The Recordings Library: the recordings in a folder the person chose,
 * newest first, each with its length and waveform. A take is recorded here
 * from the microphone picked, and kept in the folder as it stops. Opening
 * a recording shows its editor (see Editor): play, rename, trim, cut out,
 * split, and Transcribe, which hands it to that tool in a new tab.
 *
 * The core keeps the library; this page lists what it answers, a page at a
 * time, and is told the folder only as words.
 */
export function RecordingsPage() {
  const scroller = useRef<HTMLDivElement>(null);
  useTabScroll(scroller);
  const openSeeded = useContext(OpenSeededContext);
  /** The library's settings; undefined until the core has said. */
  const [view, setView] = useState<LibraryView>();
  const [listed, setListed] = useState<Listed>(NOTHING_LISTED);
  /** Why the folder can't be listed, in the core's words; null when it
   *  can, and undefined until it has been tried. */
  const [problem, setProblem] = useState<string | null>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState('');
  /** The recording opened, kept with the tab. */
  const [opened, setOpened] = useTabState<string | null>('opened', null);
  /** A take the library couldn't keep, and why. */
  const [unkept, setUnkept] = useTabState<{
    take: SavedFile;
    problem: string;
  } | null>('view:unkept', null);
  /** Moves on with each reading of the first page, so a slower, older one
   *  is let go of. */
  const reading = useRef(0);

  /** Reads the first page, or the next after what is held. */
  const read = useCallback(async (cursor: string | null) => {
    const mine = cursor === null ? ++reading.current : reading.current;
    setLoading(true);
    setFailure('');
    try {
      const page = await window.recordings.list(cursor);
      if (mine !== reading.current) return;
      setProblem(page.ready ? null : (page.problem ?? ''));
      setListed((held) => withPage(held, page, cursor === null));
    } catch (error) {
      if (mine === reading.current) setFailure(wordsOf(error));
    } finally {
      if (mine === reading.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    window.recordings.state().then(
      (found) => live && setView(found),
      (error: unknown) => live && setFailure(wordsOf(error)),
    );
    void read(null);
    return () => {
      live = false;
    };
  }, [read]);

  const chooseFolder = async () => {
    setFailure('');
    try {
      const chosen = await window.recordings.chooseFolder();
      if (!chosen) return;
      setView(chosen);
      setOpened(null);
      await read(null);
    } catch (error) {
      setFailure(wordsOf(error));
    }
  };

  // A take is kept by the library as it stops: it becomes a recording at
  // the top of the list, opened. One that can't be kept is held on to.
  const recording = useRecording(async (take) => {
    const kept = await window.recordings.keep(take);
    if (kept.kept) {
      setUnkept(null);
      setListed((held) => withMade(held, [kept.recording]));
      setOpened(kept.recording.id);
    } else {
      setUnkept({ take: kept.take, problem: kept.problem });
    }
    return null;
  });
  // Kept, the recorder is ready for the next take.
  const { state, reset } = recording;
  // One that was being kept as this page came back was told to the page
  // before: the list is read again once it is.
  const keeping = useRef(state === 'saving');
  useEffect(() => {
    if (!keeping.current || state === 'saving') return;
    keeping.current = false;
    void read(null);
  }, [state, read]);
  useEffect(() => {
    if (state === 'done') reset();
  }, [state, reset]);

  const microphones = useMicrophones(state);
  const microphone = chooseMicrophone(microphones, view?.microphone ?? null);
  const pickMicrophone = (id: string) => {
    const picked = microphones.find((each) => each.id === id) ?? null;
    window.recordings
      .setMicrophone(picked)
      .then(setView, (error: unknown) => setFailure(wordsOf(error)));
  };

  const transcribe = async (id: string) => {
    const { tool, file } = await window.recordings.transcribe(id);
    if (!tools.some((each) => each.id === tool)) {
      throw new Error('Transcribe isn’t in this version of Offlane.');
    }
    openSeeded(`/${tool}`, { items: [file], opened: true });
  };

  const ready = view !== undefined && view.folder !== null && problem === null;
  const { recordings, total, next } = listed;

  // Opened at a moment found by Search Recordings, the recording may be
  // further down than the pages read: more are read until it is there, as
  // far as a few thousand recordings.
  const sought = useRef(0);
  useEffect(() => {
    if (opened === null || loading || next === null) return;
    if (recordings.some(({ id }) => id === opened)) return;
    if (!waitsFor({ recording: opened }) || sought.current >= SEEK_PAGES) {
      return;
    }
    sought.current += 1;
    void read(next);
  }, [opened, loading, next, recordings, read]);

  const search = useRecordingSearch();

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="relative flex-1 overflow-y-auto mask-[linear-gradient(to_bottom,#000_calc(100%-8rem),transparent)]"
      >
        <div className="mx-auto w-[calc(80%+30.4px)] max-w-[977.6px] px-10 pt-16 pb-40">
          <div className="flex items-end justify-between gap-4 pb-4">
            <div className="min-w-0">
              <h1 className="font-serif text-[36px] leading-tight font-semibold tracking-[-0.02em]">
                Recordings
              </h1>
              <p className="truncate pt-2 text-[14px] text-ink/70">
                {view?.folder
                  ? `${countWords(recordings.length, total)} in ${view.folder}`
                  : 'Record, keep and edit voice recordings in a folder you choose.'}
              </p>
            </div>
            {view?.folder && (
              <div className="flex shrink-0 gap-2">
                {/* Its own window, which keeps the meeting here as it
                    ends, with its transcript beside it. */}
                <button
                  type="button"
                  onClick={() =>
                    void window.meetings
                      .open()
                      .catch((error: unknown) => setFailure(wordsOf(error)))
                  }
                  className={pageButton}
                >
                  Record Meeting
                </button>
                <button
                  type="button"
                  onClick={() => void chooseFolder()}
                  className={pageButton}
                >
                  Change Folder…
                </button>
              </div>
            )}
          </div>

          {failure && (
            <p role="alert" className="pb-3 text-[13px] text-ink-soft">
              {failure}
            </p>
          )}

          {view !== undefined && !ready && problem !== undefined && (
            <div className="flex flex-col items-center gap-1 pt-16 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-canvas text-ink-soft ring-1 ring-feed-ring">
                <Mic size={18} />
              </span>
              <p className="pt-3 text-[14px] font-medium">
                {view.folder ? 'The folder can’t be read' : 'No folder yet'}
              </p>
              <p role="status" className="pb-3 text-ink-soft">
                {problem || 'Choose a folder to keep your recordings in.'}
              </p>
              <button
                type="button"
                onClick={() => void chooseFolder()}
                className={pageButton}
              >
                Choose Folder…
              </button>
            </div>
          )}

          {ready && (
            <>
              <div className="rounded-3xl bg-canvas shadow-card">
                <Recorder
                  input={recordInput}
                  recording={recording}
                  onRecord={() =>
                    void recording.start('Microphone', microphone?.id)
                  }
                  picker={
                    <SelectMenu
                      label="Microphone"
                      hint={`Microphone: ${microphone?.label ?? 'System Default'}`}
                      value={microphone?.id ?? SYSTEM_MICROPHONE}
                      choices={[
                        [SYSTEM_MICROPHONE, 'System Default'],
                        ...microphones.map(
                          ({ id, label }): [string, string] => [id, label],
                        ),
                      ]}
                      onChange={pickMicrophone}
                      className={`${smallButton} mt-1 aria-expanded:bg-ink/5 aria-expanded:text-ink`}
                    >
                      <span className="text-ink-soft">Microphone:</span>
                      {microphone?.label ?? 'System Default'}
                      <ChevronDown size={12} strokeWidth={2.25} />
                    </SelectMenu>
                  }
                />
                {recording.error && (
                  <p
                    role="alert"
                    className="px-6 pb-4 text-center text-[13px] text-ink-soft"
                  >
                    {recording.error}
                  </p>
                )}
                {unkept && (
                  <div
                    role="alert"
                    className="flex flex-col items-center gap-2 border-t border-line px-6 py-4 text-center text-[13px]"
                  >
                    <p>{unkept.problem}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setUnkept(null)}
                        className={smallButton}
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          openSeeded(`/${RESCUE_TOOL}`, {
                            items: [unkept.take],
                            opened: true,
                          });
                          setUnkept(null);
                        }}
                        className={smallButton}
                      >
                        Open the Take in Convert Audio
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {recordings.length === 0 && !loading ? (
                <p role="status" className="pt-10 text-center text-ink-soft">
                  No recordings in this folder yet.
                </p>
              ) : (
                <ul className="flex flex-col gap-2 pt-4">
                  {recordings.map((each) => (
                    <Row
                      key={each.id}
                      recording={each}
                      open={opened === each.id}
                      onToggle={() =>
                        setOpened(opened === each.id ? null : each.id)
                      }
                      onMade={(made) => {
                        setListed((held) => withMade(held, made));
                        if (made[0]) setOpened(made[0].id);
                      }}
                      onRenamed={(renamed) =>
                        setListed((held) => withRenamed(held, renamed))
                      }
                      onTranscribe={() => transcribe(each.id)}
                      search={(say) => (
                        <SearchButton
                          recording={each}
                          search={search}
                          say={say}
                        />
                      )}
                      notes={(playFrom) => (
                        <MakeNotes
                          recording={each.id}
                          playFrom={playFrom}
                          openSettings={() =>
                            openSettings('engines', MAKE_NOTES_SECTION)
                          }
                        />
                      )}
                    />
                  ))}
                </ul>
              )}

              {next !== null && (
                <div className="flex justify-center pt-4">
                  <button
                    type="button"
                    aria-disabled={loading}
                    onClick={() => {
                      if (!loading) void read(next);
                    }}
                    className={`${pageButton} aria-disabled:opacity-40`}
                  >
                    {loading ? 'Loading…' : 'Show More'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * One recording in the list: its name, when it was made, its length and
 * size, and a small waveform, read once the row has been seen. Pressed, it
 * opens its editor beneath, in the same card.
 */
function Row({
  recording,
  open,
  onToggle,
  onMade,
  onRenamed,
  onTranscribe,
  search,
  notes,
}: {
  recording: LibraryRecording;
  open: boolean;
  onToggle: () => void;
  onMade: (made: LibraryRecording[]) => void;
  onRenamed: (recording: LibraryRecording) => void;
  onTranscribe: () => Promise<void>;
  search: (say: (words: string, bad: boolean) => void) => ReactNode;
  notes: (playFrom: (at: number) => void) => ReactNode;
}) {
  const row = useRef<HTMLLIElement>(null);
  const seen = useSeen(row);
  const peaks = useWave(recording, seen || open);
  const { title, modified, duration, size } = recording;

  return (
    <li ref={row} className="rounded-3xl bg-canvas shadow-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-4 rounded-3xl px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span title={title} className="truncate text-[14px] font-semibold">
            {title}
          </span>
          <span className="truncate text-[12px] text-ink-soft">
            {whenWords(modified)} · {formatBytes(size)}
          </span>
        </span>
        <Wave peaks={peaks} bars={ROW_BARS} className="h-7 w-40 shrink-0" />
        <span className="w-14 shrink-0 text-right text-[12px] font-medium text-ink-soft tabular-nums">
          {lengthWords(duration)}
        </span>
      </button>
      {open && (
        <Editor
          key={recording.id}
          recording={recording}
          onMade={onMade}
          onRenamed={onRenamed}
          onTranscribe={onTranscribe}
          search={search}
          notes={notes}
        />
      )}
    </li>
  );
}
