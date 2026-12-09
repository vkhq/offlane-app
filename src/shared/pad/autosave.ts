// SPDX-License-Identifier: GPL-3.0-or-later
// Saving a Pad page as it is written, with no Save button. A change is
// saved once typing pauses, and at the latest a few seconds after the first
// change not yet saved, so a long run of typing is never all at risk. One
// save is under way at a time; what changes during it is saved after it.
// A page is made in the core only once there is something in it.
//
// Pure: the core's calls, the clock and the timer are passed in.
import { padTextProblem } from 'offlane-core/shared/launcher/pad';

/** How long typing pauses before a save. */
export const SAVE_PAUSE_MS = 600;
/** The longest a change waits to be saved while typing goes on. */
export const SAVE_AT_MOST_MS = 4000;

export type SaveState =
  | { kind: 'saved' }
  | { kind: 'unsaved' }
  | { kind: 'saving' }
  | { kind: 'failed'; message: string };

export interface SaverDeps {
  /** Makes the page with this text; answers its id and when it was saved. */
  create(text: string): Promise<{ id: string; updated: number }>;
  /** Saves the page's text, if it is as last saved (`updated`); answers
   *  when it was saved now. */
  update(
    id: string,
    text: string,
    updated: number,
  ): Promise<{ updated: number }>;
  /** The page's text as it is in the editor now. */
  read(): string;
  /** Runs `fn` after `ms`; answers a function that stops it. */
  later(fn: () => void, ms: number): () => void;
  now(): number;
  /** Told each time how saving stands. */
  onState(state: SaveState): void;
}

/** The page as last saved: its id (null until it is made), when, and its
 *  text then. */
export interface SavedPage {
  id: string | null;
  updated: number;
  text: string;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export class Saver {
  private saved: SavedPage;
  /** Counts changes, so a save knows whether more came while it ran. */
  private changes = 0;
  private savedChanges = 0;
  /** When the oldest change not yet saved was made. */
  private firstUnsaved: number | null = null;
  private stopTimer: (() => void) | null = null;
  private running: Promise<void> | null = null;
  private closed = false;

  constructor(
    private readonly deps: SaverDeps,
    page: SavedPage,
  ) {
    this.saved = { ...page };
  }

  /** The page's id, once it has been made. */
  get id(): string | null {
    return this.saved.id;
  }

  /** When the page was last saved, as the core has it. */
  get updated(): number {
    return this.saved.updated;
  }

  /** Whether anything is still to be saved. */
  get pending(): boolean {
    return this.changes !== this.savedChanges;
  }

  /** The editor's text changed. */
  changed(): void {
    if (this.closed) return;
    this.changes++;
    const now = this.deps.now();
    this.firstUnsaved ??= now;
    this.deps.onState({ kind: 'unsaved' });
    this.stopTimer?.();
    const waited = now - this.firstUnsaved;
    const wait = Math.max(0, Math.min(SAVE_PAUSE_MS, SAVE_AT_MOST_MS - waited));
    this.stopTimer = this.deps.later(() => {
      this.stopTimer = null;
      void this.save().catch(() => {});
    }, wait);
  }

  /** Saves now whatever is still to be saved, and waits for it: before the
   *  window hides, another page opens, or a picture needs the page made. */
  async flush(): Promise<void> {
    this.stopTimer?.();
    this.stopTimer = null;
    if (this.running) await this.running;
    if (this.pending) await this.save();
  }

  /** Makes the page now, even with nothing in it, and answers its id: a
   *  picture has to belong to a page. */
  async ensurePage(): Promise<string> {
    await this.flush();
    if (this.saved.id) return this.saved.id;
    this.changes++;
    await this.save(true);
    if (!this.saved.id) throw new Error('This page couldn’t be made.');
    return this.saved.id;
  }

  /** Stops saving: the page is no longer shown. What wasn't flushed first
   *  is let go of. */
  close(): void {
    this.closed = true;
    this.stopTimer?.();
    this.stopTimer = null;
  }

  private save(always = false): Promise<void> {
    if (this.running) {
      // A save is under way: the next one follows it.
      return this.running.then(() => this.save(always));
    }
    this.running = this.write(always).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async write(always: boolean): Promise<void> {
    // Closed, the editor may already show another page: nothing of it is
    // read, nor saved here.
    if (this.closed) return;
    const changes = this.changes;
    const text = this.deps.read();
    const done = () => {
      this.savedChanges = changes;
      if (!this.pending) {
        this.firstUnsaved = null;
        this.deps.onState({ kind: 'saved' });
      }
    };
    // Nothing new, or nothing yet worth making a page for.
    if (
      (this.saved.id !== null && text === this.saved.text) ||
      (this.saved.id === null && text === '' && !always)
    ) {
      done();
      return;
    }
    const problem = padTextProblem(text);
    if (problem) {
      this.firstUnsaved = null;
      this.deps.onState({ kind: 'failed', message: problem });
      throw new Error(problem);
    }
    this.deps.onState({ kind: 'saving' });
    try {
      if (this.saved.id === null) {
        const made = await this.deps.create(text);
        this.saved = { id: made.id, updated: made.updated, text };
      } else {
        const { updated } = await this.deps.update(
          this.saved.id,
          text,
          this.saved.updated,
        );
        this.saved = { ...this.saved, updated, text };
      }
    } catch (error) {
      // Kept as unsaved: the next change, or a flush, tries again.
      this.firstUnsaved = null;
      this.deps.onState({ kind: 'failed', message: messageOf(error) });
      throw error;
    }
    done();
    // More came while this one ran.
    if (this.pending && !this.closed && !this.stopTimer) {
      this.firstUnsaved ??= this.deps.now();
      this.stopTimer = this.deps.later(() => {
        this.stopTimer = null;
        void this.save().catch(() => {});
      }, SAVE_PAUSE_MS);
    }
  }
}
