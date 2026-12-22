// SPDX-License-Identifier: GPL-3.0-or-later
// The glass of the launcher's windows: macOS's material, light or dark, as
// the colour set in use is. This is its one owner: every launcher window is
// given its glass here as it is made, and each still open is given the
// other one when the set's mode changes, in place, so nothing a window
// holds is lost: what is typed, what is held, the tray's files.
//
// No Electron values: how a window is given an appearance is passed in, so
// unit tests load this as it is.
import type { BrowserWindow } from 'electron';

import type { SchemeMode } from 'offlane-core/shared/launcher/scheme';
import { canSetAppearance, setWindowAppearance } from './appearance';

/** What is used of a window: its handle, and when it has gone. */
export type GlassWindow = Pick<
  BrowserWindow,
  'getNativeWindowHandle' | 'isDestroyed' | 'once'
>;

export interface GlassDeps {
  /** Gives one window an appearance of its own; whether it took it. */
  set: (window: GlassWindow, look: SchemeMode) => boolean;
  /** Whether a window can be made light as well as dark. Where it can't,
   *  a window made dark can't be made light again, so the glass stays as
   *  it was first made. */
  canChange: () => boolean;
}

const NATIVE: GlassDeps = {
  set: (window, look) => setWindowAppearance(window, look),
  canChange: () => canSetAppearance(),
};

export class LauncherGlass {
  /** The glass the windows have; dark, as the launcher's own colours are
   *  drawn on, until it is said. */
  private current: SchemeMode = 'dark';
  /** Whether it has been said yet: the pages are drawn as if on matching
   *  glass until then. */
  private said = false;
  /** Every window given its glass and not yet closed. */
  private readonly windows = new Set<GlassWindow>();

  constructor(private readonly deps: GlassDeps = NATIVE) {}

  /** The glass the windows have, once it has been said. */
  mode(): SchemeMode | undefined {
    return this.said ? this.current : undefined;
  }

  /** Gives a window just made the glass, and keeps it to it until it has
   *  closed. */
  readonly dress = (window: GlassWindow): void => {
    this.deps.set(window, this.current);
    if (this.windows.has(window)) return;
    this.windows.add(window);
    window.once('closed', () => this.windows.delete(window));
  };

  /**
   * The set in use is of this mode: every window gets its glass, shown or
   * hidden, without being shown, focused or made again, and each made
   * after this is made with it. The first time is as the app starts, when
   * the glass is said whether or not it can be changed later. Whether the
   * glass is this mode's now.
   */
  follow(mode: SchemeMode): boolean {
    const first = !this.said;
    this.said = true;
    if (mode === this.current) return true;
    if (!first && !this.deps.canChange()) return false;
    this.current = mode;
    for (const window of this.windows) {
      if (window.isDestroyed()) this.windows.delete(window);
      else this.deps.set(window, mode);
    }
    return true;
  }
}

/**
 * Keeps the glass to the mode of the colour set in use from now on:
 * Settings' Appearance was changed, or macOS went dark or light under
 * Match macOS. Called before anything else listens to the schemes, so the
 * glass has changed by the time a page is told what to draw by: its tint
 * is then the set's own, not the nearly solid one drawn over glass of the
 * other appearance. Returns a function that stops it.
 */
export function glassFollowsSchemes(
  glass: LauncherGlass,
  schemes: {
    mode: () => SchemeMode;
    onChange: (listener: () => void) => () => void;
  },
): () => void {
  return schemes.onChange(() => {
    // Not before the windows' first glass is said, as the app starts.
    if (glass.mode() !== undefined) glass.follow(schemes.mode());
  });
}

/** Gives a window just made the launcher's glass (see LauncherGlass). */
export type Dress = (window: GlassWindow) => void;

/** The dark glass alone, as the launcher's own colours are drawn on: for a
 *  window made where no glass is kept. */
export const dressDark: Dress = (window) => {
  setWindowAppearance(window, 'dark');
};
