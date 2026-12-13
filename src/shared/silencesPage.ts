// SPDX-License-Identifier: GPL-3.0-or-later
// Cut Silences' page. The core finds the pauses and works out what would be
// cut, the same way its run cuts them; the page asks it again as the
// options change and draws the answer on the sound's waveform. What is here
// is what only the page decides: when to ask, which answer to keep, where
// playing skips to so the result can be heard before it is saved, and
// which of the core's words to show.
//
// No Electron, Node or React here.
import type { EngineOffer } from 'offlane-core/shared/engines';
import type { Reason } from 'offlane-core/shared/helper/reasons';
import {
  fillerEngine,
  FILLERS_NEED_WHISPER,
  silencesNote,
} from 'offlane-core/shared/media/silences';
import type { PausesView } from './silences';

/** A stretch of the file, in seconds from its start. */
export type Cut = { start: number; end: number };

/** How long the options must rest before the core is asked again, in ms:
 *  long enough that typing "1.5" asks once, short enough to feel live. */
export const ASK_AFTER = 350;

/** How far ahead of a cut playing jumps over it, in seconds: a frame of
 *  the page's clock, so the start of a cut isn't heard before the jump. */
export const SKIP_AHEAD = 0.02;

/** The cut that `seconds` is in, or is about to reach (see SKIP_AHEAD), of
 *  `cuts` in order; null where it is in none. */
export function cutAt(cuts: readonly Cut[], seconds: number): Cut | null {
  let low = 0;
  let high = cuts.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const cut = cuts[middle];
    if (seconds < cut.start - SKIP_AHEAD) high = middle - 1;
    else if (seconds >= cut.end) low = middle + 1;
    else return cut;
  }
  return null;
}

/**
 * Where playing goes on from at `seconds`, skipping what would be cut: the
 * end of the cut it is in, or "end" where that cut runs to the end of a
 * file `length` seconds long, so playing stops there; null to play on.
 */
export function skipFrom(
  cuts: readonly Cut[],
  seconds: number,
  length: number,
): number | 'end' | null {
  const cut = cutAt(cuts, seconds);
  if (!cut) return null;
  return cut.end >= length - SKIP_AHEAD ? 'end' : cut.end;
}

/** How long before a join playing starts from when the playhead is moved
 *  to it, in seconds: enough to hear what comes before it. */
export const JOIN_LEAD = 1;

/**
 * Where the playhead goes to hear the next join after `seconds` (`by` 1)
 * or the one before (`by` -1): JOIN_LEAD before that cut starts, never
 * before the file does, so pressing again goes on to the next one. Null
 * where there is none that way.
 */
export function nearbyJoin(
  cuts: readonly Cut[],
  seconds: number,
  by: 1 | -1,
  lead = JOIN_LEAD,
): number | null {
  const joins = cuts.map((cut) => Math.max(0, cut.start - lead));
  const found =
    by === 1
      ? joins.find((at) => at > seconds + 0.01)
      : joins.findLast((at) => at < seconds - 0.01);
  return found ?? null;
}

/** The options the core is asked with, as numbers; NaN where one isn't,
 *  which the core keeps within its range. */
export const pauseValues = (values: Readonly<Record<string, unknown>>) => ({
  shortest: Number(values.shortest),
  leave: Number(values.leave),
});

/**
 * What the page says of an answer: "Removes 1 min 42 s" (or "Removes
 * nothing"), and, where nothing would be cut or less than was found, why,
 * in the core's own words, as it says them once a run is done.
 */
export function previewWords(view: PausesView): {
  removes: string;
  note: string;
} {
  const nothing = view.noQuiet || view.removed < 0.5;
  const plan = {
    kept: [],
    pauses: [],
    pausesCut: view.pauses,
    removed: view.removed,
    fillers: [],
    noQuiet: view.noQuiet,
    limited: view.limited,
  };
  let note = '';
  if (nothing) note = silencesNote(plan);
  else if (view.limited) {
    // Only what the core adds for the limit: the rest is said above it.
    const whole = silencesNote(plan);
    note = whole.slice(silencesNote({ ...plan, limited: false }).length).trim();
  }
  return { removes: view.removes, note };
}

/** What the page answers an error in: its message, else a plain line. */
export const problemWords = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : 'The pauses couldn’t be found.';

/**
 * Why "um" and "uh" can't be cut yet: no Whisper is downloaded, in the
 * core's words, with the Whisper to download (the one it would use first
 * of those offered, or null to go to Settings › Engines). Null while they
 * aren't asked for, a Whisper is ready, or the engines aren't known yet.
 */
export function fillersHeldBy(
  fillers: boolean,
  offers: readonly EngineOffer[] | null,
): { reason: Reason; download: EngineOffer | null } | null {
  if (!fillers || !offers) return null;
  if (fillerEngine(offers)) return null;
  // The core's own order, among those that could be downloaded.
  const download = fillerEngine(
    offers.map((offer) => ({ ...offer, ready: true })),
  );
  return {
    reason: {
      code: 'model-not-ready',
      words: FILLERS_NEED_WHISPER,
      action: 'download-language',
    },
    download: download && offers.find((offer) => offer.id === download.id)!,
  };
}

/** A clock to wait on: the page's own, or a test's. */
export type Timers = {
  set: (run: () => void, ms: number) => unknown;
  clear: (timer: unknown) => void;
};

const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/**
 * Asks the core again once the options have rested for `wait` ms, and
 * hands on only the answer to the latest ask: one that comes back after a
 * newer ask was made is dropped, whichever finishes first. The clock is
 * given, so it is tested without waiting.
 */
export class LatestAsk<Q, A> {
  readonly #ask: (question: Q) => Promise<A>;
  readonly #answer: (answer: A) => void;
  readonly #fail: (error: unknown) => void;
  readonly #wait: number;
  readonly #timers: Timers;
  #timer: unknown = null;
  #asked = 0;
  #stopped = false;

  constructor({
    ask,
    answer,
    fail,
    wait = ASK_AFTER,
    timers = realTimers,
  }: {
    ask: (question: Q) => Promise<A>;
    answer: (answer: A) => void;
    fail: (error: unknown) => void;
    wait?: number;
    timers?: Timers;
  }) {
    this.#ask = ask;
    this.#answer = answer;
    this.#fail = fail;
    this.#wait = wait;
    this.#timers = timers;
  }

  /** Asks `question` once nothing newer has come for `wait` ms; at once
   *  with `now`, as for a file just opened. */
  want(question: Q, now = false): void {
    if (this.#stopped) return;
    // Anything still on its way is from before this.
    const mine = ++this.#asked;
    this.#cancelTimer();
    const live = () => !this.#stopped && mine === this.#asked;
    const go = () => {
      this.#timer = null;
      if (!live()) return;
      let asked: Promise<A>;
      try {
        asked = this.#ask(question);
      } catch (error) {
        this.#fail(error);
        return;
      }
      asked.then(
        (answer) => {
          if (live()) this.#answer(answer);
        },
        (error: unknown) => {
          if (live()) this.#fail(error);
        },
      );
    };
    if (now) go();
    else this.#timer = this.#timers.set(go, this.#wait);
  }

  /** Nothing more is asked or handed on: the page went, or the file
   *  changed. */
  stop(): void {
    this.#stopped = true;
    this.#cancelTimer();
  }

  #cancelTimer(): void {
    if (this.#timer !== null) this.#timers.clear(this.#timer);
    this.#timer = null;
  }
}
