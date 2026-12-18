// SPDX-License-Identifier: GPL-3.0-or-later
// The main window's colours follow macOS's appearance, light or dark, as
// they change. The app's own native look stays light (the launcher's light
// colour scheme is drawn on it), so the page can't learn macOS's appearance
// from the browser: main reads it and tells the page. The window is made
// knowing the look it opens in, so its first frame is already right, and is
// told each change after that.
//
// No Electron, Node or React here: both sides load it.

/** The look the main window is drawn in. */
export type AppLook = 'light' | 'dark';

/** Main telling the main window's page the look it is to be drawn in now. */
export const APP_LOOK_IPC = 'app-look';

/** The argument a new main window is made with, naming its first look. */
const LOOK_ARG = '--offlane-look=';

/** The look as main sent it: one of the two names, exactly; else null. */
export function appLookOf(raw: unknown): AppLook | null {
  return raw === 'light' || raw === 'dark' ? raw : null;
}

/** The argument that gives a new window its first look. */
export function appLookArg(look: AppLook): string {
  return `${LOOK_ARG}${look}`;
}

/** The look a window was made with, from its arguments; null if none. */
export function appLookFromArgs(args: readonly string[]): AppLook | null {
  const given = args.findLast((arg) => arg.startsWith(LOOK_ARG));
  return given === undefined ? null : appLookOf(given.slice(LOOK_ARG.length));
}

/** The main window's way to its look, as its preload offers it. */
export interface AppLookApi {
  /** Calls `cb` with the look now, and again on each change. Returns an
   *  unsubscribe. */
  onLook(cb: (look: AppLook) => void): () => void;
}
