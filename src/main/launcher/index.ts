import { app } from 'electron';

import { createPanel, type PanelControl } from './window';

/** What the launcher needs from the rest of main. */
export interface LauncherDeps {
  /** Whether the app has begun quitting, so the panel may really close. */
  isQuitting: () => boolean;
}

/** The running launcher. */
export interface Launcher {
  panel: PanelControl;
}

/**
 * Starts the launcher: its panel, created hidden and kept for the life of
 * the app. macOS only for now, and not in the tests' hidden mode
 * (OFFLANE_HIDDEN=1), which runs with no window on screen.
 */
export function startLauncher(deps: LauncherDeps): Launcher | null {
  if (process.platform !== 'darwin') return null;
  if (!app.isPackaged && process.env.OFFLANE_HIDDEN === '1') return null;
  return { panel: createPanel(deps.isQuitting) };
}
