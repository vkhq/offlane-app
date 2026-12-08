// SPDX-License-Identifier: GPL-3.0-or-later
// The overlays on screen: which show, where each is, and when each goes.
// One window an overlay, never the key window, each put where the service
// asked and gone when it says, when its time is up, or when the launcher
// is turned off. A window whose overlay has gone is kept, hidden and told
// to show nothing, for the next of its kind, so a note shows at once.
// No Electron import: the windows and the displays are passed in, so unit
// tests drive this with fakes (see overlayWindow.ts for the real ones).
import {
  MAX_OVERLAYS,
  type OverlayRect,
  type OverlayView,
  overlayAnchor,
  overlayBounds,
  overlayHasMaterial,
  overlayPress,
} from '../../../shared/launcher/overlay';

/** One overlay's window, as this uses it. */
export interface OverlayWindow {
  /** Its page, by its number, to tell which overlay a press came from. */
  readonly pageId: number;
  setBounds(bounds: OverlayRect): void;
  /** Whether clicks and the pointer go through it. */
  setClickThrough(on: boolean): void;
  /** Tells its page what to show; null for nothing. */
  send(view: OverlayView | null): void;
  /** Shows it, once its page has what to draw, without taking the keys. */
  show(): void;
  hide(): void;
  destroy(): void;
}

export interface OverlaysDeps {
  /** Makes a window, hidden: on the screen's material, or clear. */
  make(material: boolean): OverlayWindow;
  /** Where the pointer is. */
  pointer(): { x: number; y: number };
  /** The work area of the display a point is on. */
  workArea(point: { x: number; y: number }): OverlayRect;
  /** An overlay was pressed: on a row of its list, or anywhere else. */
  pressed(id: string, itemId: string | null): void;
  /** Calls back after a time; what it answers stops it. The clock's own
   *  timer unless a test gives another. */
  later?: (fn: () => void, ms: number) => () => void;
}

interface Shown {
  view: OverlayView;
  window: OverlayWindow;
  material: boolean;
  /** Stops the timer it goes by, if it goes by itself. */
  cancel: (() => void) | null;
}

const clockLater = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

export class Overlays {
  /** Those on screen, by id, the oldest first. */
  private readonly shown = new Map<string, Shown>();
  /** A hidden window kept for the next overlay, of each kind. */
  private readonly spare = new Map<boolean, OverlayWindow>();
  private readonly later: NonNullable<OverlaysDeps['later']>;

  constructor(private readonly deps: OverlaysDeps) {
    this.later = deps.later ?? clockLater;
  }

  /** Shows an overlay, in place of any with its id. One more than there
   *  may be at once takes the place of the oldest. */
  show(view: OverlayView): void {
    const material = overlayHasMaterial(view);
    const before = this.shown.get(view.id);
    // One of another kind needs another window: the old one goes first.
    if (before && before.material !== material) this.hide(view.id);
    const kept = this.shown.get(view.id);
    kept?.cancel?.();
    if (!kept && this.shown.size >= MAX_OVERLAYS) {
      const [oldest] = this.shown.keys();
      this.hide(oldest);
    }
    const window = kept?.window ?? this.take(material);
    const pointer = this.deps.pointer();
    const area = this.deps.workArea(overlayAnchor(view.place, pointer));
    window.setBounds(overlayBounds(view, pointer, area));
    window.setClickThrough(view.clickThrough);
    window.send(view);
    window.show();
    this.shown.set(view.id, {
      view,
      window,
      material,
      cancel:
        view.ms === undefined
          ? null
          : this.later(() => {
              // Only if it is still the one this timer was started for.
              if (this.shown.get(view.id)?.view === view) this.hide(view.id);
            }, view.ms),
    });
  }

  /** The overlay with that id goes; nothing if there is none. */
  hide(id: string): void {
    const gone = this.shown.get(id);
    if (!gone) return;
    this.shown.delete(id);
    gone.cancel?.();
    gone.window.hide();
    // Its page keeps nothing of what it showed.
    gone.window.send(null);
    if (this.spare.has(gone.material)) gone.window.destroy();
    else this.spare.set(gone.material, gone.window);
  }

  /** Every overlay goes: the launcher's screen has stood down, or lost the
   *  service that would have told each to go. */
  hideAll(): void {
    // Taking one out of a map while going through it is safe.
    for (const id of this.shown.keys()) this.hide(id);
  }

  /** Gone for good, with the windows kept, as the launcher is turned off. */
  destroy(): void {
    this.hideAll();
    for (const window of this.spare.values()) window.destroy();
    this.spare.clear();
  }

  /** Which overlays show, by id, the oldest first. */
  ids(): string[] {
    return [...this.shown.keys()];
  }

  /**
   * A press, from an overlay's page, which is untrusted: taken only from
   * the page of an overlay that shows and takes clicks, and of a row only
   * if it lists it. Whether it was taken.
   */
  pressedFrom(pageId: number, itemId: unknown): boolean {
    for (const { view, window } of this.shown.values()) {
      if (window.pageId !== pageId) continue;
      const pressed = overlayPress(view, itemId);
      if (pressed === undefined) return false;
      this.deps.pressed(view.id, pressed);
      return true;
    }
    return false;
  }

  private take(material: boolean): OverlayWindow {
    const spare = this.spare.get(material);
    if (!spare) return this.deps.make(material);
    this.spare.delete(material);
    return spare;
  }
}
