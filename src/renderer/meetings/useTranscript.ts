// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  type MeetingLine,
  type MeetingState,
  NO_MEETING,
} from 'offlane-core/shared/meetings/api';
import { linesMissed, linesUpTo, withLine } from '../../shared/meetings';

/**
 * How the meeting stands and the lines of its transcript, as the core
 * tells them: read once as the window opens (a meeting may be under way),
 * then followed as they change. A line told of again has grown and takes
 * its old place. Where lines were missed (the window opened late, or was
 * held up), they are read again from the last one held with none missing.
 * The last meeting's lines stay shown until the next one starts.
 */
export function useTranscript() {
  const [state, setState] = useState<MeetingState>(NO_MEETING);
  const [lines, setLines] = useState<MeetingLine[]>([]);
  /** The meeting the lines shown are of. */
  const shown = useRef<string | null>(null);
  /** The latest lines, for reading again from where they stop. */
  const held = useRef<MeetingLine[]>([]);
  held.current = lines;
  /** A reading of the lines is under way, for this meeting. */
  const reading = useRef<string | null>(null);

  /** Reads the lines after the last one held with none missing. */
  const readAgain = useCallback(async (meeting: string) => {
    if (reading.current === meeting) return;
    reading.current = meeting;
    try {
      let after: number | null = linesUpTo(held.current);
      while (after !== null && shown.current === meeting) {
        const page = await window.meetings.lines(after);
        if (shown.current !== meeting) return;
        setLines((now) => page.lines.reduce(withLine, now));
        after = page.next;
      }
    } catch {
      // Read again at the next change.
    } finally {
      if (reading.current === meeting) reading.current = null;
    }
  }, []);

  /** A meeting not shown before: its lines replace the last one's. */
  const showMeeting = useCallback((meeting: string) => {
    if (shown.current === meeting) return;
    shown.current = meeting;
    held.current = [];
    setLines([]);
  }, []);

  const heard = useCallback(
    (next: MeetingState) => {
      setState(next);
      if (next.id === null) return;
      showMeeting(next.id);
      if (linesMissed(held.current, next.lines)) void readAgain(next.id);
    },
    [readAgain, showMeeting],
  );

  useEffect(() => {
    let current = true;
    const stopChanges = window.meetings.onChanged((next) => {
      if (current) heard(next);
    });
    const stopLines = window.meetings.onLine((line) => {
      if (!current || shown.current === null) return;
      setLines((now) => withLine(now, line));
    });
    window.meetings.state().then(
      (now) => current && heard(now),
      () => {},
    );
    return () => {
      current = false;
      stopChanges();
      stopLines();
    };
  }, [heard]);

  return { state, lines, showMeeting };
}
