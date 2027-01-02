// SPDX-License-Identifier: GPL-3.0-or-later
// The app's own way out: what each of Electron's events does as the app
// quits, and the same once a new version is to be installed. Ending the core
// and asking the person come before this (see quitting.ts). No Electron
// import, so unit tests can load it.
//
// Quit in the Dock's menu comes as a quit too, but only puts the app's windows
// away, as ⌘Q does: the launcher lives in this process and carries on.
//
// An update quits the other way round. Electron's `quitAndInstall` closes
// every window first; once all have closed it hands over to the installer,
// which writes what it needs and then quits the app, so `before-quit` comes
// last. A window that only hides when closed would stop it for good, and
// ending the app as the last window closes would cut the hand-over off. So
// the app is made ready first (`forUpdate`): every window may close, the core
// is let go of already, and the events then leave the rest to Electron.
import { waitAtMost } from './quitting';

/** How long the installer has, from when it is called, to quit the app. It
 *  takes a second or so; this is only so that an installer that fails never
 *  leaves Offlane running with no window and no core. */
export const INSTALL_WITHIN_MS = 60_000;

/** An Electron event that can be called off. */
type Held = { preventDefault(): void };

export interface LeavingDeps {
  /** Whether the quit that has just come is Quit in the Dock's menu, and the
   *  app has started far enough to carry on without its windows. */
  onlyWindows(): boolean;
  /** Puts the app's windows and its Dock icon away, as ⌘Q does. */
  closeWindows(): void;
  /** Stops the core's work (in this process), or lets go of the core (over
   *  its socket). */
  leaveCore(): Promise<void>;
  /** Holds the quit while the page has something to save, and asks `again`
   *  after (see PageSaves.hold). */
  holdForPage(event: Held, again: () => void): boolean;
  /** What the app lets go of before its windows close. */
  begin(): void;
  quitApp(): void;
  exitApp(): void;
  /** The longest an ordinary quit may take. */
  quitWithinMs: number;
  /** Whether the app quits when its last window closes: not on macOS. */
  endsWithWindows: boolean;
  /** For tests. */
  installWithinMs?: number;
  log?: (line: string) => void;
}

/** Whether the app is quitting, and how it goes. One for the app. */
export class Leaving {
  readonly #deps: LeavingDeps;
  readonly #log: (line: string) => void;
  /** Once before-quit has come, or the app is ready for an update. */
  #quitting = false;
  #forUpdate = false;
  /** Once the core has been stopped or let go of. */
  #coreLeft = false;
  /** Ends the app if quitting takes too long, from when it was first
   *  asked. */
  #by: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: LeavingDeps) {
    this.#deps = deps;
    this.#log = deps.log ?? ((line) => console.error(`[quit] ${line}`));
  }

  /** Whether the app is quitting, so its windows may really close. */
  get quitting(): boolean {
    return this.#quitting;
  }

  /**
   * Makes the app ready for the installer: the core is let go of, and every
   * window may close from now on. False when the app is quitting already;
   * the installer mustn't be called then. There is no way back after true.
   */
  async forUpdate(): Promise<boolean> {
    if (this.#askedToQuit()) return false;
    await this.#leaveCore();
    // Logging out, say, may have begun a quit of its own meanwhile.
    if (this.#askedToQuit()) return false;
    this.#coreLeft = true;
    this.#forUpdate = true;
    this.#endWithin(this.#deps.installWithinMs ?? INSTALL_WITHIN_MS);
    this.#begin();
    return true;
  }

  /** `before-quit`: quitting begins, with the screen's part. For an update
   *  that was done already, and Electron goes on. */
  beforeQuit(event: Held): void {
    if (this.#quitting) return;
    // Called off before anything of a quit begins. One that is waiting for
    // the page already goes on as the quit it is.
    if (!this.#askedToQuit() && this.#deps.onlyWindows()) {
      event.preventDefault();
      this.#deps.closeWindows();
      return;
    }
    // However the steps go, the app is gone soon after it is asked to quit:
    // never a closed window with the app still in the Dock.
    if (!this.#by) this.#endWithin(this.#deps.quitWithinMs);
    // The page's last change is saved first, while its window is there.
    if (this.#deps.holdForPage(event, () => this.#deps.quitApp())) return;
    this.#begin();
  }

  /**
   * `window-all-closed`. Quitting, Electron closes the windows and quits
   * without this event; it comes anyway when the quit began with a SIGTERM
   * (as `npm start` sends to restart the app once main is rebuilt, and macOS
   * at logout), and Electron may then go no further. The core still stops as
   * it would have, then the app ends.
   */
  windowAllClosed(): void {
    // For an update it comes just before Electron calls the installer, which
    // hasn't been handed anything yet: ending the app here would stop it.
    if (this.#forUpdate) return;
    if (this.#quitting) this.#leaveThenExit();
    else if (this.#deps.endsWithWindows) this.#deps.quitApp();
  }

  /**
   * `will-quit`: the windows have closed, and the core is stopped or let go
   * of, then the app ends. It ends with exit rather than quit: a quit asked
   * for while this one is held is ignored, and the app would go on waiting.
   * Once the core is let go of, as for an update, Electron ends
   * the app itself.
   */
  willQuit(event: Held): void {
    if (this.#coreLeft) return;
    event.preventDefault();
    this.#leaveThenExit();
  }

  /** Whether a quit was asked for, even one still waiting for the page. */
  #askedToQuit(): boolean {
    return this.#quitting || this.#by !== undefined;
  }

  #begin(): void {
    this.#quitting = true;
    this.#deps.begin();
  }

  #endWithin(ms: number): void {
    this.#by = setTimeout(() => {
      this.#log(`still running after ${ms} ms; exiting`);
      this.#deps.exitApp();
    }, ms);
  }

  async #leaveCore(): Promise<void> {
    const ms = this.#deps.quitWithinMs;
    const left = this.#deps.leaveCore().catch((error: unknown) => {
      this.#log(`the core couldn’t be let go of: ${String(error)}`);
    });
    if ((await waitAtMost(left, ms)) === 'late') {
      this.#log(`the core wasn’t let go of in ${ms} ms`);
    }
  }

  #leaveThenExit(): void {
    void this.#leaveCore().then(() => {
      this.#coreLeft = true;
      this.#deps.exitApp();
    });
  }
}
