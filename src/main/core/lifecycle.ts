// SPDX-License-Identifier: GPL-3.0-or-later
// The app's side of the core coming and going. The core is a process of its
// own, so it can stop (it crashed, it was stopped, it restarted onto a new
// version) while the app runs. Then:
//
// - the app's own connection is kept going: the core's client tries again by
//   itself, and when it gives up (the core turned a reconnection away, as a
//   development core does for a moment while it writes its secret), a new
//   connection is made in its place, following what the old one followed,
//   so the copy of the core's state, the pages' events and the launcher's
//   screen carry on with no change of their own (LastingClient);
// - the pages are told the core is away, so the window shows it, holds its
//   runs and loses nothing on screen, and the launcher dims its rows;
// - if the core stays away for 5 seconds and no core is starting, the app
//   starts one, as it did when it opened (CoreLife, coreStarter);
// - a core older than the one the app carries is asked to restart once it
//   is idle, and the app reaches the new one as it comes back.
//
// Nothing here imports Electron: the client, the starting of a core and the
// telling of pages are passed in, so tests drive it with fakes.
import { lstat, readFile } from 'node:fs/promises';

import {
  type CallOptions,
  type ClientState,
  type CoreClient,
  type CoreEvent,
  type CoreConnectError,
} from 'offlane-core/client';
import type { Topic } from 'offlane-core/shared/core/topics';
import { type CoreAway, RECONNECTING } from '../../shared/coreState';

/** How long the core may be away before the app starts one itself. */
export const AWAY_BEFORE_START_MS = 5000;

/** The longest wait between two starts while the core stays away. */
export const START_AGAIN_MAX_MS = 60_000;

/** After starting a core, how long the app leaves it to come up before it
 *  would start another. */
export const STARTING_MS = 5000;

/** The core's lock file, beside its socket, holding its process id. */
export const LOCK_FILE = 'core.lock';

/** A lock not touched for this long is one the core would replace too. */
export const LOCK_FRESH_MS = 150_000;

/** The waits before making a new connection after one that couldn't be
 *  made: from 1 s, doubling to at most 30 s. */
export const REACH_AGAIN_MIN_MS = 1000;
export const REACH_AGAIN_MAX_MS = 30_000;

/** A timer, as these use it; tests give their own. */
export type LifeTimers = {
  set(run: () => void, ms: number): unknown;
  clear(timer: unknown): void;
  now(): number;
};

const realTimers: LifeTimers = {
  set: (run, ms) => {
    const timer = setTimeout(run, ms);
    timer.unref?.();
    return timer;
  },
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Versions.

/** A version as semver writes it: its three numbers, and its pre-release
 *  words (empty for a release). Build words after `+` are left out, as they
 *  never order versions. */
export type Version = {
  numbers: [number, number, number];
  pre: string[];
};

const VERSION =
  /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** The version `text` writes, or null when it isn't one. */
export function parseVersion(text: unknown): Version | null {
  if (typeof text !== 'string' || text.length > 64) return null;
  const match = VERSION.exec(text);
  if (!match) return null;
  return {
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split('.') : [],
  };
}

const NUMERIC = /^\d+$/;

/** Orders two pre-release words as semver does: numbers by value and
 *  before words, words by their characters. */
function comparePart(a: string, b: string): number {
  const an = NUMERIC.test(a);
  const bn = NUMERIC.test(b);
  if (an && bn) return Math.sign(Number(a) - Number(b));
  if (an !== bn) return an ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Below zero when `a` is older than `b`, zero when they are the same
 *  version, above zero when it is newer. */
export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i += 1) {
    const step = a.numbers[i] - b.numbers[i];
    if (step !== 0) return Math.sign(step);
  }
  // A release comes after its pre-releases.
  if (a.pre.length === 0 || b.pre.length === 0) {
    return Math.sign(b.pre.length - a.pre.length);
  }
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i += 1) {
    const step = comparePart(a.pre[i], b.pre[i]);
    if (step !== 0) return step;
  }
  return Math.sign(a.pre.length - b.pre.length);
}

/**
 * The version of the core the app carries, as its build's description of
 * the core's API says it, or null when it doesn't say.
 */
export function carriedVersion(schema: unknown): string | null {
  if (!isRecord(schema)) return null;
  return parseVersion(schema.version) ? (schema.version as string) : null;
}

/**
 * Whether to ask the core to restart onto the version the app carries: the
 * core said its version, it is older than the app's, and it hasn't been
 * asked already. Asked once for each version the core says, so a core that
 * comes back just as old (it was started from another copy of Offlane) is
 * never asked again and again. A version that can't be read is left alone.
 */
export function shouldAskRestart(found: {
  core: unknown;
  carried: string | null;
  asked: ReadonlySet<string>;
}): boolean {
  const core = parseVersion(found.core);
  const carried = parseVersion(found.carried);
  if (!core || !carried) return false;
  if (found.asked.has(found.core as string)) return false;
  return compareVersions(core, carried) < 0;
}

// Starting the core.

/**
 * The wait before the next start, after `tries` starts while the core has
 * stayed away: 5 s before the first, then doubling, to at most a minute, so
 * a core that can't start isn't started over and over.
 */
export function startWait(tries: number): number {
  const wait = AWAY_BEFORE_START_MS * 2 ** Math.max(0, Math.min(tries, 16));
  return Math.min(START_AGAIN_MAX_MS, wait);
}

/** The process id a lock file holds, or null when it holds none. */
export function lockHolder(text: string): number | null {
  const match = /^(\d{1,10})\n?$/.exec(text);
  if (!match) return null;
  const pid = Number(match[1]);
  return pid > 0 && Number.isSafeInteger(pid) ? pid : null;
}

/**
 * Whether the lock says a core is starting or running: it holds a process
 * that is alive, and it was touched lately. A lock left by a core that
 * ended, or that hasn't been touched for longer than a core leaves it, says
 * nothing, as the core itself reads it.
 */
export const lockSaysStarting = (found: {
  holder: number | null;
  alive: boolean;
  ageMs: number;
}): boolean =>
  found.holder !== null && found.alive && found.ageMs < LOCK_FRESH_MS;

/** Whether a process is alive. One of another user's counts, as the core
 *  counts it: its id can't be told from a core's. */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

/** What reading the lock needs; tests give their own. */
export type LockReader = {
  look?: (file: string) => Promise<{ isFile(): boolean; mtimeMs: number }>;
  read?: (file: string) => Promise<string>;
  alive?: (pid: number) => boolean;
  now?: () => number;
};

/**
 * Whether a core is starting, or running, by its lock file: something else
 * (another copy of the app, the bridge, launchd) may be starting one, and a
 * second would only stop again. A lock that isn't a plain file is not one.
 */
export async function coreStarting(
  file: string,
  reader: LockReader = {},
): Promise<boolean> {
  const {
    look = lstat,
    read = (at: string) => readFile(at, 'utf8'),
    alive = processAlive,
    now = Date.now,
  } = reader;
  try {
    const stat = await look(file);
    if (!stat.isFile()) return false;
    const holder = lockHolder(await read(file));
    return lockSaysStarting({
      holder,
      alive: holder !== null && alive(holder),
      ageMs: now() - stat.mtimeMs,
    });
  } catch {
    return false;
  }
}

export type StarterDeps = {
  /** Starts the core, not waiting for it; answers whether that core is
   *  still running, when it can tell. */
  start: () => (() => boolean) | void;
  /** Whether a core is starting already (see coreStarting). */
  starting: () => Promise<boolean>;
  /** Whether none may be started now, as the app quits or a quit is being
   *  asked about: a quit never brings a core back. */
  held?: () => boolean;
  now?: () => number;
  log?: (line: string) => void;
};

/**
 * The app's one way to start a core, whoever in the app asks: the first
 * reaching of it, a page's connection made afresh, or the core staying
 * away. Starts one only when no core is starting already, and not again
 * while the one it started is still coming up. Says whether it started one.
 */
export function coreStarter(deps: StarterDeps): () => Promise<boolean> {
  const { now = Date.now, log = () => {}, held = () => false } = deps;
  let last: number | null = null;
  let running: (() => boolean) | null = null;
  // One started a moment ago is let come up, unless it has ended already
  // (it crashed or was stopped as it started): then another may start.
  const comingUp = () =>
    last !== null && now() - last < STARTING_MS && (running?.() ?? true);
  return async () => {
    if (held() || comingUp()) return false;
    const already = await deps.starting();
    // Asked twice at once: the first to get here starts it. And a quit may
    // have been chosen while this was looked at.
    if (held() || comingUp()) return false;
    if (already) {
      log('A core is starting already, so none is started.');
      return false;
    }
    last = now();
    running = deps.start() ?? null;
    return true;
  };
}

// The app's own connection, kept going.

/** What the app's connection is made of: the core's client, or a fake. */
export type LinkClient = Pick<
  CoreClient,
  'state' | 'welcome' | 'call' | 'on' | 'subscribe' | 'close'
>;

type Listeners = {
  event: (event: CoreEvent) => void;
  state: (state: ClientState, error?: CoreConnectError) => void;
};

export type LastingDeps = {
  /** Makes a new connection to the core, starting it if need be. */
  reach: () => Promise<LinkClient>;
  timers?: LifeTimers;
  log?: (line: string) => void;
};

/** The wait before making a new connection, after `tries` that failed. */
export const reachAgainWait = (tries: number): number =>
  Math.min(
    REACH_AGAIN_MAX_MS,
    REACH_AGAIN_MIN_MS * 2 ** Math.max(0, Math.min(tries, 16)),
  );

/**
 * The app's connection to the core, made to last: a client of the core,
 * replaced by a new one whenever it gives up, until the app closes it. It
 * says `reconnecting` while there is no connection, `connected` once there
 * is one again, and `gone` only once closed. Its topics are followed again
 * on each new connection; anything else followed may have changed meanwhile,
 * so a listener asks afresh on `connected`, as it would with one client.
 */
export class LastingClient {
  #current: LinkClient;
  #state: ClientState;
  #unhook: () => void = () => {};
  readonly #wanted = new Set<Topic>();
  readonly #listeners: {
    [K in keyof Listeners]: Set<Listeners[K]>;
  } = { event: new Set(), state: new Set() };
  #closed = false;
  /** A new connection is being made, or will be after a wait. */
  #replacing = false;
  #retry: unknown = null;
  #tries = 0;
  readonly #reach: () => Promise<LinkClient>;
  readonly #timers: LifeTimers;
  readonly #log: (line: string) => void;

  constructor(first: LinkClient, deps: LastingDeps) {
    this.#reach = deps.reach;
    this.#timers = deps.timers ?? realTimers;
    this.#log = deps.log ?? (() => {});
    this.#current = first;
    this.#state = first.state === 'gone' ? 'reconnecting' : first.state;
    this.#hook(first);
    if (first.state === 'gone') this.#replace();
  }

  /** Where the connection is now. */
  get state(): ClientState {
    return this.#state;
  }

  /** The core's answer to the latest `hello`, on the connection there is. */
  get welcome(): CoreClient['welcome'] {
    return this.#current.welcome;
  }

  /** Calls a method on the connection there is; fails as its client fails
   *  while there is none. */
  readonly call = ((method: string, params?: unknown, options?: CallOptions) =>
    this.#current.call(method, params, options)) as CoreClient['call'];

  /** Listens for events or for the connection's state; gives a function
   *  that stops it. */
  on<K extends keyof Listeners>(name: K, listener: Listeners[K]): () => void {
    const set = this.#listeners[name] as Set<Listeners[K]>;
    set.add(listener);
    return () => set.delete(listener);
  }

  /** Follows topics, now and on every connection after. */
  async subscribe(topics: readonly Topic[]): Promise<Topic[]> {
    for (const topic of topics) this.#wanted.add(topic);
    if (this.#closed || this.#replacing) return [...this.#wanted];
    return this.#current.subscribe(topics);
  }

  /** Closes the connection for good; none is made again. The core carries
   *  on with the work the app started. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#cancelRetry();
    this.#unhook();
    this.#current.close();
    this.#setState('gone');
  }

  #emit<K extends keyof Listeners>(
    name: K,
    ...args: Parameters<Listeners[K]>
  ): void {
    for (const listener of this.#listeners[name]) {
      try {
        (listener as (...given: Parameters<Listeners[K]>) => void)(...args);
      } catch (error) {
        this.#log(
          `A listener to the core's connection failed: ${String(error)}`,
        );
      }
    }
  }

  #setState(state: ClientState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.#emit('state', state);
  }

  #hook(client: LinkClient): void {
    const stopEvents = client.on('event', (event) => {
      if (client === this.#current && !this.#closed) this.#emit('event', event);
    });
    const stopState = client.on('state', (state) => {
      if (client !== this.#current || this.#closed || this.#replacing) return;
      if (state === 'gone') {
        // Nothing more is taken from a client that gave up.
        this.#unhook();
        this.#setState('reconnecting');
        this.#replace();
        return;
      }
      this.#setState(state);
    });
    this.#unhook = () => {
      stopEvents();
      stopState();
    };
  }

  #cancelRetry(): void {
    if (this.#retry === null) return;
    this.#timers.clear(this.#retry);
    this.#retry = null;
  }

  /** Makes a new connection in place of one that gave up, trying again
   *  after a wait while none can be made. */
  #replace(): void {
    if (this.#closed || this.#replacing) return;
    this.#replacing = true;
    this.#log("The core's connection gave up; a new one is made.");
    void this.#attempt();
  }

  async #attempt(): Promise<void> {
    if (this.#closed) return;
    let next: LinkClient;
    try {
      next = await this.#reach();
    } catch (error) {
      if (this.#closed) return;
      const wait = reachAgainWait(this.#tries);
      this.#tries += 1;
      this.#log(
        `The core couldn't be reached again (${String(error)}); trying in ${wait} ms.`,
      );
      this.#retry = this.#timers.set(() => {
        this.#retry = null;
        void this.#attempt();
      }, wait);
      return;
    }
    if (this.#closed) {
      next.close();
      return;
    }
    this.#unhook();
    this.#current.close();
    this.#current = next;
    this.#hook(next);
    // Followed again: what was followed before, and anything asked for
    // while this was being done.
    const done = new Set<Topic>();
    for (;;) {
      const missing = [...this.#wanted].filter((topic) => !done.has(topic));
      if (missing.length === 0) break;
      try {
        await next.subscribe(missing);
      } catch (error) {
        this.#log(
          `What was followed couldn't be followed again: ${String(error)}`,
        );
        break;
      }
      if (this.#closed || next !== this.#current) return;
      for (const topic of missing) done.add(topic);
    }
    if (this.#closed || next !== this.#current) return;
    this.#replacing = false;
    this.#tries = 0;
    if (next.state === 'gone') {
      this.#replace();
      return;
    }
    this.#setState(next.state);
  }
}

// Telling the pages, starting the core, and its version.

/** What CoreLife needs of the app's connection. */
export type LifeClient = Pick<LastingClient, 'state' | 'welcome' | 'call'> & {
  on(name: 'state', listener: (state: ClientState) => void): () => void;
};

export type CoreLifeDeps = {
  client: LifeClient;
  /** Starts a core, unless one is starting (see coreStarter). */
  start: () => Promise<boolean>;
  /** The version of the core the app carries, or null if unknown. */
  carried: string | null;
  /** Tells the pages the core is away (the words), or back (null). */
  show: (away: CoreAway) => void;
  timers?: LifeTimers;
  log?: (line: string) => void;
};

/**
 * Follows the app's connection to the core: tells the pages while the core
 * is away, starts a core if it stays away, and asks an older core to make
 * way for the one the app carries.
 */
export class CoreLife {
  #away: CoreAway = null;
  #timer: unknown = null;
  #tries = 0;
  #stopped = false;
  #unlisten: (() => void) | null = null;
  readonly #asked = new Set<string>();
  readonly #deps: CoreLifeDeps;
  readonly #timers: LifeTimers;
  readonly #log: (line: string) => void;

  constructor(deps: CoreLifeDeps) {
    this.#deps = deps;
    this.#timers = deps.timers ?? realTimers;
    this.#log = deps.log ?? (() => {});
  }

  /** What the pages are told now. */
  get away(): CoreAway {
    return this.#away;
  }

  /** Starts following the connection, from where it is now. */
  start(): void {
    if (this.#stopped || this.#unlisten) return;
    this.#unlisten = this.#deps.client.on('state', (state) =>
      this.#onState(state),
    );
    this.#onState(this.#deps.client.state);
  }

  /** Stops following it, as the app goes: no core is started after this. */
  stop(): void {
    this.#stopped = true;
    this.#unlisten?.();
    this.#unlisten = null;
    this.#cancelTimer();
  }

  #cancelTimer(): void {
    if (this.#timer === null) return;
    this.#timers.clear(this.#timer);
    this.#timer = null;
  }

  #show(away: CoreAway): void {
    if (this.#away === away) return;
    this.#away = away;
    try {
      this.#deps.show(away);
    } catch (error) {
      this.#log(`The pages couldn't be told of the core: ${String(error)}`);
    }
  }

  #onState(state: ClientState): void {
    if (this.#stopped) return;
    if (state === 'connected') {
      this.#cancelTimer();
      this.#tries = 0;
      this.#show(null);
      this.#checkVersion();
      return;
    }
    if (state === 'gone') {
      // Closed by the app: nothing more to follow or start.
      this.#cancelTimer();
      return;
    }
    if (this.#away !== null) return;
    this.#show(RECONNECTING);
    this.#arm(AWAY_BEFORE_START_MS);
  }

  /** After `ms`, if the core is still away, a core is started. */
  #arm(ms: number): void {
    this.#cancelTimer();
    this.#timer = this.#timers.set(() => {
      this.#timer = null;
      if (this.#stopped || this.#deps.client.state === 'connected') return;
      this.#tries += 1;
      this.#deps
        .start()
        .then((started) => {
          if (started) this.#log('The core stayed away, so one was started.');
        })
        .catch((error: unknown) => {
          this.#log(`The core couldn't be started: ${String(error)}`);
        });
      this.#arm(startWait(this.#tries));
    }, ms);
  }

  /** Asks a core older than the app's to restart once it is idle; its jobs
   *  finish first, and the app reaches the new one as it comes back. */
  #checkVersion(): void {
    const core = this.#deps.client.welcome?.core;
    if (
      !shouldAskRestart({
        core,
        carried: this.#deps.carried,
        asked: this.#asked,
      })
    ) {
      return;
    }
    this.#asked.add(core as string);
    this.#log(
      `The core is ${String(core)}, older than ${String(this.#deps.carried)}: it is asked to restart.`,
    );
    this.#deps.client
      .call('core.restart', { whenIdle: true })
      .then((answer: unknown) => {
        if (isRecord(answer) && answer.stopping === false) {
          this.#log(
            `The core won't restart yet: ${String(answer.message).slice(0, 200)}`,
          );
        }
      })
      .catch((error: unknown) => {
        this.#log(`The core couldn't be asked to restart: ${String(error)}`);
      });
  }
}
