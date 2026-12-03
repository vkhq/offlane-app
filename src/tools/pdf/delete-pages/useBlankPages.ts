// Which pages of an open PDF look blank, asked of the reader one page at a
// time after the pages' pictures have had a head start, so the Board fills
// in first. Nothing is said until every page asked about has answered, so
// the count doesn't climb while it is read. A PDF reopened changed is
// looked at again; one closed stops the looking.

import { useEffect, useState } from 'react';

import type { PdfId } from 'offlane-core/shared/pdf/types';
import { BLANK_LOOK_LIMIT } from 'offlane-core/tools/pdf/delete-pages/work';

/** How long the pages' pictures are given before the reader is asked. */
const LOOK_AFTER = 800;

/** What was found, for which version of which PDF. */
interface Found {
  id: PdfId;
  version: number;
  blank: number[];
}

/**
 * The pages (from 0, lowest first) of PDF `id` that look blank, once they
 * have all been looked at; null until then, or when they can't be. Only
 * the first `BLANK_LOOK_LIMIT` pages are looked at.
 */
export function useBlankPages(
  id: PdfId | null,
  version: number,
  count: number,
): number[] | null {
  const [found, setFound] = useState<Found | null>(null);

  useEffect(() => {
    if (id === null || count <= 0) return;
    let live = true;
    const timer = setTimeout(() => {
      const look = async () => {
        const blank: number[] = [];
        const last = Math.min(count, BLANK_LOOK_LIMIT);
        for (let page = 0; page < last; page++) {
          // Asked one at a time, so pictures asked for meanwhile are drawn
          // between them rather than after every page's words.
          const text = await window.pdf.text(id, page);
          if (!live) return;
          if (text.blank) blank.push(page);
        }
        setFound({ id, version, blank });
      };
      // A PDF closed or locked again meanwhile, or a reader that failed,
      // simply suggests nothing.
      look().catch(() => {});
    }, LOOK_AFTER);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, version, count]);

  return found && found.id === id && found.version === version
    ? found.blank
    : null;
}
