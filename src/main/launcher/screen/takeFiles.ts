// SPDX-License-Identifier: GPL-3.0-or-later
// Files opened with Offlane (Finder's Open With, a drop on the Dock icon)
// go to the launcher in use: the app's own panel, or, while the app has
// stood down for the native launcher, the panel the core shows on the
// screen of the moment. Where neither takes them, the main window opens, so
// they are never dropped without a word. That is also why a start of the
// app because files were opened doesn't open the window by itself.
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

/** What was waiting as the app started, for deciding whether its main window
 *  opens then. */
export interface StartWaiting {
  /** Started in the background, at login: only the launcher. */
  background: boolean;
  /** Files opened with Offlane. */
  files: boolean;
  /** A link into the app. */
  link: boolean;
  /** Offlane opened again, from the Finder, Spotlight or the Dock. */
  reopen: boolean;
  /** A page of the main window a launcher opened, passed on by the core. */
  page: boolean;
  /** A link to the launcher, which shows the launcher, not the window. */
  launcher: boolean;
}

/**
 * Whether the main window opens as the app starts. A start only because
 * files were opened with Offlane leaves it to `handOpenedFiles`, so files a
 * launcher took don't also bring up the window, and so does a start only
 * because of a link to the launcher, as the person asked for the launcher;
 * anything else that would show it (another link, Offlane opened again, a
 * page to open) still does.
 */
export function windowAtStart(waiting: StartWaiting): boolean {
  if (waiting.background) return false;
  return (
    (!waiting.files && !waiting.launcher) ||
    waiting.link ||
    waiting.reopen ||
    waiting.page
  );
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
