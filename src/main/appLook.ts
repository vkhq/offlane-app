// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the main window's page in step with macOS's appearance (see
// shared/appLook.ts). No Electron values: whether macOS is dark, and the
// page to tell, are passed in, so unit tests can load it.
import type { AppLook } from '../shared/appLook';

/** What the main window's look is read from and told to. */
export interface AppLookDeps {
  /** Whether macOS is in its dark appearance now. */
  systemDark: () => boolean;
  /** Tells the main window's page its look; does nothing if there is no
   *  window, or its page is gone. */
  tell: (look: AppLook) => void;
}

export class AppLookKeeper {
  /** What the page was last told; null until it has been. */
  private told: AppLook | null = null;

  constructor(private readonly deps: AppLookDeps) {}

  /** The look macOS is in now, which a new window is made in. */
  now(): AppLook {
    return this.deps.systemDark() ? 'dark' : 'light';
  }

  /** macOS may have gone dark or light: the page is told only if the look
   *  is not what it was last told, as the notice can come more than once
   *  for one change. */
  systemChanged(): void {
    if (this.now() !== this.told) this.tell();
  }

  /** The page loaded, or loaded again: it is told the look as it is now,
   *  whatever it was told before, as a reloaded page has forgotten it and
   *  its window's arguments may be from an older look. */
  pageLoaded(): void {
    this.tell();
  }

  private tell(): void {
    const look = this.now();
    this.told = look;
    this.deps.tell(look);
  }
}
