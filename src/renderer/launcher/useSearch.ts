import { useMemo } from 'react';

import { rank } from '../../shared/launcher/rank';
import type { LauncherItem } from '../../shared/launcher/types';

/** The items that match `query`, best first (see shared/launcher/rank.ts). */
export function useSearch(
  query: string,
  items: readonly LauncherItem[],
): LauncherItem[] {
  return useMemo(() => rank(query, items), [query, items]);
}
