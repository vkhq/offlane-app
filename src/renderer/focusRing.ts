// SPDX-License-Identifier: GPL-3.0-or-later
// The main window's focus ring in the Mac's accent colour, where that is
// strong enough in the look the page is drawn in (see shared/focusRing.ts).
import type { AppLook, AppLookApi } from '../shared/appLook';
import { type AppAccentApi, ringAccent } from '../shared/focusRing';

/** The theme's token the ring is drawn in. */
const TOKEN = '--color-focus';

/** The root element's style, as far as the ring needs it. */
interface Root {
  style: {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): unknown;
  };
}

/** Gives the ring the Mac's accent colour where it passes, now and as the
 *  accent or the look changes, and the theme's own colour elsewhere. Without
 *  the app's bridge, the theme's own. Returns a way to stop. */
export function followAccent(
  root: Root,
  bridge: Partial<AppLookApi & AppAccentApi> | undefined,
): () => void {
  if (!bridge?.onLook || !bridge.onAccent) return () => {};
  let look: AppLook = 'light';
  let accent: string | null = null;
  const draw = () => {
    const colour = ringAccent(accent, look);
    if (colour) root.style.setProperty(TOKEN, colour);
    else root.style.removeProperty(TOKEN);
  };
  const stops = [
    bridge.onLook((next) => {
      look = next;
      draw();
    }),
    bridge.onAccent((next) => {
      accent = next;
      draw();
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
