import { useMemo } from 'react';

import type { FrecencyTable } from '../../shared/launcher/frecency';
import { rank, suggest } from '../../shared/launcher/rank';
import type { LauncherItem } from '../../shared/launcher/types';

/** What use has taught the launcher, as main sends it on each show. */
export interface Learnt {
  frecency: FrecencyTable;
  affinity: Record<string, FrecencyTable>;
}

/** The items that match `query`, best first (see shared/launcher/rank.ts):
 *  tools and app commands ranked together, as `items` holds both, lifted
 *  by what was used often and lately, and what this query led to before. */
export function useSearch(
  query: string,
  items: readonly LauncherItem[],
  learnt: Learnt,
): LauncherItem[] {
  return useMemo(
    () => rank(query, items, { ...learnt, now: Date.now() }),
    [query, items, learnt],
  );
}

/** How many suggestions the panel shows. */
const SUGGESTIONS = 8;

/**
 * What to show before anything is typed: the items used most (frecency)
 * first, then `defaults` not already among them, up to 8. With nothing used
 * yet, that is just the defaults; after the first few uses the panel isn't
 * left nearly empty.
 */
export function useSuggestions(
  items: readonly LauncherItem[],
  learnt: Learnt,
  defaults: LauncherItem[],
): LauncherItem[] {
  return useMemo(() => {
    const used = suggest(items, learnt.frecency, Date.now(), SUGGESTIONS);
    const shown = new Set(used.map((item) => item.id));
    const fill = defaults.filter((item) => !shown.has(item.id));
    return [...used, ...fill].slice(0, SUGGESTIONS);
  }, [items, learnt, defaults]);
}
