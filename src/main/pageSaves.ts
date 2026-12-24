// SPDX-License-Identifier: GPL-3.0-or-later
// Whether the main window's page still has something to save to History. It
// saves a moment after the last change, so a window closed at once after one
// would take the change with it: the window waits for the page first, but
// never for long. No Electron import, so unit tests can load it.

/** The longest a window waits for its page's saves. */
export const SAVES_WITHIN_MS = 2000;

export class PageSaves {
  #held = false;
  #wait: Promise<void> | null = null;
  #settled: (() => void) | null = null;
  readonly #within: number;

  constructor(within = SAVES_WITHIN_MS) {
    this.#within = within;
  }

  /** The page said whether it has something to save; or it is gone, and has
   *  nothing more. */
  set(held: boolean): void {
    this.#held = held;
    if (!held) this.#settled?.();
  }

  /** Done once the page has nothing to save, or has taken too long, after
   *  which it isn't waited for again until it has saved. */
  settled(): Promise<void> {
    if (!this.#held) return Promise.resolve();
    this.#wait ??= new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(late);
        this.#held = false;
        this.#wait = null;
        this.#settled = null;
        resolve();
      };
      const late = setTimeout(done, this.#within);
      this.#settled = done;
    });
    return this.#wait;
  }

  /**
   * Holds a window's closing, or the app's quitting, while the page has
   * something to save, and asks for it `again` after. Nothing is held when
   * there is nothing to wait for.
   */
  hold(event: { preventDefault(): void }, again: () => void): boolean {
    if (!this.#held) return false;
    event.preventDefault();
    void this.settled().then(again);
    return true;
  }
}
