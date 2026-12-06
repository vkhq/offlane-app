// SPDX-License-Identifier: GPL-3.0-or-later
// Sharing anonymous usage data, as the main window's page holds it: how it
// stands, whether and where the question is put, and the events shown under
// Settings › Privacy. The core keeps the person's answer; nothing of it is
// kept here beyond what is on screen, and nothing is written to disk.
//
// No React and no `window` here, so it is tested without a page: the way to
// main is passed in.
import type { UsageSent, UsageState } from 'offlane-core/shared/usage/api';
import type { UsageApi } from '../../../shared/usage';

/**
 * Whether the question is still to be put. Only where this build can share
 * at all: a build from source, a development run and the tests' hidden run
 * have nowhere to send to, so they never ask. And only until it has been
 * answered, either way. Not knowing yet counts as no.
 */
export function shouldAsk(state: UsageState | null): boolean {
  return state !== null && state.available && !state.asked && !state.on;
}

/**
 * Where this launch is with its first steps: not known yet; a new install
 * choosing its toolkits; a new install past that, at the question's own
 * step; or an install that was set up before, which is asked on Home.
 */
export type AskStage = 'unknown' | 'toolkits' | 'step' | 'home';

/** Where the question shows now, if anywhere. */
export type AskPlace = 'none' | 'step' | 'home';

/** The question's place: never two at once, and none while the toolkits
 *  are being chosen or before it is known which kind of launch this is. */
export function askPlace(state: UsageState | null, stage: AskStage): AskPlace {
  if (!shouldAsk(state)) return 'none';
  if (stage === 'step') return 'step';
  if (stage === 'home') return 'home';
  return 'none';
}

/** What the page holds. */
export type Sharing = {
  /** How sharing stands, or null until main has answered. */
  state: UsageState | null;
  /** The events last sent, oldest first. Empty unless sharing is on and
   *  the Privacy pane is showing. */
  recent: readonly UsageSent[];
  stage: AskStage;
};

/** The events to show: none at all while sharing is off, whatever was
 *  fetched before. */
export function shownEvents(
  state: UsageState | null,
  events: readonly UsageSent[],
): readonly UsageSent[] {
  return state?.on ? events : [];
}

export type SharingStore = ReturnType<typeof createSharing>;

/**
 * The page's one copy of how sharing stands, kept in step with main: asked
 * once when first read, then told of every change.
 */
export function createSharing(api: UsageApi) {
  let held: Sharing = { state: null, recent: [], stage: 'unknown' };
  let connected = false;
  /** How many places are showing the events (the Privacy pane). */
  let watching = 0;
  /** Counts the fetches of events, so an answer that comes after sharing
   *  was turned off, or after a newer fetch, is dropped. */
  let fetches = 0;
  const listeners = new Set<() => void>();

  const put = (next: Partial<Sharing>) => {
    held = { ...held, ...next };
    listeners.forEach((listener) => listener());
  };

  const fetchRecent = () => {
    const mine = ++fetches;
    api
      .recent()
      .then((events) => {
        if (mine !== fetches || watching === 0) return;
        put({ recent: shownEvents(held.state, events) });
      })
      .catch(() => {
        // The list stays as it was: main says so when sharing changes.
      });
  };

  /** Takes how sharing stands now. Off empties the events at once; a
   *  sending while they show fetches them again. */
  const apply = (state: UsageState) => {
    const before = held.state;
    if (!state.on) {
      fetches += 1;
      put({ state, recent: [] });
      return;
    }
    put({ state });
    if (
      watching > 0 &&
      (!before?.on ||
        before.lastSent !== state.lastSent ||
        before.queued !== state.queued)
    ) {
      fetchRecent();
    }
  };

  const connect = () => {
    if (connected) return;
    connected = true;
    api.onState(apply);
    api
      .state()
      .then(apply)
      .catch(() => {
        // Not known: nothing is asked and nothing is shown as on.
      });
  };

  return {
    get: (): Sharing => held,
    subscribe(listener: () => void) {
      connect();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * The person's answer to the question. Either way it is marked as
     * answered, so it isn't put again; only Share Usage Data turns sharing
     * on. Rejects, changing nothing, if main couldn't be told.
     */
    async answer(share: boolean): Promise<void> {
      if (!share) {
        apply(await api.asked());
        return;
      }
      const state = await api.set(true);
      apply(state.asked ? state : await api.asked());
    },

    /**
     * Turns sharing on or off. Off empties the events here before main has
     * even answered, and they stay empty if it then fails: they are fetched
     * again only if sharing turns out to be on still.
     */
    async set(on: boolean): Promise<void> {
      if (!on) {
        fetches += 1;
        put({ recent: [] });
      }
      try {
        apply(await api.set(on));
      } catch (failure) {
        if (!on && watching > 0 && held.state?.on) fetchRecent();
        throw failure;
      }
    },

    /**
     * The events are showing from now until the returned function is
     * called, which forgets them: they are held only while on screen.
     */
    watchRecent(): () => void {
      connect();
      watching += 1;
      if (held.state?.on) fetchRecent();
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        watching -= 1;
        if (watching === 0) {
          fetches += 1;
          put({ recent: [] });
        }
      };
    },

    /** Which kind of launch this is, once known. Only the first telling
     *  counts: closing the toolkits' screen doesn't make an install old. */
    launched(isNew: boolean): void {
      if (held.stage !== 'unknown') return;
      put({ stage: isNew ? 'toolkits' : 'home' });
    },

    /** A new install's toolkits were chosen: the question's step is next. */
    toolkitsChosen(): void {
      if (held.stage === 'toolkits') put({ stage: 'step' });
    },
  };
}
