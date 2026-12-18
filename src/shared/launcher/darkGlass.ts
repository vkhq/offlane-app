// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's dark glass while macOS is light. The panel's material is
// macOS's dark HUD, which blurs what lies behind it; with macOS light, what
// lies behind is mostly light windows, so the glass under the page's tint
// comes out much lighter than it does with macOS dark, and grey text on it
// falls short of what can be read. Main says when that is so; the
// launcher's CSS draws the tint stronger then, by its own token
// (--launcher-light-desk-tint), which the native launcher is drawn from too.
//
// Pure: no Electron, Node or React here.
import type { SchemeInUse } from 'offlane-core/shared/launcher/schemeList';

/** What the launcher's page is drawn by: the set in use, and whether it is
 *  a dark set over the glass while macOS is light. */
export type DrawnScheme = SchemeInUse & { lightDesk?: true };

/** The set in use, said to be over a light Mac where it is a dark set and
 *  macOS is light. A light set, and any set with macOS dark, is as it is. */
export function overLightDesk(
  inUse: SchemeInUse,
  systemDark: boolean,
): DrawnScheme {
  return inUse.mode === 'dark' && !systemDark
    ? { ...inUse, lightDesk: true }
    : inUse;
}
