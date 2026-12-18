// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's dark glass while macOS is light. The panel's material is
// macOS's dark HUD, which blurs what lies behind it; with macOS light, what
// lies behind is mostly light windows, so the glass under the page's tint
// comes out much lighter than it does with macOS dark (measured #5c5c5b
// against #3c3c3a), and grey text on it falls short of what can be read.
// So a dark set is drawn with a stronger tint then.
//
// Pure: no Electron, Node or React here.
import { rgbaOf, withAlpha } from 'offlane-core/shared/launcher/scheme';
import { BUILT_IN_SCHEMES } from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  type SchemeInUse,
  type SchemeState,
  schemeWithId,
} from 'offlane-core/shared/launcher/schemeList';

/**
 * How much of the glass a dark set's tint covers, at least, while macOS is
 * light: as much as Increase Contrast's. Over what the glass lets through
 * then (about #d4d4d4, worked back from the measure above), grey text has
 * 6.2:1 on the panel, 5:1 on the selected row and 4.6:1 on the footer's
 * bar, where it had 3.6:1 on the panel at the launcher's own 0.6.
 */
export const LIGHT_DESK_TINT = 0.85;

/**
 * What the launcher is drawn by, `inUse` as the core worked it out, once
 * the glass is allowed for: a dark set while macOS is light has its tint
 * made at least LIGHT_DESK_TINT strong. The launcher's own colours, which
 * its CSS has, are then given as the set they are, so that their tint can
 * be changed too. A tint already that strong, and a light set, are left as
 * they are.
 */
export function overLightDesk(
  inUse: SchemeInUse,
  state: SchemeState,
  systemDark: boolean,
): SchemeInUse {
  if (inUse.mode !== 'dark' || systemDark) return inUse;
  const colours =
    inUse.colours ??
    (schemeWithId(state, state.chosen) ?? BUILT_IN_SCHEMES[0]).dark;
  if (rgbaOf(colours.tint).a >= LIGHT_DESK_TINT) return inUse;
  return {
    mode: 'dark',
    colours: { ...colours, tint: withAlpha(colours.tint, LIGHT_DESK_TINT) },
  };
}
