// The main window's page drawn in macOS's appearance, light or dark, and
// redrawn at once when it changes. Every colour the page uses is a theme
// token, and the root's `dark` class gives each token its dark value (see
// theme.css), so switching is one class on the root. What draws its own
// pixels from those colours, as a canvas does, redraws when the look
// changes (see useAppLook).
import { useSyncExternalStore } from 'react';

import type { AppLook, AppLookApi } from '../shared/appLook';

/** The class on the root that draws the page dark. */
export const DARK_CLASS = 'dark';

/** The root element's classes, as far as the look needs them. */
interface Root {
  classList: { toggle(token: string, force?: boolean): boolean };
}

/** The browser's own word on the appearance, for a page opened without
 *  the app's bridge, as in a plain browser while developing. */
interface ColourScheme {
  matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

/** The look the page is drawn in now, and who redraws when it changes. */
let drawn: AppLook = 'light';
const watchers = new Set<() => void>();

function watchLook(cb: () => void): () => void {
  watchers.add(cb);
  return () => watchers.delete(cb);
}

/** The look the page is drawn in now; a part using it is drawn again when
 *  it changes. */
export function useAppLook(): AppLook {
  return useSyncExternalStore(watchLook, () => drawn);
}

/** Draws `root` in the look macOS is in, now and on every change: from the
 *  app's bridge when there is one, else from the browser's own colour
 *  scheme. Returns a way to stop following it. */
export function followLook(
  root: Root,
  bridge: Partial<AppLookApi> | undefined,
  scheme?: ColourScheme,
): () => void {
  const draw = (look: AppLook) => {
    root.classList.toggle(DARK_CLASS, look === 'dark');
    if (look === drawn) return;
    drawn = look;
    for (const watcher of watchers) watcher();
  };
  if (typeof bridge?.onLook === 'function') return bridge.onLook(draw);
  if (!scheme) {
    draw('light');
    return () => {};
  }
  const follow = () => draw(scheme.matches ? 'dark' : 'light');
  follow();
  scheme.addEventListener('change', follow);
  return () => scheme.removeEventListener('change', follow);
}
