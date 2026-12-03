// How far the work under way has got, as a bar on the Dock icon: tool jobs
// and downloads together. macOS draws it on the app's icon, which is there
// only while the main window is; so it is set through that window, even
// minimised or hidden, as the icon still shows, never one that is destroyed,
// and set again when it shows. No Electron import, so unit tests can load it.
import type { JobStatus } from 'offlane-core/shared/types';
import type { ToolJob } from 'offlane-core/shared/tools';
import { Throttle, type ThrottleTimers } from 'offlane-core/shared/throttle';

/** The least time between two changes to the bar: twice a second. */
export const DOCK_MS = 500;

/** Downloads under way, or waiting their turn. */
const DOWNLOADING: readonly JobStatus[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
];

/** One thing under way: how far it is, 0 to 100, or null if it can't
 *  tell. */
export interface Under {
  progress: number | null;
}

/** What is under way of these tool jobs and downloads. */
export function underWay(
  jobs: readonly Pick<ToolJob, 'status' | 'progress'>[],
  downloads: readonly {
    status: JobStatus;
    progress?: { percent: number | null };
  }[],
): Under[] {
  return [
    ...jobs
      .filter(({ status }) => status === 'queued' || status === 'running')
      .map(({ progress }) => ({ progress })),
    ...downloads
      .filter(({ status }) => DOWNLOADING.includes(status))
      .map(({ progress }) => ({ progress: progress?.percent ?? null })),
  ];
}

/**
 * The bar's value: −1 (none) with nothing under way, else how far they
 * are together, 0 to 1. One that can't tell counts as not begun, so the
 * bar never runs ahead of what is known.
 */
export function dockValue(under: readonly Under[]): number {
  if (under.length === 0) return -1;
  const total = under.reduce(
    (sum, { progress }) => sum + Math.min(100, Math.max(0, progress ?? 0)),
    0,
  );
  return Math.round((total / under.length) * 10) / 1000;
}

/** The main window, as far as the bar needs it. */
export interface DockWindow {
  setProgressBar(value: number): void;
  isDestroyed(): boolean;
}

export class DockProgress {
  /** What the bar should say now. */
  private value = -1;
  /** What it was last set to on the window there is; undefined for none
   *  yet, as for a window just made. */
  private shown: number | undefined;
  private readonly throttle: Throttle;

  constructor(
    private readonly window: () => DockWindow | null,
    timers?: ThrottleTimers,
  ) {
    this.throttle = new Throttle(() => this.apply(), DOCK_MS, timers);
  }

  /** What is under way now. The bar follows at most twice a second, but is
   *  cleared at once when nothing is. */
  update(under: readonly Under[]): void {
    this.value = dockValue(under);
    if (this.value === -1) this.throttle.flush();
    else this.throttle.call();
  }

  /** The window has shown, or is a new one: the bar is set on it again. */
  windowShown(): void {
    this.shown = undefined;
    this.throttle.flush();
  }

  /** The window is closing: no bar is left on an icon that outlives it. */
  windowClosing(): void {
    const window = this.window();
    if (!window || window.isDestroyed()) return;
    window.setProgressBar(-1);
    this.shown = -1;
  }

  private apply(): void {
    const window = this.window();
    if (!window || window.isDestroyed()) return;
    if (this.shown === this.value) return;
    window.setProgressBar(this.value);
    this.shown = this.value;
  }
}
