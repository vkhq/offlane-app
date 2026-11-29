import { useEffect, useMemo, useRef, useState } from 'react';

import type { FrecencyTable } from '../../shared/launcher/frecency';
import { byScore, rankScored, suggestScored } from '../../shared/launcher/rank';
import type { LauncherItem, ScoredItem } from '../../shared/launcher/types';

/** What use has taught the launcher, as main sends it on each show. */
export interface Learnt {
  frecency: FrecencyTable;
  affinity: Record<string, FrecencyTable>;
}

/** How many rows the panel shows. */
const ROWS = 8;

/** Main's answer, and whether it was for a query or for nothing typed. */
interface MainAnswer {
  typed: boolean;
  items: ScoredItem[];
}

/**
 * What main finds for `query`: the apps that match, or with nothing typed
 * the apps used most. Asked on every change of query, and again whenever
 * `learnt` changes (on each show, and after Reset Ranking). An answer to an
 * older request is dropped; until the new one comes, the last answer for
 * the same mode (typed or not) stands, so app rows don't blink out on each
 * keystroke.
 */
export function useMainResults(query: string, learnt: Learnt): ScoredItem[] {
  const [answer, setAnswer] = useState<MainAnswer>({
    typed: false,
    items: [],
  });
  const latest = useRef(0);
  const typed = query.trim() !== '';

  useEffect(() => {
    const requestId = ++latest.current;
    window.launcher
      .search({ requestId, query })
      .then((response) => {
        if (response.requestId !== latest.current) return;
        setAnswer({ typed, items: response.items });
      })
      .catch((error) => console.error('[launcher] search failed:', error));
  }, [query, typed, learnt]);

  return answer.typed === typed ? answer.items : [];
}

/** The items that match `query`, best first (see shared/launcher/rank.ts):
 *  the page's tools and commands and main's apps, ranked by the same rule
 *  and merged by score, lifted by what was used often and lately, and what
 *  this query led to before. */
export function useSearch(
  query: string,
  items: readonly LauncherItem[],
  learnt: Learnt,
  fromMain: ScoredItem[],
): LauncherItem[] {
  return useMemo(() => {
    const local = rankScored(query, items, { ...learnt, now: Date.now() });
    return [...local, ...fromMain]
      .sort(byScore)
      .slice(0, ROWS)
      .map(({ item }) => item);
  }, [query, items, learnt, fromMain]);
}

/**
 * What to show before anything is typed: the items used most (frecency),
 * main's apps among them, first; then `defaults` not already among them, up
 * to 8. With nothing used yet, that is just the defaults; after the first
 * few uses the panel isn't left nearly empty.
 */
export function useSuggestions(
  items: readonly LauncherItem[],
  learnt: Learnt,
  defaults: LauncherItem[],
  fromMain: ScoredItem[],
): LauncherItem[] {
  return useMemo(() => {
    const local = suggestScored(items, learnt.frecency, Date.now(), ROWS);
    const used = [...local, ...fromMain]
      .sort((a, b) => b.score - a.score || byScore(a, b))
      .map(({ item }) => item);
    const shown = new Set(used.map((item) => item.id));
    const fill = defaults.filter((item) => !shown.has(item.id));
    return [...used, ...fill].slice(0, ROWS);
  }, [items, learnt, defaults, fromMain]);
}
