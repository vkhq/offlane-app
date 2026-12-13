// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useState } from 'react';

import type { LibraryRecording } from 'offlane-core/shared/recordings/library';
import {
  type LeftOutRecording,
  leftOutIdFor,
} from '../../shared/recordingSearch';
import { smallButton } from '../toolkit/styles';

/** What went wrong, in the words it came with. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Search Recordings as the Recordings page needs it: whether it is on,
 *  the recordings left out, and a way to read both again. */
export type RecordingSearchView = {
  on: boolean;
  leftOut: LeftOutRecording[];
  reload: () => Promise<void>;
};

/**
 * Whether Search Recordings is on, and which recordings are left out, for
 * the Recordings page; null where the app has no Search Recordings, or
 * until the core has said. Read as the page opens and as the window comes
 * back, never asking macOS for anything.
 */
export function useRecordingSearch(): RecordingSearchView | null {
  const api = window.recordingSearch;
  const [view, setView] = useState<Omit<RecordingSearchView, 'reload'>>();

  const reload = useCallback(async () => {
    if (!api) return;
    const state = await api.state();
    const { leftOut } = state.on ? await api.leftOut() : { leftOut: [] };
    setView({ on: state.on, leftOut });
  }, [api]);

  useEffect(() => {
    const load = () => void reload().catch(() => setView(undefined));
    load();
    // Back from Settings, where it may have been turned on or off.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [reload]);

  return api && view ? { ...view, reload } : null;
}

/**
 * A recording's button for Search Recordings, while it is on: Leave Out of
 * Search, which deletes its words from the search until it is put back,
 * or Put Back in Search for one left out. Settings › Launcher lists every
 * one left out too.
 */
export function SearchButton({
  recording,
  search,
  say,
}: {
  recording: LibraryRecording;
  search: RecordingSearchView | null;
  say: (words: string, bad: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const api = window.recordingSearch;
  if (!api || !search?.on) return null;
  const leftOutId = leftOutIdFor(search.leftOut, recording.title);

  const act = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (leftOutId !== null) {
        const { putBack } = await api.putBack(leftOutId);
        say(
          putBack
            ? 'Put back in Search Recordings. Its words are read again.'
            : 'It was already searched.',
          false,
        );
      } else {
        const { leftOut } = await api.leaveOut(recording.id);
        say(
          leftOut
            ? 'Left out of Search Recordings, and its words deleted from the search. Put it back here or in Settings › Launcher.'
            : 'Search Recordings has no words of this recording yet, so there was nothing to leave out.',
          !leftOut,
        );
      }
      await search.reload();
    } catch (error) {
      say(wordsOf(error), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      aria-disabled={busy}
      onClick={() => void act()}
      className={`${smallButton} aria-disabled:opacity-40`}
    >
      {leftOutId !== null ? 'Put Back in Search' : 'Leave Out of Search'}
    </button>
  );
}
