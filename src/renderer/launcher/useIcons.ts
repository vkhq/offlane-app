import { useEffect, useState } from 'react';

import type { LauncherItem } from '../../shared/launcher/types';

/** The most keys one `launcher:icons` call may carry. */
const BATCH = 30;

/** Icons fetched this session, by key: the page lives as long as the app,
 *  so a row's icon is asked for once. */
const icons = new Map<string, string>();
/** Keys asked for and not answered yet, so a re-render doesn't ask again. */
const asked = new Set<string>();
/** Keys main had no icon for: not asked again this session. */
const none = new Set<string>();

/**
 * The data: URL of each shown row's cached icon, by key. Rows are asked for
 * as they show (the list holds at most a screenful, all on screen), in one
 * call per 30; until an icon comes, its row keeps a plain tile.
 */
export function useIcons(items: LauncherItem[]): ReadonlyMap<string, string> {
  // Bumped when icons arrive, to draw them.
  const [, setVersion] = useState(0);

  useEffect(() => {
    const missing = [
      ...new Set(
        items.flatMap((item) =>
          item.icon &&
          !icons.has(item.icon.key) &&
          !asked.has(item.icon.key) &&
          !none.has(item.icon.key)
            ? [item.icon.key]
            : [],
        ),
      ),
    ];
    if (missing.length === 0) return;
    for (let start = 0; start < missing.length; start += BATCH) {
      const keys = missing.slice(start, start + BATCH);
      for (const key of keys) asked.add(key);
      window.launcher
        .icons(keys)
        .then((found) => {
          for (const key of keys) {
            const url = found[key];
            if (url) icons.set(key, url);
            else none.add(key);
          }
          setVersion((version) => version + 1);
        })
        // A failed call is asked again when the rows next change.
        .catch((error) => console.error('[launcher] icons failed:', error))
        .finally(() => keys.forEach((key) => asked.delete(key)));
    }
  }, [items]);

  return icons;
}
