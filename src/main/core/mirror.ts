// SPDX-License-Identifier: GPL-3.0-or-later
// A copy of the core's state for the app's own screen: tool jobs, downloads,
// toolkits, engines, what this Mac can do, and settings. The Dock's bar, the
// tray and Settings read it without waiting, as they read the work's own
// objects while it ran in the app's process. It is a cache, never a second
// owner: nothing here changes the core's state, and a change the app asks
// for shows here only once the core has answered or told of it.
//
// The copy is filled by asking the core for each list, and kept current by
// the events the core sends as things change. After the core is lost and
// reached again, or after it says this client fell behind, everything is
// asked for afresh; until then the last copy is still read, and the copy
// says it may be stale, so nothing is run on the strength of it.
//
// Nothing here imports Electron, so tests drive it with a fake client.
import type { CoreEvent } from 'offlane-core/client';
import type { EngineDownloadsView } from 'offlane-core/shared/engineDownloads';
import { ENGINE_DOWNLOADS_IPC } from 'offlane-core/shared/engineDownloads';
import type { EngineView } from 'offlane-core/shared/engines';
import { ENGINE_IPC } from 'offlane-core/shared/engines';
import { MAC_IPC, type MacView } from 'offlane-core/shared/helper/reasons';
import { IPC } from 'offlane-core/shared/ipc';
import type { ToolkitStatus } from 'offlane-core/shared/toolkits';
import type { ToolJob } from 'offlane-core/shared/tools';
import type { Job, Settings } from 'offlane-core/shared/types';
import { LAGGED_TOPIC, type Topic } from 'offlane-core/shared/core/topics';

/** Where the client is, as the core's client says. */
export type MirrorClientState = 'connected' | 'reconnecting' | 'gone';

/** What the mirror needs of the core's client; CoreClient is one. */
export interface MirrorClient {
  readonly state: MirrorClientState;
  call(method: string, params?: unknown): Promise<unknown>;
  subscribe(topics: readonly Topic[]): Promise<Topic[]>;
  on<K extends keyof MirrorListeners>(
    name: K,
    listener: MirrorListeners[K],
  ): () => void;
}

export type MirrorListeners = {
  event: (event: CoreEvent) => void;
  state: (state: MirrorClientState) => void;
};

/** The parts of the copy, each told of as it changes. `fresh` is told when
 *  the copy becomes, or stops being, one that may be trusted. */
export type MirrorPart =
  | 'tools'
  | 'downloads'
  | 'toolkits'
  | 'engines'
  | 'engineDownloads'
  | 'mac'
  | 'settings'
  | 'fresh';

/** The topics the copy follows. Settings have none: only the app changes
 *  them, and the core's answer to each change is the new settings. */
export const MIRROR_TOPICS: readonly Topic[] = Object.freeze([
  IPC.toolJobUpdated,
  IPC.toolJobRemoved,
  IPC.jobUpdated,
  IPC.jobRemoved,
  IPC.toolkitsChanged,
  ENGINE_IPC.changed,
  ENGINE_DOWNLOADS_IPC.changed,
  MAC_IPC.changed,
]);

/** The least time between two requests that the core look at this Mac
 *  again, as the main window gains focus. */
export const MAC_REFRESH_GAP_MS = 60_000;

/** The waits before asking again after a refresh failed: from 1 s, doubling
 *  to at most 30 s, so a core that can't answer is never asked in a loop. */
export const RETRY_MIN_MS = 1000;
export const RETRY_MAX_MS = 30_000;

/** A timer, as the mirror uses it; tests give their own. */
export type MirrorTimers = {
  set(run: () => void, ms: number): unknown;
  clear(timer: unknown): void;
  now(): number;
};

const realTimers: MirrorTimers = {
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

/** A job's id as an event or a list gives it: a short, non-empty string. */
const jobId = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 64
    ? value
    : null;

const idOf = (value: unknown): string | null =>
  isRecord(value) ? jobId(value.id) : null;

/**
 * Jobs by id, in the order the core lists them: oldest first, by when each
 * was made, as both of its lists are.
 */
class JobCopy<J extends { id: string; createdAt: number }> {
  private readonly jobs = new Map<string, J>();

  /** Every job, oldest first. */
  list(): J[] {
    return [...this.jobs.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  get(id: string): J | undefined {
    return this.jobs.get(id);
  }

  /** The whole list, as the core gave it. Anything that isn't a job is
   *  left out. */
  replace(raw: unknown): void {
    this.jobs.clear();
    if (!Array.isArray(raw)) return;
    for (const job of raw) {
      const id = idOf(job);
      if (id) this.jobs.set(id, job as J);
    }
  }

  /** One job, as an event gave it; false if it wasn't one. */
  update(raw: unknown): boolean {
    const id = idOf(raw);
    if (!id) return false;
    this.jobs.set(id, raw as J);
    return true;
  }

  /** One job gone, by the id an event gave; false if it wasn't here. */
  remove(raw: unknown): boolean {
    const id = jobId(raw);
    return id ? this.jobs.delete(id) : false;
  }
}

/** One job list of the copy, read as the work's own list was. */
export interface JobList<J> {
  list(): J[];
  get(id: string): J | undefined;
}

/**
 * The copy. Made with the core's client, then started; read at any time.
 * Before its first refresh, each part is empty (lists) or null.
 */
export class CoreMirror {
  private readonly toolJobs = new JobCopy<ToolJob>();
  private readonly downloadJobs = new JobCopy<Job>();
  private toolkitList: ToolkitStatus[] = [];
  private engineView: EngineView | null = null;
  private engineDownloadsView: EngineDownloadsView | null = null;
  private macView: MacView | null = null;
  private settingsNow: Settings | null = null;

  /** Whether the copy has been filled since the core was last reached and
   *  nothing has been missed since. */
  private freshNow = false;
  /** Counts refreshes, so that one overtaken by a later one is dropped. */
  private generation = 0;
  private retries = 0;
  private retryTimer: unknown = null;
  private lastMacRefresh: number | null = null;
  private stopped = false;
  private readonly unlisten: (() => void)[] = [];
  private readonly listeners = new Set<(part: MirrorPart) => void>();
  private readonly timers: MirrorTimers;
  private readonly log: (line: string) => void;

  /** Tool jobs, as `tools.list()` gave them. */
  readonly tools: JobList<ToolJob> = this.toolJobs;
  /** Downloads, as the download manager's `list()` gave them. */
  readonly downloads: JobList<Job> = this.downloadJobs;

  constructor(
    private readonly client: MirrorClient,
    options: { timers?: MirrorTimers; log?: (line: string) => void } = {},
  ) {
    this.timers = options.timers ?? realTimers;
    this.log = options.log ?? (() => {});
  }

  /** Every toolkit's status. */
  toolkits(): ToolkitStatus[] {
    return this.toolkitList;
  }

  /** The engines each tool offers on this Mac, or null before the first
   *  answer. */
  engines(): EngineView | null {
    return this.engineView;
  }

  /** Engine downloads, or null before the first answer. */
  engineDownloads(): EngineDownloadsView | null {
    return this.engineDownloadsView;
  }

  /** What this Mac can do, or null before the first answer. */
  mac(): MacView | null {
    return this.macView;
  }

  /** The settings, or null before the first answer. */
  settings(): Settings | null {
    return this.settingsNow;
  }

  /** Whether the copy is current: filled since the core was last reached,
   *  with nothing missed. */
  get fresh(): boolean {
    return this.freshNow && this.client.state === 'connected';
  }

  /**
   * Whether a run may be started from what the copy shows. Not while the
   * copy may be stale: what it shows (a toolkit installed, an engine ready)
   * may no longer be so.
   */
  mayRun(): boolean {
    return this.fresh;
  }

  /** Listens for changes to the copy; gives a function that stops it. */
  onChange(listener: (part: MirrorPart) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Starts following the core: its events, its comings and goings, and a
   * first fill. Resolves once the first refresh has ended, well or not; a
   * failed one is tried again by itself.
   */
  async start(): Promise<void> {
    if (this.stopped || this.unlisten.length > 0) return;
    this.unlisten.push(
      // The client tells of an event as soon as it reads it, but settles a
      // call's answer a moment later, as a promise does. Taking each event a
      // moment later too keeps them in the order they came on the wire, so
      // an event sent after a list's answer is never undone by that list.
      this.client.on('event', (event) =>
        queueMicrotask(() => this.onEvent(event)),
      ),
      this.client.on('state', (state) => this.onState(state)),
    );
    await this.refresh();
  }

  /** Stops following the core. The copy is kept, and says it is stale. */
  stop(): void {
    this.stopped = true;
    for (const unlisten of this.unlisten.splice(0)) unlisten();
    this.cancelRetry();
    this.generation += 1;
    this.setFresh(false);
  }

  /**
   * Asks the core to change settings, and keeps the settings it answers
   * with. Fails as the core's call failed; the copy is then unchanged.
   */
  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const settings = (await this.client.call(
      'settings.update',
      patch,
    )) as Settings;
    if (isRecord(settings) && !this.stopped) {
      this.settingsNow = settings;
      this.tell('settings');
    }
    return settings;
  }

  /**
   * The main window gained focus: the core is asked to look at this Mac
   * again, at most once a minute, since what it can do may have changed in
   * System Settings meanwhile. The answer comes as an event.
   */
  windowFocused(): void {
    if (this.stopped || this.client.state !== 'connected') return;
    const now = this.timers.now();
    if (
      this.lastMacRefresh !== null &&
      now - this.lastMacRefresh < MAC_REFRESH_GAP_MS
    ) {
      return;
    }
    this.lastMacRefresh = now;
    this.client.call('mac.refresh').catch((error: unknown) => {
      this.log(`This Mac couldn't be looked at again: ${String(error)}`);
    });
  }

  private tell(part: MirrorPart): void {
    for (const listener of this.listeners) {
      try {
        listener(part);
      } catch (error) {
        this.log(`A listener to the core's copy failed: ${String(error)}`);
      }
    }
  }

  private setFresh(fresh: boolean): void {
    if (this.freshNow === fresh) return;
    this.freshNow = fresh;
    this.tell('fresh');
  }

  private onState(state: MirrorClientState): void {
    if (this.stopped) return;
    if (state === 'connected') {
      // Anything may have changed while the core was away.
      this.retries = 0;
      void this.refresh();
      return;
    }
    // Away, or gone for good: the copy is kept for reading, but no longer
    // trusted, and no refresh still under way may mark it so.
    this.generation += 1;
    this.cancelRetry();
    this.setFresh(false);
  }

  private onEvent({ topic, data }: CoreEvent): void {
    if (this.stopped) return;
    switch (topic) {
      case LAGGED_TOPIC:
        // Events were dropped: whatever they told is asked for afresh.
        this.setFresh(false);
        void this.refresh();
        return;
      case IPC.toolJobUpdated:
        if (this.toolJobs.update(data)) this.tell('tools');
        return;
      case IPC.toolJobRemoved:
        if (this.toolJobs.remove(data)) this.tell('tools');
        return;
      case IPC.jobUpdated:
        if (this.downloadJobs.update(data)) this.tell('downloads');
        return;
      case IPC.jobRemoved:
        if (this.downloadJobs.remove(data)) this.tell('downloads');
        return;
      case IPC.toolkitsChanged:
        if (Array.isArray(data)) {
          this.toolkitList = data as ToolkitStatus[];
          this.tell('toolkits');
        }
        return;
      case ENGINE_IPC.changed:
        if (isRecord(data)) {
          this.engineView = data as EngineView;
          this.tell('engines');
        }
        return;
      case ENGINE_DOWNLOADS_IPC.changed:
        if (isRecord(data)) {
          this.engineDownloadsView = data as unknown as EngineDownloadsView;
          this.tell('engineDownloads');
        }
        return;
      case MAC_IPC.changed:
        if (isRecord(data)) {
          this.macView = data as MacView;
          this.tell('mac');
        }
        return;
      default:
        // Topics the copy doesn't keep, followed by others on the client.
        return;
    }
  }

  private cancelRetry(): void {
    if (this.retryTimer === null) return;
    this.timers.clear(this.retryTimer);
    this.retryTimer = null;
  }

  /** Each part of the copy: the call that gives it whole, and how its answer
   *  is kept. */
  private readonly sources: readonly {
    part: Exclude<MirrorPart, 'fresh'>;
    method: string;
    params?: unknown;
    keep: (answer: unknown) => void;
  }[] = [
    {
      part: 'tools',
      method: 'jobs.list',
      keep: (answer) => this.toolJobs.replace(answer),
    },
    {
      part: 'downloads',
      method: 'dl.list',
      params: {},
      keep: (answer) => this.downloadJobs.replace(answer),
    },
    {
      part: 'toolkits',
      method: 'toolkits.list',
      keep: (answer) => {
        this.toolkitList = Array.isArray(answer)
          ? (answer as ToolkitStatus[])
          : [];
      },
    },
    {
      part: 'engines',
      method: 'engines.view',
      keep: (answer) => {
        this.engineView = isRecord(answer) ? (answer as EngineView) : null;
      },
    },
    {
      part: 'engineDownloads',
      method: 'engines.downloads',
      keep: (answer) => {
        this.engineDownloadsView = isRecord(answer)
          ? (answer as unknown as EngineDownloadsView)
          : null;
      },
    },
    {
      part: 'mac',
      method: 'mac.view',
      keep: (answer) => {
        this.macView = isRecord(answer) ? (answer as MacView) : null;
      },
    },
    {
      part: 'settings',
      method: 'settings.get',
      keep: (answer) => {
        this.settingsNow = isRecord(answer) ? (answer as Settings) : null;
      },
    },
  ];

  /**
   * Fills the whole copy from the core. The topics are followed first, and
   * the lists asked for only once the core has said so: every change after
   * that comes as an event. Each answer is kept as soon as it comes, so an
   * event that came before it, and so was sent before it, is replaced by
   * it, and one that comes after it is kept on top. A refresh overtaken by
   * a later one, or by the core going, changes nothing more.
   */
  private async refresh(): Promise<void> {
    if (this.stopped) return;
    this.cancelRetry();
    const generation = ++this.generation;
    const current = () => !this.stopped && generation === this.generation;
    if (this.client.state !== 'connected') return;
    try {
      // Again on every refresh, which waits until they are followed. (The
      // client also asks for them anew itself, before it says it is back.)
      await this.client.subscribe(MIRROR_TOPICS);
      if (!current()) return;
      await Promise.all(
        this.sources.map(({ part, method, params, keep }) =>
          this.client.call(method, params).then((answer) => {
            if (!current()) return;
            keep(answer);
            this.tell(part);
          }),
        ),
      );
      if (!current()) return;
      this.retries = 0;
      this.setFresh(true);
    } catch (error) {
      if (!current()) return;
      this.log(`The core's state couldn't be read: ${String(error)}`);
      this.setFresh(false);
      // Asked again after a while, unless the core goes first: reaching it
      // again brings a refresh of its own.
      const wait = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** this.retries);
      this.retries += 1;
      this.retryTimer = this.timers.set(() => {
        this.retryTimer = null;
        void this.refresh();
      }, wait);
    }
  }
}
