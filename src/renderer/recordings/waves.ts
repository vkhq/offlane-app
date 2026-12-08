// SPDX-License-Identifier: GPL-3.0-or-later
// The waveforms of the recordings on show. Each is read by the core from
// the whole of its file, so they are asked for one at a time, only for
// rows that have been seen, and kept for as long as the file stays as it
// was.
import { type RefObject, useEffect, useState } from 'react';

import type { LibraryRecording } from 'offlane-core/shared/recordings/library';

/** Each waveform read, by the recording and the state of its file. */
const read = new Map<string, number[] | null>();

/** Those being read or waiting to be, so one is never asked for twice. */
const asked = new Map<string, Promise<number[] | null>>();

/** The reads so far, one after another. */
let line: Promise<unknown> = Promise.resolve();

/** The most kept: beyond it, the ones read longest ago go. */
const MOST = 400;

const keyOf = ({ id, modified, size }: LibraryRecording) =>
  `${id}:${modified}:${size}`;

function waveOf(recording: LibraryRecording): Promise<number[] | null> {
  const key = keyOf(recording);
  const found = asked.get(key);
  if (found) return found;
  const wanted = line.then(() =>
    window.recordings.waveform(recording.id).catch(() => null),
  );
  line = wanted;
  asked.set(key, wanted);
  void wanted.then((peaks) => {
    asked.delete(key);
    read.set(key, peaks);
    for (const old of read.keys()) {
      if (read.size <= MOST) break;
      read.delete(old);
    }
  });
  return wanted;
}

/**
 * A recording's waveform once `wanted`: undefined while it is read, null
 * where it has none.
 */
export function useWave(recording: LibraryRecording, wanted: boolean) {
  const key = keyOf(recording);
  const [peaks, setPeaks] = useState<number[] | null | undefined>(() =>
    read.get(key),
  );

  useEffect(() => {
    if (read.has(key)) return setPeaks(read.get(key));
    setPeaks(undefined);
    if (!wanted) return;
    let live = true;
    void waveOf(recording).then((found) => live && setPeaks(found));
    return () => {
      live = false;
    };
    // The key says all that matters of the recording.
  }, [key, wanted]);

  return peaks;
}

/** Whether what `ref` holds has come on screen yet; it stays so after. */
export function useSeen(ref: RefObject<Element | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [ref, seen]);
  return seen;
}
