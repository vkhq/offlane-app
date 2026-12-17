// SPDX-License-Identifier: GPL-3.0-or-later
// A show of the launcher's panel asked for before there is a panel: a link
// to the launcher that started the app, or came just as the app's own
// launcher took over from the native one. The panel is only made once the
// core turns the launcher on, so the show is held until then, a little
// while at most. One is held, not a list: a later ask replaces it, and it
// is carried out once. No Electron import, so unit tests can load it.

/** How long a show waits for the panel before it is dropped. */
export const PENDING_SHOW_MS = 10_000;

/** What holding a show needs: a clock, and somewhere to say it was
 *  dropped. */
export interface PendingShowDeps {
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  log: (line: string) => void;
  /** How long it waits; PENDING_SHOW_MS unless given. */
  limitMs?: number;
}

export class PendingShow {
  /** The timer that drops the show held; null while none is. */
  private timer: unknown = null;

  constructor(private readonly deps: PendingShowDeps) {}

  /** Whether a show is held now. */
  pending(): boolean {
    return this.timer !== null;
  }

  /** Holds a show until the panel is made, in place of any held. */
  ask(): void {
    this.cancel();
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      this.deps.log(
        '[launcher] The launcher wasn’t ready in time; it wasn’t shown.',
      );
    }, this.deps.limitMs ?? PENDING_SHOW_MS);
  }

  /** The panel has been made: the show held, if any, is carried out now,
   *  and only now. */
  ready(show: () => void): void {
    if (this.timer === null) return;
    this.cancel();
    show();
  }

  /** Lets go of the show held, if any, without carrying it out. */
  cancel(): void {
    if (this.timer === null) return;
    this.deps.clearTimer(this.timer);
    this.timer = null;
  }
}
