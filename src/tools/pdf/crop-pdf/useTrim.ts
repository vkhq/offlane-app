// SPDX-License-Identifier: GPL-3.0-or-later
// Trim White Margins: asks main where each page to crop has anything drawn
// on it, a few pages at a time, and gives the box round all of it. What a
// page was found to have is remembered for its PDF's version, so asking
// again is at once. It can be stopped, and stops by itself when the PDF or
// the screen goes.

import { useEffect, useRef, useState } from 'react';

import type { Box } from 'offlane-core/shared/pdf/jobs';
import type { PdfId } from 'offlane-core/shared/pdf/types';
import { trimmed } from 'offlane-core/tools/pdf/crop-pdf/work';

/** How many pages are asked about at once: enough to keep the reader
 *  busy, few enough that pictures on screen still come first. */
const AT_ONCE = 4;

/** Said when a page couldn't be looked at. */
export const NOT_LOOKED =
  'Offlane couldn’t look at every page to trim them. Try again.';

export interface Trim {
  /** Pages looked at so far, and of how many; null when not looking. */
  looking: { done: number; of: number } | null;
  /** Why the last try failed, or ''. */
  error: string;
  /** The box round what `pages` have on them; null when they are all
   *  blank, or undefined when it was stopped or failed. */
  run: (pages: readonly number[]) => Promise<Box | null | undefined>;
  stop: () => void;
}

export function useTrim(
  doc: PdfId | null,
  version: number,
  ink: (id: PdfId, page: number) => Promise<Box | null> = (id, page) =>
    window.pdf.ink(id, page),
): Trim {
  const [looking, setLooking] = useState<Trim['looking']>(null);
  const [error, setError] = useState('');
  const found = useRef(new Map<string, Box | null>());
  const turn = useRef(0);

  // Another PDF, or the screen going, stops what was being looked at.
  useEffect(() => {
    turn.current += 1;
    setLooking(null);
    setError('');
    return () => {
      turn.current += 1;
    };
  }, [doc, version]);

  const stop = () => {
    turn.current += 1;
    setLooking(null);
  };

  const run = async (pages: readonly number[]) => {
    if (!doc) return undefined;
    const mine = ++turn.current;
    const keyOf = (page: number) => `${doc}@${version}:${page}`;
    const left = pages.filter((page) => !found.current.has(keyOf(page)));
    let done = pages.length - left.length;
    setError('');
    setLooking({ done, of: pages.length });
    let failed = false;
    const next = left[Symbol.iterator]();
    const worker = async () => {
      for (let item = next.next(); !item.done; item = next.next()) {
        if (turn.current !== mine || failed) return;
        const page = item.value;
        try {
          found.current.set(keyOf(page), await ink(doc, page));
        } catch {
          failed = true;
          return;
        }
        done += 1;
        if (turn.current === mine) setLooking({ done, of: pages.length });
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    if (turn.current !== mine) return undefined;
    setLooking(null);
    if (failed) {
      setError(NOT_LOOKED);
      return undefined;
    }
    return trimmed(pages.map((page) => found.current.get(keyOf(page)) ?? null));
  };

  return { looking, error, run, stop };
}
