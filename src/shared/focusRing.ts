// SPDX-License-Identifier: GPL-3.0-or-later
// The colour of the main window's focus ring. Chromium draws the ring as a
// line in that colour with a thin edge round it, white in light and nearly
// black in Dark Mode. Whatever lies behind, a picture too, the line or the
// edge stands out at 3:1 as long as the two are 9:1 on each other. The Mac's
// accent colour is used where it is that strong, and the theme's own colour
// (--color-focus in theme.css) where it isn't.
//
// No Electron, Node or React here: main and the page both load it.
import type { AppLook } from './appLook';

export const APP_ACCENT_IPC = {
  /** main → page: the Mac's accent colour, as the page loads and as it
   *  changes. */
  changed: 'app-accent',
} as const;

/** The edge Chromium draws round the ring, in each look. */
export const RING_EDGE: Record<AppLook, string> = {
  light: '#ffffff',
  dark: '#101010',
};

/** How strong the line must be on its edge, for one of them to reach 3:1
 *  on anything. */
export const RING_CONTRAST = 9;

/** An accent colour as macOS gives it, RRGGBBAA, as #rrggbb; null for
 *  anything else. */
export function accentOf(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^[0-9a-f]{8}$/i.test(raw)) return null;
  return `#${raw.slice(0, 6).toLowerCase()}`;
}

/** WCAG's relative luminance of a colour written as #rrggbb. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast between two luminances. */
export function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The accent to draw the ring in, in a look; null where it is too weak, or
 *  isn't known, and the theme's own colour is used. */
export function ringAccent(accent: string | null, look: AppLook) {
  if (accent === null) return null;
  const strong =
    contrast(luminance(accent), luminance(RING_EDGE[look])) >= RING_CONTRAST;
  return strong ? accent : null;
}

/** The main window's way to the accent colour, as its preload offers it. */
export interface AppAccentApi {
  /** Calls `cb` with the accent colour once main has said it, and on every
   *  change. Returns an unsubscribe. */
  onAccent(cb: (accent: string) => void): () => void;
}
