// SPDX-License-Identifier: GPL-3.0-or-later
// What decides when the launcher's panel is told it shows and when it is
// revealed, apart from the window, so the unit tests run it without Electron.

/**
 * What the page is told as the panel shows, and when: whether it shows what
 * it had as it hid, or null to wait for the core to say. A panel still on
 * screen (a hide cancelled at once) shows what it has. Where the core has
 * answered already, its answer stands. Where the page was told, as it hid,
 * not to keep anything, it cleared itself then, so there is nothing the
 * core's answer could change: it is told at once, rather than after a round
 * trip to the core that the rows would wait for.
 */
export function keptAtShow(show: {
  /** The panel never left the screen, and still has what it showed. */
  live: boolean;
  /** The page was told, as it last hid, to keep what it had. */
  toldKeep: boolean;
  /** The core's answer, or a promise of it. */
  kept: boolean | Promise<boolean>;
}): boolean | null {
  if (show.live) return true;
  if (typeof show.kept === 'boolean') return show.kept;
  if (!show.toldKeep) return false;
  return null;
}

/**
 * The panel is shown transparent and revealed once the page has drawn the
 * show it was told of: its first rows, found for that show. Each show has
 * its own number, which the page sends back with its paint; a paint for an
 * older show, or one that comes while none waits, reveals nothing, so a
 * frame drawn for a show that has passed is never what is seen first.
 */
export interface RevealGate {
  /** Show `seq` is waiting for the page's paint. */
  wait(seq: number): void;
  /** The page says it has drawn show `seq`, which is untrusted. Whether
   *  that is the show waiting, which is then no longer waited for. */
  painted(seq: unknown): boolean;
  /** Nothing waits any more: revealed by the timeout, or hidden. */
  end(): void;
}

export function revealGate(): RevealGate {
  let waiting: number | null = null;
  return {
    wait(seq) {
      waiting = seq;
    },
    painted(seq) {
      if (waiting === null || seq !== waiting) return false;
      waiting = null;
      return true;
    },
    end() {
      waiting = null;
    },
  };
}
