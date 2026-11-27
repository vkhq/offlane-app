import { app, type BrowserWindow } from 'electron';

import type { ExternalTools } from '../engine/external';
import { DEFAULT_HOTKEY, registerHotkey } from './hotkey';
import { registerLauncherIpc } from './ipc';
import { createPanel, launcherOrigin, type PanelControl } from './window';

/** What the launcher needs from the rest of main. */
export interface LauncherDeps {
  /** Whether the app has begun quitting, so the panel may really close. */
  isQuitting: () => boolean;
  /** Programs the person installed: Download Video is listed only when
   *  yt-dlp is turned on. */
  externalTools: ExternalTools;
  /** The main window, where a picked tool opens; null once it's closed. */
  getMainWindow: () => BrowserWindow | null;
  /** Opens the main window again after it was closed. */
  createMainWindow: () => void;
}

/** The running launcher. */
export interface Launcher {
  panel: PanelControl;
  /** Whether the hotkey was registered; false when another app holds it. */
  hotkeyOk: boolean;
}

/**
 * Starts the launcher: its panel, created hidden and kept for the life of
 * the app, its messages to and from the page, and the hotkey that shows
 * and hides it. macOS only for now, and
 * not in the tests' hidden mode (OFFLANE_HIDDEN=1), which runs with no
 * window on screen.
 */
export function startLauncher(deps: LauncherDeps): Launcher | null {
  if (process.platform !== 'darwin') return null;
  if (!app.isPackaged && process.env.OFFLANE_HIDDEN === '1') return null;
  const panel = createPanel(deps.isQuitting);
  registerLauncherIpc({
    panel,
    externalTools: deps.externalTools,
    getMainWindow: deps.getMainWindow,
    createMainWindow: deps.createMainWindow,
    launcherOrigin: launcherOrigin(),
  });
  const { ok } = registerHotkey(DEFAULT_HOTKEY, () => panel.toggle());
  // Until Settings can say so, the log is the only sign.
  if (!ok) {
    console.warn(
      `[launcher] Couldn't register ${DEFAULT_HOTKEY}: another app holds it, ` +
        'or macOS refused it. The launcher has no hotkey this session.',
    );
  }
  return { panel, hotkeyOk: ok };
}
