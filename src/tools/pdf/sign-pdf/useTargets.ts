// Where things snap to on Sign's pages: the PDF's empty signature fields,
// read once, and the lines labelled to sign or date on, read from each
// page's words as it comes near the view. A page whose words can't be read
// has only its fields.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { SnapTarget } from 'offlane-core/shared/pdf/snap';
import type { FormField, Word } from 'offlane-core/shared/pdf/text';
import type { PdfInfo } from 'offlane-core/shared/pdf/types';
import { targetsFrom } from 'offlane-core/tools/pdf/sign-pdf/work';

const none: readonly SnapTarget[] = [];

/** The most pages whose words are asked for at once. */
const AT_ONCE = 4;

/**
 * Snap targets for each page of `doc`, from 0. `first` and `last` are the
 * pages near the view (the Viewer's drawn ones); only theirs are read.
 */
export function useTargets({
  doc,
  first,
  last,
  sizes,
}: {
  doc: PdfInfo | null;
  first: number;
  last: number;
  /** Each page's size as seen, in points. */
  sizes: readonly (readonly [number, number])[];
}): (page: number) => readonly SnapTarget[] {
  const which = doc ? `${doc.id}@${doc.version}` : '';
  const [fields, setFields] = useState<{
    which: string;
    list: readonly FormField[];
  } | null>(null);
  const [words, setWords] = useState<{
    which: string;
    pages: ReadonlyMap<number, readonly Word[]>;
  }>({ which: '', pages: new Map() });
  const asked = useRef({ which: '', pages: new Set<number>(), busy: 0 });

  // The fields, once for each version of the file.
  useEffect(() => {
    if (!doc) return;
    let live = true;
    const done = (list: readonly FormField[]) => {
      if (live) setFields({ which, list });
    };
    if (!doc.forms) done([]);
    else
      window.pdf
        .fields(doc.id)
        .then(done)
        .catch(() => done([]));
    return () => {
      live = false;
    };
    // `which` stands for the file and its version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [which]);

  // Words of the pages near the view, a few at a time, each page once.
  const [, setTurn] = useState(0);
  useEffect(() => {
    if (!doc) return;
    const now = asked.current;
    if (now.which !== which) {
      asked.current = { which, pages: new Set(), busy: 0 };
    }
    const mine = asked.current;
    for (let page = first; page < last; page++) {
      if (mine.busy >= AT_ONCE) break;
      if (mine.pages.has(page)) continue;
      mine.pages.add(page);
      mine.busy++;
      const take = (list: readonly Word[]) => {
        mine.busy--;
        if (asked.current !== mine) return;
        setWords((was) => {
          const pages = new Map(was.which === which ? was.pages : []);
          pages.set(page, list);
          return { which, pages };
        });
        // The next pages near the view are asked for once this answers.
        setTurn((turn) => turn + 1);
      };
      window.pdf
        .text(doc.id, page)
        .then((text) => take(text.words))
        .catch(() => take([]));
    }
  });

  const fieldList = fields?.which === which ? fields.list : null;
  const pageWords = words.which === which ? words.pages : null;
  // Made afresh whenever what they are made from changes.
  const made = useMemo(
    () => new Map<number, readonly SnapTarget[]>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fieldList, pageWords, sizes],
  );
  return useCallback(
    (page: number) => {
      const size = sizes[page];
      if (!size) return none;
      let targets = made.get(page);
      if (!targets) {
        targets = targetsFrom(
          pageWords?.get(page) ?? [],
          fieldList ?? [],
          page,
          size,
        );
        made.set(page, targets);
      }
      return targets;
    },
    [made, sizes, pageWords, fieldList],
  );
}
