// SPDX-License-Identifier: GPL-3.0-or-later
// Whether the core keeps turning the app away. A core can be left running
// from a copy of Offlane that has since been replaced: it then closes every
// connection of the new app before letting it in, and the core's client
// tries again every few seconds for ever. An app that can't be let in can do
// nothing, so after a few tries it says why and quits, and the next start
// comes from whichever copy of Offlane is installed now.
//
// Only the app's own connection is watched: a page's connection turned away
// says nothing of whether the app itself is let in.
//
// Nothing here imports Electron, so tests run it as it is.
import type { Socket } from 'node:net';

import type { ClientState, ConnectFault } from 'offlane-core/client';

/** The tries turned away, at the fewest, before the app gives up. */
export const TURNED_AWAY_TRIES = 3;

/** The time those tries must span before the app gives up, so a core that
 *  turns the app away for a moment as it starts isn't taken for one that
 *  never will let it in. */
export const TURNED_AWAY_OVER_MS = 10_000;

/** The wait between tries the app makes itself after being turned away. */
export const TURNED_AWAY_WAIT_MS = 5000;

/**
 * The faults that say the core answered but didn't let the app in: it
 * refused the app's hello, closed the connection before it was let in, or
 * said it was too busy. Nothing at the socket is not among them: then a core
 * is started, or is coming.
 */
export const TURNED_AWAY_FAULTS: ReadonlySet<ConnectFault | 'folder'> = new Set(
  ['refused', 'broken', 'busy'],
);

/** Whether being turned away `count` times, the first `sinceMs` ago, is
 *  enough to give up. */
export const turnedAwayTooOften = (count: number, sinceMs: number): boolean =>
  count >= TURNED_AWAY_TRIES && sinceMs >= TURNED_AWAY_OVER_MS;

export type AdmissionDeps = {
  /** Told once, with the line to log, when the app should give up. */
  gaveUp: (line: string) => void;
  now?: () => number;
};

/**
 * Counts the app's connections turned away since it was last let in, and
 * says once when there have been too many: at least three, over at least ten
 * seconds. Being let in starts the count again.
 */
export class Admission {
  #count = 0;
  #first: number | null = null;
  #gaveUp = false;
  readonly #deps: AdmissionDeps;
  readonly #now: () => number;

  constructor(deps: AdmissionDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
  }

  /** Whether the app has given up on being let in. */
  get gaveUp(): boolean {
    return this.#gaveUp;
  }

  /** A connection of the app's was closed before it was let in. */
  turnedAway(): void {
    if (this.#gaveUp) return;
    const now = this.#now();
    this.#first ??= now;
    this.#count += 1;
    const sinceMs = now - this.#first;
    if (!turnedAwayTooOften(this.#count, sinceMs)) return;
    this.#gaveUp = true;
    const seconds = Math.round(sinceMs / 1000);
    this.#deps.gaveUp(
      `The core turned the app away ${this.#count} times in ${seconds} s, closing each connection before letting it in. The core may be from a copy of Offlane that has since been replaced, so the app quits; the next start comes from the copy installed now.`,
    );
  }

  /** A connection of the app's was let in: the count starts again. */
  admitted(): void {
    if (this.#gaveUp) return;
    this.#count = 0;
    this.#first = null;
  }
}

/** What watching a client's connections tells. */
export type AdmissionWatch = Pick<Admission, 'turnedAway' | 'admitted'>;

/** A client, as far as its being let in again is followed. */
type Followed = {
  on(name: 'state', listener: (state: ClientState) => void): unknown;
};

/**
 * Watches the connections one client of the core makes, its first and every
 * one it makes again by itself: each socket is seen as the client checks the
 * program at the other end, and one that closes before the client is let in
 * counts as turned away. The client itself tells nothing of the tries it
 * makes again, so this is the only place they can be counted.
 *
 * `verifyServer` goes to the client in place of the check it wraps; `follow`
 * is given the client once its first connection is let in.
 */
export function watchAdmission(
  verify: (socket: Socket) => boolean | Promise<boolean>,
  admission: AdmissionWatch,
): {
  verifyServer: (socket: Socket) => boolean | Promise<boolean>;
  follow: (client: Followed) => void;
} {
  const letIn = new WeakSet<Socket>();
  let latest: Socket | null = null;
  // The client is let in on the connection it opened last: a client makes
  // one at a time.
  const admitted = () => {
    if (latest) letIn.add(latest);
    admission.admitted();
  };
  return {
    verifyServer: (socket) => {
      latest = socket;
      socket.once('close', () => {
        if (!letIn.has(socket)) admission.turnedAway();
      });
      return verify(socket);
    },
    follow: (client) => {
      admitted();
      client.on('state', (state) => {
        if (state === 'connected') admitted();
      });
    },
  };
}
