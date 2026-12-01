import { useEffect, useRef } from 'react';

import { readTabValue } from '../tabState';
import type { Item } from '../toolkit/DropZone';

/** Where a page's results are (see RunSection). */
const RESULTS = '[data-results]';

/** Whether a key press is ⌘⇧K: the launcher, from inside the window. */
export const isLauncherKey = (press: {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
}) =>
  press.code === 'KeyK' &&
  press.metaKey &&
  press.shiftKey &&
  !press.ctrlKey &&
  !press.altKey &&
  !press.repeat;

/**
 * ⌘⇧K anywhere in the window opens the launcher holding what is in front:
 * what the page's last run made, while one of its results has the focus,
 * else the files the page holds; with neither, the launcher on its own.
 * Main looks each up in its own records, by job or token.
 */
export function useOpenLauncher(tab: { id: string; path: string }) {
  const latest = useRef(tab);
  latest.current = tab;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isLauncherKey(event)) return;
      const api = window.windowActions;
      if (!api) return;
      event.preventDefault();
      const { id, path } = latest.current;
      const pathname = path.split('?')[0];
      const inResults =
        document.activeElement instanceof Element &&
        document.activeElement.closest(RESULTS) !== null;
      const rounds = readTabValue(id, pathname, 'rounds') as
        | { ids?: unknown }[]
        | undefined;
      const jobs =
        inResults && Array.isArray(rounds?.[0]?.ids)
          ? (rounds[0].ids as unknown[]).filter(
              (one): one is string => typeof one === 'string',
            )
          : [];
      const held = readTabValue(id, pathname, 'items');
      const items = Array.isArray(held)
        ? (held as Item[]).filter((item) => typeof item !== 'string')
        : [];
      api
        .openLauncher({ jobs, items })
        .catch((error: unknown) =>
          console.warn('The launcher couldn’t be opened:', error),
        );
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
