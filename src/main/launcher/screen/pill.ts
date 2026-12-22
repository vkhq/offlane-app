// SPDX-License-Identifier: GPL-3.0-or-later
// The pill a hotkey's run shows near the pointer while the launcher's panel
// isn't there: a small window that never takes the keys or a click (the
// mouse passes through it), on the display with the pointer, gone a few
// seconds after the run ends. Its page is the launcher's, drawn as only
// the pill.
import { app, BrowserWindow, screen } from 'electron';

import {
  PILL_HEIGHT,
  PILL_MS,
  PILL_WIDTH,
  pillEnded,
  pillPlace,
  type PillView,
} from 'offlane-core/shared/launcher/pill';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';
import { experimentOn } from '../../experiments';
import { recoverPage } from '../../pageRecovery';
import { logWindowLife } from '../../windowLog';
import { keepInactive } from './appearance';
import { type Dress, dressDark } from './glass';
import { hiddenSaving, idleRelease, type HiddenSaving } from './hiddenSaving';
import { pageUrl } from './window';

declare const LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

export class Pill {
  private window: BrowserWindow | null = null;
  /** The run it follows. */
  private following: string | null = null;
  private hiding: ReturnType<typeof setTimeout> | null = null;
  /** The page has loaded, and listens. */
  private loaded = false;
  private last: PillView | null = null;
  /** What the hidden window gives back, where an experiment asks for it:
   *  its material. Its page is throttled while hidden as it is. */
  private saving: HiddenSaving | null = null;
  /** Where its experiment is on, the window is let go of once no run has
   *  shown it for a while, and made again for the next. */
  private readonly unused = idleRelease({
    on: experimentOn('pill-on-demand', app.isPackaged),
    release: () => {
      if (this.following) return;
      this.letGo();
    },
  });

  constructor(
    /** How a run goes: at once from the service in this process, or once
     *  the core has answered. */
    private readonly viewOf: (
      runId: string,
    ) => PillView | null | Promise<PillView | null>,
    /** Gives its window the launcher's glass, as the panel has. */
    private readonly dress: Dress = dressDark,
  ) {}

  /** Follows a run from now on, near the pointer, in place of any before;
   *  shown without taking the keys from the app in front. */
  follow(runId: string): void {
    this.following = runId;
    this.cancelHide();
    this.unused.busy();
    const window = this.make();
    this.saving?.showing();
    const pointer = screen.getCursorScreenPoint();
    const { workArea } = screen.getDisplayNearestPoint(pointer);
    const { x, y } = pillPlace(pointer, workArea);
    window.setBounds({ x, y, width: PILL_WIDTH, height: PILL_HEIGHT });
    this.changed();
    // Once its page is there: never an empty window.
    if (this.loaded) window.showInactive();
  }

  /** Its run has changed: said, and once it has ended, gone in a moment. */
  changed(): void {
    const runId = this.following;
    if (!runId || !this.window || this.window.isDestroyed()) return;
    const view = this.viewOf(runId);
    if (!(view instanceof Promise)) return this.show(runId, view);
    view.then(
      (answer) => this.show(runId, answer),
      (error: unknown) =>
        console.warn('[launcher] The run couldn’t be followed:', error),
    );
  }

  /** Says how the run goes, if it is still the one followed. */
  private show(runId: string, view: PillView | null): void {
    if (this.following !== runId) return;
    if (!this.window || this.window.isDestroyed()) return;
    if (view) this.last = view;
    this.send();
    if (pillEnded(view) && !this.hiding) {
      this.hiding = setTimeout(() => this.hide(), PILL_MS);
    }
  }

  /** Gone: the run is no longer followed. */
  hide(): void {
    this.cancelHide();
    this.following = null;
    this.last = null;
    if (!this.window || this.window.isDestroyed()) return;
    this.window.hide();
    this.saving?.hidden();
    this.unused.idle();
  }

  /** Gone for good, as the launcher is turned off. */
  destroy(): void {
    this.hide();
    this.unused.busy();
    this.letGo();
  }

  /** Lets go of the window; the next run makes it again. */
  private letGo(): void {
    this.saving?.end();
    this.saving = null;
    // Already gone where the app quit while it waited.
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
    this.loaded = false;
  }

  private send(): void {
    if (!this.loaded || !this.window || this.window.isDestroyed()) return;
    this.window.webContents.send(LAUNCHER_IPC.pill, this.last);
  }

  private cancelHide(): void {
    if (this.hiding) clearTimeout(this.hiding);
    this.hiding = null;
  }

  private make(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const window = new BrowserWindow({
      type: 'panel',
      show: false,
      // Never the key window: the app in front keeps the keys.
      focusable: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      hasShadow: true,
      roundedCorners: true,
      vibrancy: 'hud',
      visualEffectState: 'active',
      backgroundColor: '#00000000',
      width: PILL_WIDTH,
      height: PILL_HEIGHT,
      webPreferences: {
        preload: LAUNCHER_WINDOW_PRELOAD_WEBPACK_ENTRY,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    logWindowLife(window, 'pill');
    // Loaded again, it is told what to draw, and shown if it still should.
    recoverPage(window, {
      label: 'pill',
      gone: () => {
        if (this.window !== window) return;
        this.loaded = false;
        window.hide();
      },
    });
    this.saving = hiddenSaving({
      throttle: false,
      bare: experimentOn('bare-hidden', app.isPackaged),
      setThrottling: () => {},
      setMaterial: (on) => {
        if (!window.isDestroyed()) window.setVibrancy(on ? 'hud' : null);
      },
    });
    this.dress(window);
    // Clicks and the pointer go through it, to what is under it.
    window.setIgnoreMouseEvents(true);
    window.setAlwaysOnTop(true, 'pop-up-menu');
    window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    keepInactive(window);
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('did-finish-load', () => {
      // A window let go of while it loaded is no longer the pill's.
      if (this.window !== window) return;
      this.loaded = true;
      this.send();
      // Its run may have ended, and been let go of, while it loaded.
      if (this.following) window.showInactive();
    });
    void window.loadURL(`${pageUrl()}#pill`).catch((error: unknown) => {
      console.warn('[launcher] The pill couldn’t be loaded:', error);
    });
    this.window = window;
    return window;
  }
}
