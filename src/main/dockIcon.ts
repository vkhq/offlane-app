// SPDX-License-Identifier: GPL-3.0-or-later
// Whether the app has its Dock icon now. No Electron import, so unit tests
// can load it.

export interface DockGiven {
  /** The main window is open. */
  window: boolean;
  /** ⌘Q put the app's windows away. */
  putAway: boolean;
  /** The launcher can be opened with its hotkey. */
  reachable: boolean;
  /** The launcher is open, and would close if it lost the keyboard, or has
   *  the keyboard now. */
  launcherInUse: boolean;
}

/**
 * What to do with the Dock icon. It is the window's, so without one it
 * goes; but not from under a launcher in use. As an app's Dock icon goes,
 * macOS takes the keyboard from the app, and the launcher would close with
 * what is typed in it. A window that closes late, once its page has saved,
 * can find the launcher opened meanwhile: the icon then waits, and goes as
 * the launcher does.
 */
export function dockDoes(given: DockGiven): 'show' | 'hide' | 'wait' {
  if (given.window || !(given.putAway || given.reachable)) return 'show';
  return given.launcherInUse ? 'wait' : 'hide';
}
