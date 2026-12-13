// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher's windows give back while they stay hidden, where an
// experiment asks for it (see ../../experiments.ts): the panel's page is
// throttled again after a while, the panel's and the pill's material is
// dropped, and the pill's window is let go of once no run has used it for
// a while. Apart from the windows, so the unit tests run it with a fake
// clock; with every experiment off, none of it does anything.

/** How long the panel stays hidden before its page is throttled again. */
export const THROTTLE_AFTER_MS = 30_000;

/** How long the pill stays hidden before its window is let go of. */
export const PILL_IDLE_MS = 5 * 60_000;

/** Timers, real or a test's fake. */
export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A hidden window's savings, told as it hides and before it shows. */
export interface HiddenSaving {
  /** The window has just hidden. */
  hidden(): void;
  /** The window is about to show: what was given back is taken again,
   *  before its page draws. */
  showing(): void;
  /** The window is gone: nothing more is done for it. */
  end(): void;
}

export function hiddenSaving(options: {
  /** Throttle the page once it has been hidden `throttleAfterMs`. */
  throttle: boolean;
  /** Drop the material as it hides. */
  bare: boolean;
  setThrottling(on: boolean): void;
  setMaterial(on: boolean): void;
  timers?: Timers;
  throttleAfterMs?: number;
}): HiddenSaving {
  const timers = options.timers ?? realTimers;
  const after = options.throttleAfterMs ?? THROTTLE_AFTER_MS;
  let waiting: unknown = null;
  let throttled = false;
  let bared = false;
  let ended = false;
  const stopWaiting = () => {
    if (waiting !== null) timers.clear(waiting);
    waiting = null;
  };
  return {
    hidden() {
      if (ended) return;
      if (options.bare && !bared) {
        bared = true;
        options.setMaterial(false);
      }
      if (options.throttle && !throttled && waiting === null) {
        waiting = timers.set(() => {
          waiting = null;
          if (ended) return;
          throttled = true;
          options.setThrottling(true);
        }, after);
      }
    },
    showing() {
      stopWaiting();
      if (ended) return;
      if (throttled) {
        throttled = false;
        options.setThrottling(false);
      }
      if (bared) {
        bared = false;
        options.setMaterial(true);
      }
    },
    end() {
      ended = true;
      stopWaiting();
    },
  };
}

/**
 * Lets go of something once it has gone unused `afterMs` (the pill's window,
 * where its experiment is on). `idle` starts the wait, unless one is under
 * way; `busy` stops it. Turned off, neither does anything.
 */
export function idleRelease(options: {
  on: boolean;
  release(): void;
  timers?: Timers;
  afterMs?: number;
}): { idle(): void; busy(): void } {
  const timers = options.timers ?? realTimers;
  const after = options.afterMs ?? PILL_IDLE_MS;
  let waiting: unknown = null;
  return {
    idle() {
      if (!options.on || waiting !== null) return;
      waiting = timers.set(() => {
        waiting = null;
        options.release();
      }, after);
    },
    busy() {
      if (waiting !== null) timers.clear(waiting);
      waiting = null;
    },
  };
}
