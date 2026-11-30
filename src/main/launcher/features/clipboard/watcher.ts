// Looks at the clipboard once a second while clipboard history is on, and
// keeps what is new. Electron has no event for a change, nor the change
// counter macOS keeps, so the content itself is compared, by its keyed hash.
//
// Before anything is read, each time, the markers password managers put
// beside a password are looked for; a copy with one is never read. Nothing
// copied is ever logged.
//
// No Electron import: the clipboard, the thumbnail maker and the clock are
// passed in, so unit tests can load it.
import {
  classify,
  MAX_CLIP_TEXT,
  MAX_IMAGE_BYTES,
  PAUSE_MS,
  POLL_MS,
  SECRET_MARKERS,
} from '../../../../shared/launcher/clipboard';
import type { Clock } from '../../scheduler';
import type { ClipHistory, CopiedImage } from './history';

/** The clipboard, as the watcher reads it. */
export interface ClipboardSource {
  /** Whether it holds data of this type: one of SECRET_MARKERS. */
  has(format: string): Promise<boolean>;
  readText(): Promise<string>;
  /** Its picture as PNG, if it holds one; 'too-big' for one over `max`
   *  bytes, which isn't read. */
  readImage(max: number): Promise<Buffer | 'too-big' | null>;
}

export interface WatcherDeps {
  source: ClipboardSource;
  history: Pick<ClipHistory, 'mac' | 'addText' | 'addImage'>;
  /** A picture's size and its thumbnail; throws for what isn't one. */
  thumbnail: (png: Buffer) => Promise<Omit<CopiedImage, 'png'>>;
  clock?: Clock;
}

const realClock: Clock = {
  now: Date.now,
  wait: (ms, then) => {
    const timer = setTimeout(then, ms);
    return () => clearTimeout(timer);
  },
};

export class ClipboardWatcher {
  private readonly clock: Clock;
  /** Rises each time it starts or stops: a look begun before is dropped. */
  private session = 0;
  private running = false;
  private callOff: (() => void) | null = null;
  /** The hash of what was on the clipboard at the last look. */
  private last: string | null = null;
  /** Rises when Offlane itself copies: a look begun before is dropped. */
  private copies = 0;
  /** The first look since it started, or since a pause: what is on the
   *  clipboard by then was copied while it wasn't to be kept. */
  private first = true;
  /** Offlane copied a picture back: macOS may hand it back in other bytes,
   *  so the next picture read is taken to be that one. */
  private ownImage = false;
  private pausedUntil = 0;
  /** The look under way, if any. */
  private looking: Promise<void> | null = null;

  constructor(private readonly deps: WatcherDeps) {
    this.clock = deps.clock ?? realClock;
  }

  /** Starts looking, if it isn't. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.session += 1;
    this.first = true;
    this.next(0);
  }

  /** Stops at once: a look under way keeps nothing. */
  stop(): void {
    this.running = false;
    this.session += 1;
    this.callOff?.();
    this.callOff = null;
    this.pausedUntil = 0;
  }

  isRunning(): boolean {
    return this.running;
  }

  /** Keeps nothing for five minutes. */
  pause(ms = PAUSE_MS): void {
    this.first = true;
    this.pausedUntil = this.clock.now() + ms;
  }

  resume(): void {
    this.pausedUntil = 0;
  }

  isPaused(): boolean {
    return this.running && this.clock.now() < this.pausedUntil;
  }

  /**
   * Offlane is putting something kept on the clipboard, which has this
   * hash: it isn't a new copy. Its row is moved to the top by the caller.
   */
  ownCopy(hash: string, kind: 'text' | 'image'): void {
    this.copies += 1;
    this.last = hash;
    this.ownImage = kind === 'image';
  }

  /** Waits, then looks; the next wait begins only once a look is done, so
   *  a slow one never overlaps the next. */
  private next(ms: number): void {
    const session = this.session;
    this.callOff = this.clock.wait(ms, () => {
      this.callOff = null;
      this.looking = this.look().finally(() => {
        this.looking = null;
        if (this.running && session === this.session) this.next(POLL_MS);
      });
    });
  }

  /** Once the look under way, if any, is done: for tests. */
  async idle(): Promise<void> {
    await this.looking;
  }

  /** One look at the clipboard. Exposed for tests. */
  async look(): Promise<void> {
    if (!this.running || this.isPaused()) return;
    const session = this.session;
    const copies = this.copies;
    const current = () =>
      this.running &&
      session === this.session &&
      copies === this.copies &&
      !this.isPaused();
    try {
      const first = this.first;
      const secret = await this.secret();
      // Stopped, paused or started again meanwhile: the next look is first.
      if (!current()) return;
      this.first = false;
      if (secret) return;
      const text = await this.deps.source.readText();
      if (text.trim()) {
        // Something else was copied since that picture.
        if (current()) this.ownImage = false;
        if (text.length > MAX_CLIP_TEXT) return;
        const hash = this.deps.history.mac('text', text);
        if (!hash || !(await this.isNew(hash, first, current))) return;
        this.deps.history.addText(text, classify(text), hash);
        return;
      }
      const png = await this.deps.source.readImage(MAX_IMAGE_BYTES);
      if (!png || png === 'too-big') return;
      const hash = this.deps.history.mac('image', png);
      if (!hash) return;
      if (this.ownImage && current()) {
        this.ownImage = false;
        this.last = hash;
        return;
      }
      if (!(await this.isNew(hash, first, current))) return;
      const made = await this.deps.thumbnail(png);
      if (!current()) return;
      await this.deps.history.addImage({ ...made, png }, hash);
    } catch (error) {
      // Its message, never what was copied.
      console.error(
        '[launcher] Clipboard history missed a copy:',
        error instanceof Error ? error.message : 'unknown error',
      );
    }
  }

  /**
   * Whether what has this hash is to be kept: it is new since the last look,
   * which the first one only takes note of,
   * no marker was put beside it meanwhile, and nothing has changed under the
   * look (stopped, or Offlane copied). Remembers it either way.
   */
  private async isNew(
    hash: string,
    first: boolean,
    current: () => boolean,
  ): Promise<boolean> {
    if (hash === this.last || !current()) return false;
    // Marked while it was read: read just as a password was copied.
    if (await this.secret()) return false;
    if (!current()) return false;
    this.last = hash;
    return !first;
  }

  /** Whether what is on the clipboard is marked not to be kept. If that
   *  can't be told, it is taken to be. */
  private async secret(): Promise<boolean> {
    try {
      const marked = await Promise.all(
        SECRET_MARKERS.map((marker) => this.deps.source.has(marker)),
      );
      return marked.some(Boolean);
    } catch {
      return true;
    }
  }
}
