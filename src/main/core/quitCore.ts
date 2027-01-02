// SPDX-License-Identifier: GPL-3.0-or-later
// How the app asks the core to quit, at any moment: also while the core is
// still starting, or before the app has joined it. A core left out of a quit
// carries on, and a few seconds later starts the app again, as it does after
// a crash. So the core is waited for, for a limited time, and then asked as
// usual. Nothing here ever starts a core: a quit must not bring one back.
//
// It also tells whether the core's process has really gone, which an
// installer that replaces the app needs: the core runs from the app's own
// bundle.
//
// Nothing here imports Electron, so tests run it as it is.
import { CoreCallError } from 'offlane-core/client';

import { type LinkClient, STARTING_MS } from './lifecycle';

/** How long a quit waits for a core it can't reach yet, or that doesn't
 *  answer: longer than a core takes to start, and short enough for someone
 *  who has just chosen Quit Offlane. */
export const ASK_WITHIN_MS = 8000;

/** How long the core's process has to go once it was told to quit: its own
 *  shutdown ends it after 8 s at the latest. */
export const GONE_WITHIN_MS = 15_000;

/** The wait between two tries to reach the core, and between two looks at
 *  whether its process has gone. */
const TRY_AGAIN_MS = 500;
const LOOK_AGAIN_MS = 100;

/** What a quit needs of a connection to the core. */
export type QuitLink = Pick<LinkClient, 'call'>;

export type CoreQuitterDeps = {
  /** The app's own connection, while it is let in; null otherwise. */
  joined: () => QuitLink | null;
  /** Makes a connection of the quit's own, waiting for a core that is
   *  starting for at most this long, and never starting one. */
  reach: (withinMs: number) => Promise<QuitLink & { close(): void }>;
  /** Whether a core is starting or running, by its lock (see
   *  coreStarting). */
  running: () => Promise<boolean>;
  /** Whether a process is alive. */
  alive: (pid: number) => boolean;
  /** When launchd was last made to start a core of its own beside the one
   *  that runs, by turning Start at Login on; null if it wasn't. */
  launchdStartedAt?: () => number | null;
  log?: (line: string) => void;
  /** For tests. */
  askWithinMs?: number;
  goneWithinMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `work`, or a failure once `ms` have passed without it settling. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('The core didn’t answer in time.')),
      Math.max(0, ms),
    );
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** The process id in the core's status, or null when it says none. */
export function pidOf(status: unknown): number | null {
  const pid = (status as { pid?: unknown } | null)?.pid;
  return typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 1
    ? pid
    : null;
}

/** Asks the core to quit, and says when it has gone. */
export class CoreQuitter {
  /** The process last asked to quit, or null when it couldn't be told. */
  #pid: number | null = null;
  readonly #deps: CoreQuitterDeps;
  readonly #askWithinMs: number;
  readonly #goneWithinMs: number;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #log: (line: string) => void;

  constructor(deps: CoreQuitterDeps) {
    this.#deps = deps;
    this.#askWithinMs = deps.askWithinMs ?? ASK_WITHIN_MS;
    this.#goneWithinMs = deps.goneWithinMs ?? GONE_WITHIN_MS;
    this.#now = deps.now ?? Date.now;
    this.#sleep = deps.sleep ?? pause;
    this.#log = deps.log ?? (() => {});
  }

  /**
   * Asks the core to quit (`core.quit`) and gives its answer, on the app's
   * own connection or, without one, on a connection made for it. Tries until
   * the core answers or the time is up; then fails with the last reason.
   */
  async ask(force: boolean): Promise<unknown> {
    await this.#letSecondEnd();
    const deadline = this.#now() + this.#askWithinMs;
    for (;;) {
      let failure: unknown;
      try {
        return await this.#askOnce(force, deadline);
      } catch (error) {
        failure = error;
      }
      // The core itself said no: asking again wouldn't change it.
      if (failure instanceof CoreCallError && failure.reason === 'core') {
        throw failure;
      }
      const left = deadline - this.#now();
      if (left <= 0) {
        // It went while it was being asked, and none came in its place: that
        // is what was asked for. Only said now, as a core that went to start
        // again shows no sign of the new one for a moment.
        if (await this.#hasGone()) return { stopped: true };
        throw failure;
      }
      await this.#sleep(Math.min(TRY_AGAIN_MS, left));
    }
  }

  /**
   * Waits until the process asked to quit has gone, and no other core has
   * taken its place. False when it hasn't in time, or when which process it
   * was isn't known: then nothing says it has gone.
   */
  async gone(): Promise<boolean> {
    if (this.#pid === null) {
      this.#log('Which process the core was isn’t known.');
      return false;
    }
    const deadline = this.#now() + this.#goneWithinMs;
    while (!(await this.#hasGone())) {
      if (this.#now() >= deadline) return false;
      await this.#sleep(LOOK_AGAIN_MS);
    }
    return true;
  }

  /**
   * Gives a core launchd has just started the time to find the one that runs
   * and end by itself, as it does. Were the running one told to quit before,
   * the second would take its place, and open the app again.
   */
  async #letSecondEnd(): Promise<void> {
    const at = this.#deps.launchdStartedAt?.() ?? null;
    if (at === null) return;
    // A clock set back meanwhile never makes the wait longer.
    const wait = Math.min(STARTING_MS, at + STARTING_MS - this.#now());
    if (wait > 0) await this.#sleep(wait);
  }

  async #hasGone(): Promise<boolean> {
    if (this.#pid === null || this.#deps.alive(this.#pid)) return false;
    return !(await this.#deps.running());
  }

  async #askOnce(force: boolean, deadline: number): Promise<unknown> {
    const left = () => deadline - this.#now();
    const own = this.#deps.joined();
    if (own) return this.#askOn(own, force, left);
    const reaching = this.#deps.reach(left());
    let made: QuitLink & { close(): void };
    try {
      made = await within(reaching, left());
    } catch (error) {
      // One that comes after all is closed: nobody waits for it any more.
      reaching.then(
        (late) => late.close(),
        () => {},
      );
      throw error;
    }
    try {
      return await this.#askOn(made, force, left);
    } finally {
      made.close();
    }
  }

  async #askOn(
    link: QuitLink,
    force: boolean,
    left: () => number,
  ): Promise<unknown> {
    // Asked first: once told to quit, the core soon answers nothing.
    const status = await within(
      link.call('core.status').catch(() => null),
      left(),
    );
    this.#pid = pidOf(status);
    return within(link.call('core.quit', { force }), left());
  }
}
