// SPDX-License-Identifier: GPL-3.0-or-later
// The words on a PDF's pages, as Redact PDF needs them: those of the pages
// with marks, to list what each mark takes and to show it in the preview;
// those under a selection, to mark them; and every page's, to find and mark
// all of something. Each page is asked of main once, one at a time, and
// kept while the file is open in this tab; another file, or the same one
// opened again, starts afresh.

import { useCallback, useEffect, useRef, useState } from 'react';

import type { PageText } from 'offlane-core/shared/pdf/text';
import type { PdfId } from 'offlane-core/shared/pdf/types';

/** Asks main for a page's words: window.pdf.text, or a stand-in. */
export type ReadText = (id: PdfId, page: number) => Promise<PageText>;

export interface Words {
  /** A page's words, if they have been read. */
  get: (page: number) => PageText | undefined;
  /** A page's words, read now if they haven't been; null when they can't
   *  be, or the file has changed since. Kept, unless `keep` is false: a
   *  look through every page keeps none of them, as a long PDF's words
   *  would fill the memory. */
  load: (page: number, keep?: boolean) => Promise<PageText | null>;
  /** Goes up as pages are read, so what shows them is drawn again. */
  read: number;
}

const readText: ReadText = (id, page) => window.pdf.text(id, page);

/**
 * The words of the pages of `doc`, at `version`, read as they are asked
 * for. `wanted` are read as soon as they can be, in order: the pages with
 * marks.
 */
export function useWords(
  doc: PdfId | null,
  version: number,
  wanted: readonly number[],
  ask: ReadText = readText,
): Words {
  const which = doc === null ? '' : `${doc}@${version}`;
  const store = useRef({
    which,
    texts: new Map<number, PageText>(),
    asked: new Map<number, Promise<PageText | null>>(),
  });
  // Another file, or this one opened again: nothing read before is its.
  if (store.current.which !== which) {
    store.current = { which, texts: new Map(), asked: new Map() };
  }
  const [read, setRead] = useState(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(
    (page: number, keep = true): Promise<PageText | null> => {
      const held = store.current;
      if (doc === null || held.which !== which) return Promise.resolve(null);
      const known = held.texts.get(page);
      if (known) return Promise.resolve(known);
      const asking = held.asked.get(page);
      if (asking) return asking;
      if (!keep) {
        return ask(doc, page)
          .then((text) => (store.current === held ? text : null))
          .catch(() => null);
      }
      const asked = ask(doc, page)
        .then((text) => {
          // Read for a file that has gone since: not this one's.
          if (store.current !== held) return null;
          held.texts.set(page, text);
          if (live.current) setRead((n) => n + 1);
          return text;
        })
        // A page whose words can't be read has none to mark or find; it
        // can still be marked with a box.
        .catch(() => {
          held.asked.delete(page);
          return null;
        });
      held.asked.set(page, asked);
      return asked;
    },
    [doc, which, ask],
  );

  // The pages wanted, one after another, so a PDF with marks on many pages
  // doesn't ask for all of them at once.
  const key = wanted.join(',');
  useEffect(() => {
    let going = true;
    const pages = key === '' ? [] : key.split(',').map(Number);
    (async () => {
      for (const page of pages) {
        if (!going) return;
        await load(page);
      }
    })().catch(() => {});
    return () => {
      going = false;
    };
  }, [key, load]);

  return {
    get: (page) =>
      store.current.which === which ? store.current.texts.get(page) : undefined,
    load,
    read,
  };
}
