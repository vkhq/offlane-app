// What the Compress screen asks main before anything is made: each open
// file's likely sizes, one file at a time so a run pressed meanwhile never
// waits long behind them, and one page as it is and as the chosen preset
// would make it, drawn again for each new choice, which stops the last.

import { useEffect, useRef, useState } from 'react';

import type { PresetName } from 'offlane-core/shared/pdf/compress';
import type { ReadyDoc } from 'offlane-core/shared/pdf/desk';
import type { CompressEstimate } from 'offlane-core/shared/pdf/looks';
import type { PdfId } from 'offlane-core/shared/pdf/types';

/** How one file's likely sizes stand. */
export type Estimated =
  | { state: 'working' }
  | { state: 'ready'; value: CompressEstimate }
  | { state: 'failed'; message: string };

/** Said when an estimate fails with no words of its own. */
const NO_ESTIMATE = 'Its size after couldn’t be worked out.';

/** What a call to main failed with, in words. */
const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/** A file's place among the estimates: the same file at another version
 *  is another. */
const lookKey = (doc: ReadyDoc) => `${doc.info.id}/${doc.info.version}`;

/**
 * Each open file's likely sizes, by its id and version, asked for one at a
 * time and not while `paused` (a run is under way).
 */
export function useEstimates(
  ready: readonly ReadyDoc[],
  paused: boolean,
): (doc: ReadyDoc) => Estimated {
  const [found, setFound] = useState<ReadonlyMap<string, Estimated>>(
    () => new Map(),
  );
  const asking = useRef<string | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const keys = ready.map(lookKey);
  useEffect(() => {
    if (paused || asking.current !== null) return;
    const next = ready.find((doc) => !found.has(lookKey(doc)));
    if (!next) return;
    const key = lookKey(next);
    asking.current = key;
    setFound((now) => new Map(now).set(key, { state: 'working' }));
    const done = (estimated: Estimated) => {
      if (asking.current === key) asking.current = null;
      if (!live.current) return;
      setFound((now) => new Map(now).set(key, estimated));
    };
    window.pdf
      .estimate(next.info.id)
      .then((value) => done({ state: 'ready', value }))
      .catch((error: unknown) =>
        done({ state: 'failed', message: messageOf(error, NO_ESTIMATE) }),
      );
    // `keys` stands for the files and their versions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join(), found, paused]);

  // Those no longer open are let go of, so the list stays small.
  useEffect(() => {
    const open = new Set(keys);
    if ([...found.keys()].every((key) => open.has(key))) return;
    setFound(
      (now) =>
        new Map(
          [...now].filter(([key]) => open.has(key) || key === asking.current),
        ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join()]);

  return (doc) => found.get(lookKey(doc)) ?? { state: 'working' };
}

/** One page compared, as it stands. */
export interface Compared {
  before: string | null;
  after: string | null;
  drawing: boolean;
  failed: string;
  retry: () => void;
}

/** Said when a comparison fails with no words of its own. */
const NOT_COMPARED = 'This page couldn’t be shown both ways.';

/** How long a choice must stay before its page is drawn again, so going
 *  through pages quickly starts no work for those passed. */
const SETTLE_MS = 150;

/**
 * Page `page` of the open file `id` as it is and as `preset` would make
 * it, `width` pixels wide. The last pair stays while the next is drawn.
 */
export function useComparison(
  id: PdfId | null,
  version: number,
  page: number,
  preset: PresetName,
  width: number,
): Compared {
  const [pair, setPair] = useState<{
    of: string;
    before: string;
    after: string;
  } | null>(null);
  // A pair of another file, or of this one before it changed, is never
  // shown while this one's is drawn.
  const of = `${id}/${version}`;
  const [drawing, setDrawing] = useState(false);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const asked = useRef(0);

  useEffect(() => {
    if (id === null) {
      setPair(null);
      setDrawing(false);
      setFailed('');
      return;
    }
    const mine = ++asked.current;
    const asking = id;
    setDrawing(true);
    setFailed('');
    const timer = setTimeout(() => {
      window.pdf
        .compare(asking, page, preset, width)
        .then((made) => {
          if (asked.current !== mine) return;
          setPair({ of, ...made });
          setDrawing(false);
        })
        .catch((error: unknown) => {
          // One stopped by the next choice says nothing: the next speaks.
          if (asked.current !== mine) return;
          setDrawing(false);
          setFailed(messageOf(error, NOT_COMPARED));
        });
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      // Answers to this choice are no longer wanted.
      if (asked.current === mine) asked.current += 1;
    };
    // `of` stands for `id` and `version`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [of, page, preset, width, attempt]);

  const current = pair?.of === of ? pair : null;
  return {
    before: current?.before ?? null,
    after: current?.after ?? null,
    drawing,
    failed,
    retry: () => setAttempt((now) => now + 1),
  };
}
