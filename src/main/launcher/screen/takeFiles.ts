// SPDX-License-Identifier: GPL-3.0-or-later
// Files opened with Offlane (Finder's Open With, a drop on the Dock icon)
// go to the launcher in use: the app's own panel, or, while the app has
// stood down for the native launcher, the panel the core shows on the
// screen of the moment. Where neither takes them, the main window opens, so
// they are never dropped without a word.
// No Electron import: the panel and the link are passed in, so unit tests
// drive this with fakes.
import type { LauncherLink } from './link';

/** What taking files needs of the launcher's screen. */
export interface TakeDeps {
  /** The app's own panel, while there is one. */
  panel: { isVisible: () => boolean; show: () => void } | null;
  /** Whether the app has stood down for the native launcher. */
  standing: boolean;
  link: Pick<LauncherLink, 'holdFiles' | 'showHolding' | 'say'>;
}

/**
 * Shows a launcher's panel holding these files; whether one took them.
 * Rejects when the core couldn't be asked, which counts as not taken.
 */
export function takeFiles(files: string[], deps: TakeDeps): Promise<boolean> {
  const { panel, link } = deps;
  if (panel) {
    if (!panel.isVisible()) panel.show();
    // The panel shows already: a file it couldn't hold is said in it.
    link
      .holdFiles(files, 'dock')
      .catch((error: unknown) =>
        link.say(error instanceof Error ? error.message : String(error)),
      );
    return Promise.resolve(true);
  }
  if (!deps.standing) return Promise.resolve(false);
  return link.showHolding(files);
}

/**
 * Hands files opened with Offlane to the launcher, waiting for its answer,
 * and opens the main window instead when it didn't take them or couldn't
 * be asked. Never rejects.
 */
export async function handOpenedFiles(
  files: string[],
  take: ((files: string[]) => Promise<boolean>) | null,
  openWindow: () => void,
): Promise<void> {
  let taken = false;
  try {
    taken = take ? await take(files) : false;
  } catch (error) {
    console.warn('[launcher] Opened files couldn’t be handed over:', error);
  }
  if (!taken) openWindow();
}
