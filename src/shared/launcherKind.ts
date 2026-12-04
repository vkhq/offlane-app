// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher's choice between the two launchers: Classic, the
// panel the app draws itself, and Native, the Swift app shipped inside
// Offlane.app. Both are faces of the same launcher in the core, so the
// choice changes only which one draws it and holds its hotkeys; never what
// it finds or keeps.
//
// No Electron, Node or React here: both sides load it.

export const LAUNCHER_KIND_IPC = {
  get: 'launcher-kind:get',
  set: 'launcher-kind:set',
} as const;

/** Which launcher draws the launcher. */
export type LauncherKind = 'classic' | 'native';

/** What a new install, or anything unreadable, gets. */
export const DEFAULT_LAUNCHER_KIND: LauncherKind = 'classic';

/** The choice, as Settings › Launcher shows it. */
export type LauncherKindView = {
  /** The one in use now. */
  kind: LauncherKind;
  /** Whether this copy of Offlane has the native launcher, and runs it:
   *  the row is shown only then. */
  offered: boolean;
};

/** The choice as the page may give it: one of the two names, exactly. */
export function launcherKindOf(raw: unknown): LauncherKind {
  if (raw !== 'classic' && raw !== 'native') {
    throw new Error('Invalid request');
  }
  return raw;
}

/** Settings › Launcher's way to the choice, as the main window's preload
 *  offers it. */
export interface LauncherKindApi {
  get(): Promise<LauncherKindView>;
  /** Switches to `kind`; answers how it then stands, or throws, saying
   *  why, with the launcher left as it was. */
  set(kind: LauncherKind): Promise<LauncherKindView>;
}
