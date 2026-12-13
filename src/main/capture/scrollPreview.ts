// SPDX-License-Identifier: GPL-3.0-or-later
// A scrolling capture's preview: while the person scrolls, a small picture
// of the long capture so far grows by the top right of the screen, so they
// can see what it holds. The capture is the core's: it tells how it grows,
// and answers a small copy of the picture so far when asked. This asks for
// one as the capture grows, one at a time, and draws it in a window of its
// own. The core tells of no end: the preview ends as the capture is taken,
// or once the core answers there is no scrolling capture under way (it was
// cancelled). The window is made as a capture starts and goes as it ends,
// so it costs nothing between captures.
//
// The window is kept out of what the screen's pictures hold, and placed
// away from the helper's bar of Done and Cancel (see previewBounds).
//
// No Electron import: the window, the screen and the core are passed in,
// so unit tests drive this with fakes (see windows.ts for the real one).
import { SCROLL_TOPIC } from 'offlane-core/shared/capture/scroll';
import { CAPTURE_TOPIC } from 'offlane-core/shared/capture/types';

import {
  type Box,
  PREVIEW_PAD,
  PREVIEW_WIDTH,
  type PreviewView,
  previewBounds,
} from '../../shared/capture/cardScreen';

/** The preview's window. Made hidden; shown without the keys or a click. */
export interface PreviewWindow {
  setBounds(bounds: Box): void;
  send(view: PreviewView | null): void;
  show(): void;
  hide(): void;
  destroy(): void;
}

export interface ScrollPreviewDeps {
  /** Calls one of the core's methods as the app; rejects with its error. */
  call(method: string, params?: unknown): Promise<unknown>;
  /** Makes the preview's window, hidden. */
  makeWindow(): PreviewWindow;
  /** The usable part of the screen the pointer is on now. */
  workArea(): Box;
  log(line: string): void;
  /** Calls back after a time; what it answers stops it. */
  later?: (fn: () => void, ms: number) => () => void;
}

const clockLater = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/** How often the core is asked again while a capture runs, though it told
 *  nothing new: a capture cancelled is known only by asking. */
export const POLL_MS = 1000;

/** How wide a picture is asked for: the preview's inside, twice over for a
 *  sharp screen, which is within the most the core makes (320). */
export const ASKED_WIDTH = (PREVIEW_WIDTH - 2 * PREVIEW_PAD) * 2;

/** The longest picture taken from the core, in base64 characters: far
 *  more than one at the asked width can need. */
const MOST_PICTURE = 4_000_000;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** How a scrolling capture is getting on, from what the core told; null
 *  where it isn't that. */
export function progressOf(
  data: unknown,
): { width: number; height: number; needsAccess: boolean } | null {
  if (typeof data !== 'object' || data === null) return null;
  const { width, height, needs } = data as Record<string, unknown>;
  if (typeof width !== 'number' || typeof height !== 'number') return null;
  return { width, height, needsAccess: needs === 'accessibility' };
}

/** The core's answer to capture.preview: the picture so far, null where no
 *  scrolling capture is under way, or undefined where it isn't that. */
export function previewOf(
  answer: unknown,
): { picture: string; width: number; height: number } | null | undefined {
  if (typeof answer !== 'object' || answer === null) return undefined;
  const { preview } = answer as { preview?: unknown };
  if (preview === null || preview === false) return null;
  if (typeof preview !== 'object' || preview === undefined) return undefined;
  const { jpeg, width, height } = preview as Record<string, unknown>;
  if (
    typeof jpeg !== 'string' ||
    jpeg.length === 0 ||
    jpeg.length > MOST_PICTURE ||
    !BASE64.test(jpeg) ||
    !isSize(width) ||
    !isSize(height)
  ) {
    return undefined;
  }
  return { picture: `data:image/jpeg;base64,${jpeg}`, width, height };
}

/** The preview of the scrolling capture under way, if any. */
export class ScrollPreview {
  private readonly later: NonNullable<ScrollPreviewDeps['later']>;
  private window: PreviewWindow | null = null;
  /** The screen the capture is on, as it started. */
  private workArea: Box | null = null;
  private view: PreviewView | null = null;
  /** A picture is being asked for; `again` asks once more as it comes. */
  private asking = false;
  private again = false;
  private stopPoll: (() => void) | null = null;

  constructor(private readonly deps: ScrollPreviewDeps) {
    this.later = deps.later ?? clockLater;
  }

  /** Whether a capture's preview is up. */
  get active(): boolean {
    return this.window !== null;
  }

  /** One of the core's capture topics. */
  heard(topic: string, data: unknown): void {
    if (topic === CAPTURE_TOPIC) {
      this.end();
      return;
    }
    if (topic !== SCROLL_TOPIC) return;
    const progress = progressOf(data);
    if (!progress) return;
    if (!this.window) this.start();
    const { view } = this;
    if (view && view.needsAccess !== progress.needsAccess) {
      this.draw({ ...view, needsAccess: progress.needsAccess });
    }
    this.ask();
  }

  /** The preview goes, as the app quits or the core is reached again. */
  stop(): void {
    this.end();
  }

  private start() {
    this.workArea = this.deps.workArea();
    this.window = this.deps.makeWindow();
    this.view = { picture: null, width: 0, height: 0, needsAccess: false };
    this.poll();
  }

  private poll() {
    this.stopPoll = this.later(() => {
      this.stopPoll = null;
      if (!this.window) return;
      this.ask();
      this.poll();
    }, POLL_MS);
  }

  private end() {
    this.stopPoll?.();
    this.stopPoll = null;
    this.window?.destroy();
    this.window = null;
    this.workArea = null;
    this.view = null;
    this.again = false;
  }

  private ask() {
    if (this.asking) {
      this.again = true;
      return;
    }
    this.asking = true;
    this.deps
      .call('capture.preview', { width: ASKED_WIDTH })
      .then(
        (answer) => this.answered(previewOf(answer)),
        (error: unknown) => {
          this.deps.log(
            `A scrolling capture's preview couldn't be had: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          this.end();
        },
      )
      .finally(() => {
        this.asking = false;
        if (this.again && this.window) {
          this.again = false;
          this.ask();
        }
      })
      .catch(() => {});
  }

  private answered(
    made: { picture: string; width: number; height: number } | null | undefined,
  ) {
    if (!this.window || !this.view) return;
    if (made === null) {
      this.end();
      return;
    }
    if (made === undefined) {
      this.deps.log("A scrolling capture's preview wasn't a picture.");
      return;
    }
    this.draw({ ...this.view, ...made });
  }

  private draw(view: PreviewView) {
    const { window, workArea } = this;
    if (!window || !workArea) return;
    this.view = view;
    // Nothing is shown until there is a picture, or words to show.
    if (!view.picture && !view.needsAccess) return;
    window.setBounds(
      previewBounds(
        workArea,
        view.picture ? { width: view.width, height: view.height } : null,
      ),
    );
    window.send(view);
    window.show();
  }
}
