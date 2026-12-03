// What each open file holds of its metadata, asked of main one file at a
// time, so a long list never holds the reader for long, and asked again
// when a file is opened again changed.

import { useEffect, useRef, useState } from 'react';

import type { ReadyDoc } from 'offlane-core/shared/pdf/desk';
import type { MetadataFound } from 'offlane-core/shared/pdf/metadata';

/** How one file's metadata stands. */
export type Found =
  | { state: 'working' }
  | { state: 'ready'; value: MetadataFound }
  | { state: 'failed'; message: string };

/** Said when reading fails with no words of its own. */
const NOT_READ = 'Its metadata couldn’t be read.';

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : NOT_READ;

/** A file's place among those read: the same file at another version is
 *  another. */
const foundKey = (doc: ReadyDoc) => `${doc.info.id}/${doc.info.version}`;

/**
 * Each open file's metadata, by its id and version, asked for one at a
 * time. `retry` asks again for one that failed.
 */
export function useFound(ready: readonly ReadyDoc[]): {
  of: (doc: ReadyDoc) => Found;
  retry: (doc: ReadyDoc) => void;
} {
  const [found, setFound] = useState<ReadonlyMap<string, Found>>(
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

  const keys = ready.map(foundKey);
  useEffect(() => {
    if (asking.current !== null) return;
    const next = ready.find((doc) => !found.has(foundKey(doc)));
    if (!next) return;
    const key = foundKey(next);
    asking.current = key;
    setFound((now) => new Map(now).set(key, { state: 'working' }));
    const done = (result: Found) => {
      if (asking.current === key) asking.current = null;
      if (!live.current) return;
      setFound((now) => new Map(now).set(key, result));
    };
    window.pdf
      .metadata(next.info.id)
      .then((value) => done({ state: 'ready', value }))
      .catch((error: unknown) =>
        done({ state: 'failed', message: messageOf(error) }),
      );
    // `keys` stands for the files and their versions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join(), found]);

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

  return {
    of: (doc) => found.get(foundKey(doc)) ?? { state: 'working' },
    retry: (doc) => {
      const key = foundKey(doc);
      if (found.get(key)?.state !== 'failed') return;
      setFound((now) => {
        const next = new Map(now);
        next.delete(key);
        return next;
      });
    },
  };
}
