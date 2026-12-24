import { useContext, useMemo, useRef } from 'react';

import { StartAfreshContext } from '../../freshPage';
import { useTabState } from '../../tabState';
import type { Item } from '../../toolkit/DropZone';
import type { DeskItem } from './useDocuments';

/** Only files: a link a tool page was given elsewhere isn't one a Desk can
 *  open. */
export const filesOf = (items: readonly Item[]) =>
  items.filter((item): item is DeskItem => typeof item !== 'string');

/** Whether two are the same file: the very one, or one of its name and size
 *  chosen again, as where it was moved to is. The screens know the file
 *  their marks were made on by the same (see markOf). */
const sameFile = (one: DeskItem, other: DeskItem) =>
  one === other || (one.name === other.name && one.size === other.size);

/**
 * The files a Desk was given, kept with the tab, and how they are changed.
 * Once none of those it had is left, closed or another put in their place,
 * the page starts over with what there is now: the pages typed, the name,
 * the marks and every other choice were made for the files before. The same
 * file chosen again, once it was moved, keeps them.
 */
export function useGiven() {
  const [stored, setStored] = useTabState<Item[]>('items', []);
  const items = useMemo(() => filesOf(stored), [stored]);
  const startAfresh = useContext(StartAfreshContext);
  // The list as it is now: two changes made before the Desk is drawn again
  // each see the other's.
  const now = useRef(items);
  now.current = items;
  /** This page is on its way out: every later change is the next one's. */
  const leaving = useRef(false);

  const changeItems = (change: (now: DeskItem[]) => DeskItem[]) => {
    const before = now.current;
    const next = change(before);
    if (next === before) return;
    now.current = next;
    const replaced =
      before.length > 0 &&
      !next.some((item) => before.some((was) => sameFile(was, item)));
    if (startAfresh && (replaced || leaving.current)) {
      leaving.current = true;
      startAfresh(next.length > 0 ? { items: next } : undefined);
    } else setStored(next);
  };

  /** Keeps only `kept` of the files it was opened with, those it can't take
   *  let go of. Nothing was done with them yet, so it doesn't start over. */
  const keepOnly = (kept: DeskItem[]) => {
    now.current = kept;
    setStored(kept);
  };

  return { items, changeItems, keepOnly };
}
