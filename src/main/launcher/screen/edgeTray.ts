// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray on screen: one window, at the top centre of the display
// the pointer is on, opened by a drag that reaches the hot zone there or
// rests just below it (or by the pointer resting on it while the tray holds
// files) and closed once the pointer has gone; a drag that opened it keeps
// it until the button is let go. What it holds is the core's: this draws it,
// and asks the core for whatever is done with a held file, by its id. It
// learns where a file is only as the file is dragged out or shared, which
// its own window does; its page never does.
// No Electron import: the window, the displays, the drag and the core are
// passed in, so unit tests drive this with fakes (see edgeTrayWindow.ts for
// the real window).
import type { EdgeTrayState } from 'offlane-core/shared/launcher/edgeTray';

import {
  EDGE_TRAY_EMPTY,
  type EdgeTrayAct,
  type EdgeTrayChoice,
  type EdgeTrayView,
  EdgeTrayWatch,
  type TrayDisplay,
  type TrayRect,
  TRAY_CHOICE,
  TRAY_CLEAR_NOTE,
  TRAY_NOTE_MS,
  droppedPathsOf,
  edgeTrayActOf,
  edgeTrayMenu,
  edgeTrayRows,
  recipeOfChoice,
  trayBounds,
  trayDragZone,
  type TrayRecipe,
  trayZone,
} from '../../../shared/launcher/edgeTray';
import type { DragLook } from '../../../shared/launcher/dragPhase';
import type { EdgeTrayHandOver } from './link';

/** The tray's window, as this uses it. */
export interface EdgeTrayWindow {
  /** Its page, by its number, to tell that a message came from it. */
  readonly pageId: number;
  setBounds(bounds: TrayRect): void;
  /** Tells its page what to show; null for nothing. */
  send(view: EdgeTrayView | null): void;
  /** Shows it once its page has what to draw, leaving the keys with the app
   *  in front. */
  show(): void;
  hide(): void;
  destroy(): void;
  /** Drags these files out of it, as its page began to, if `still` says
   *  they are held once it is ready to. */
  dragOut(paths: string[], still: () => boolean): void;
  /** A row's menu, at the pointer; `picked` with the choice's id, and
   *  `closed` once it has gone, picked from or not. */
  menu(
    choices: EdgeTrayChoice[],
    picked: (id: string) => void,
    closed: () => void,
  ): void;
  /** The system's share menu for these files, at the pointer (AirDrop,
   *  Messages, Mail); `closed` once it has gone. */
  share(paths: string[], closed: () => void): void;
}

export interface EdgeTrayDeps {
  /** Makes the tray's window, hidden. */
  make(): EdgeTrayWindow;
  pointer(): { x: number; y: number };
  /** The display a point is on. */
  display(point: { x: number; y: number }): TrayDisplay;
  /** Which buttons are down and how many drags macOS has begun; null where
   *  that can't be read, and then no drag opens the tray. */
  dragState(): DragLook | null;
  /** Has the core look for each file it holds again, and say what the tray
   *  holds then. */
  refresh(): void;
  /** Asks the core to put files in the tray, by their paths; what it says of
   *  it, if anything. */
  add(paths: string[]): Promise<string | null>;
  /** Told to the core, by rows' ids. */
  remove(ids: string[]): void;
  clear(): void;
  /** Opens rows' files, shows them in Finder, or holds them in the launcher
   *  with the tools for them, as the core decides. */
  act(action: 'open' | 'reveal' | 'tool', ids: string[]): void;
  /** Where rows' files are now, to be dragged out or shared. */
  files(action: EdgeTrayHandOver, ids: string[]): Promise<string[]>;
  /** The person's recipes that take a file, by its name, for its row's
   *  menu: asked each time the menu opens. Without it, the menu offers no
   *  recipe. */
  recipesFor?: (name: string) => Promise<TrayRecipe[]>;
  /** Runs a kept recipe, by its id, on rows, as the core does: it asks
   *  first what the recipe asks at each run, or shows the run's card. */
  runRecipe?: (ids: string[], recipeId: string) => void;
  /** Calls back after a time; what it answers stops it. The clock's own
   *  timer unless a test gives another. */
  later?: (fn: () => void, ms: number) => () => void;
  /** The time, in ms; the clock's unless a test gives another. */
  now?: () => number;
}

const clockLater = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/** How long a row's menu waits for the person's recipes, in ms. */
export const RECIPES_WAIT_MS = 1500;

export class EdgeTray {
  private state: EdgeTrayState = EDGE_TRAY_EMPTY;
  /** The core says what the tray holds: only then does anything open it. */
  private on = false;
  private window: EdgeTrayWindow | null = null;
  /** Where it shows; null while closed. */
  private shown: { bounds: TrayRect; display: TrayDisplay } | null = null;
  /** What it says for a moment, and what stops it going. */
  private note: { text: string; stop: () => void } | null = null;
  private watch = new EdgeTrayWatch();
  /** Stops the next look; null while nothing is watched. */
  private stopTick: (() => void) | null = null;
  private began = 0;
  /** How many of its menus are open: a row's, and the share menu one of
   *  its choices opens. */
  private menusOpen = 0;
  /** Files are being dragged out of it, until the button is let go. */
  private draggingOut = false;
  /** Which drag out of it is the latest: one let go of before its files
   *  were known doesn't begin. */
  private dragOuts = 0;
  private readonly later: NonNullable<EdgeTrayDeps['later']>;
  private readonly clock: () => number;

  constructor(private readonly deps: EdgeTrayDeps) {
    this.later = deps.later ?? clockLater;
    this.clock = deps.now ?? Date.now;
  }

  /** What the core says the tray holds now. From then on it is on. */
  setState(state: EdgeTrayState): void {
    this.state = state;
    this.on = true;
    // What was said is of the tray as it was.
    this.endNote();
    this.startWatching();
    if (this.shown) this.place(this.shown.display);
  }

  /** Closes it; it keeps what it holds. */
  hide(): void {
    if (!this.shown) return;
    this.shown = null;
    this.draggingOut = false;
    this.dragOuts += 1;
    this.endNote();
    this.window?.hide();
    // Its page keeps nothing of what it showed.
    this.window?.send(null);
  }

  /** The core can no longer say what the tray holds, or the launcher was
   *  turned off or stood down: it closes, and nothing is watched. */
  off(): void {
    this.on = false;
    this.state = EDGE_TRAY_EMPTY;
    this.hide();
    this.stopWatching();
  }

  /** Gone for good, its window with it, as the launcher is turned off. */
  destroy(): void {
    this.off();
    this.window?.destroy();
    this.window = null;
  }

  /** Whether it shows now. */
  isShown(): boolean {
    return this.shown !== null;
  }

  /**
   * Files let go of on the tray, by the paths its preload found, which are
   * untrusted: taken only from the tray's own page while it shows, and only
   * as whole paths. Whether they were taken.
   */
  droppedFrom(pageId: number, value: unknown): boolean {
    if (!this.fromTray(pageId)) return false;
    const paths = droppedPathsOf(value);
    if (!paths) return false;
    this.deps
      .add(paths)
      .then((note) => {
        if (note !== null) this.say(note);
      })
      .catch((error: unknown) => {
        console.warn('[launcher] Files couldn’t be put in the tray:', error);
      });
    return true;
  }

  /** Something the tray's page asked, which is untrusted: taken only from
   *  its page while it shows, and only of rows it shows. Whether it was. */
  actFrom(pageId: number, value: unknown): boolean {
    if (!this.fromTray(pageId)) return false;
    const act = edgeTrayActOf(value, this.state);
    if (!act) return false;
    this.carry(act);
    return true;
  }

  private carry(act: EdgeTrayAct): void {
    switch (act.do) {
      case 'open':
        this.deps.act('open', [act.id]);
        return;
      case 'dragOut':
        this.dragOut(act.ids);
        return;
      case 'menu':
        this.openMenu(act.id);
        return;
      case 'remove':
        this.deps.remove(act.ids);
        return;
      case 'clear':
        this.clear();
        return;
      case 'notFiles':
        // Out of the way of what is dragged, until it is let go.
        this.watch.turnAway();
        this.hide();
        return;
    }
  }

  /** Empties it once that is asked twice, the second time while it says to:
   *  what it held can't be found by it again. */
  private clear(): void {
    if (this.note?.text !== TRAY_CLEAR_NOTE) {
      this.say(TRAY_CLEAR_NOTE);
      return;
    }
    this.endNote();
    this.draw();
    this.deps.clear();
  }

  /** Drags rows' files out, once the core has said where they are now. */
  private dragOut(ids: string[]): void {
    // Kept open until the button is let go, wherever it goes.
    this.draggingOut = true;
    this.dragOuts += 1;
    const mine = this.dragOuts;
    // Let go of meanwhile, or the tray closed: there is nothing to drag.
    const still = () =>
      mine === this.dragOuts &&
      ((this.deps.dragState()?.buttons ?? 1) & 1) !== 0;
    this.deps
      .files('drag', ids)
      .then((paths) => {
        if (paths.length > 0 && still()) this.window?.dragOut(paths, still);
      })
      .catch((error: unknown) => {
        console.warn('[launcher] A held file couldn’t be dragged:', error);
      });
  }

  /** Shows the share menu for a row's file, once the core has said where it
   *  is now. Only the menu holds the tray open, not the wait for it: a tray
   *  closed meanwhile shares nothing. */
  private share(id: string, opened: () => () => void): void {
    this.deps
      .files('airdrop', [id])
      .then((paths) => {
        if (paths.length === 0 || !this.shown || !this.window) return;
        this.window.share(paths, opened());
      })
      .catch((error: unknown) => {
        console.warn('[launcher] A held file couldn’t be shared:', error);
      });
  }

  /** Says something in the tray for a moment, if it shows. */
  private say(text: string): void {
    if (!this.shown) return;
    this.endNote();
    const stop = this.later(() => {
      this.note = null;
      this.draw();
    }, TRAY_NOTE_MS);
    this.note = { text, stop };
    this.draw();
  }

  /** Forgets what was said; whoever calls this draws the tray again. */
  private endNote(): void {
    this.note?.stop();
    this.note = null;
  }

  private openMenu(id: string): void {
    const item = this.state.items.find((held) => held.id === id);
    if (!item || !this.window) return;
    /** One more menu open, and how it is told it has gone: once. */
    const opened = () => {
      this.menusOpen += 1;
      let gone = false;
      return () => {
        if (gone) return;
        gone = true;
        this.menusOpen = Math.max(this.menusOpen - 1, 0);
      };
    };
    // Counted as open while the recipes are asked for, so the tray stays.
    const closed = opened();
    const recipesFor = this.deps.recipesFor;
    // A recipe works on files, never on a folder.
    if (!recipesFor || item.folder) {
      this.showMenu(id, edgeTrayMenu(), opened, closed);
      return;
    }
    // A core that doesn't answer in time leaves the menu without recipes,
    // rather than the tray held open for good.
    let stop = () => {};
    const late = new Promise<TrayRecipe[]>((resolve) => {
      stop = this.later(() => resolve([]), RECIPES_WAIT_MS);
    });
    Promise.race([recipesFor(item.name), late])
      .catch((error: unknown) => {
        console.warn('[launcher] The tray’s recipes couldn’t be read:', error);
        return [];
      })
      .then((recipes) => {
        stop();
        // What is shown is of the tray as it is now: the row, or the tray,
        // may have gone meanwhile.
        if (!this.holds(id) || !this.shown) return closed();
        this.showMenu(id, edgeTrayMenu(recipes), opened, closed);
      })
      .catch((error: unknown) => {
        closed();
        console.warn('[launcher] The tray’s menu couldn’t be shown:', error);
      });
  }

  /** Shows a row's menu, and does what is picked from it. */
  private showMenu(
    id: string,
    choices: EdgeTrayChoice[],
    opened: () => () => void,
    closed: () => void,
  ): void {
    const window = this.window;
    if (!window) return closed();
    const offered = new Set(
      choices.flatMap((choice) =>
        (choice.submenu ?? []).map((one) => recipeOfChoice(one.id)),
      ),
    );
    window.menu(
      choices,
      (choice) => {
        // What was picked is of the tray as it is now: the row may have
        // gone while the menu was open.
        if (!this.holds(id)) return;
        switch (choice) {
          case TRAY_CHOICE.open:
          case TRAY_CHOICE.reveal:
          case TRAY_CHOICE.tool:
            this.deps.act(choice, [id]);
            return;
          case TRAY_CHOICE.share:
            this.share(id, opened);
            return;
          case TRAY_CHOICE.remove:
            this.deps.remove([id]);
            return;
        }
        // Only a recipe the menu offered.
        const recipeId = recipeOfChoice(choice);
        if (recipeId && offered.has(recipeId)) {
          this.deps.runRecipe?.([id], recipeId);
        }
      },
      closed,
    );
  }

  /** Whether it holds a file still. */
  private holds(id: string): boolean {
    return this.state.items.some((held) => held.id === id);
  }

  private fromTray(pageId: number): boolean {
    return this.shown !== null && this.window?.pageId === pageId;
  }

  /** Puts the tray on a display, sized for what it holds, and shows it. */
  private place(display: TrayDisplay): void {
    this.window ??= this.deps.make();
    const bounds = trayBounds(display, this.state.items.length);
    this.shown = { bounds, display };
    this.window.setBounds(bounds);
    this.draw();
    this.window.show();
  }

  /** Tells its page what to show now. */
  private draw(): void {
    if (!this.shown) return;
    this.window?.send({
      rows: edgeTrayRows(this.state),
      ...(this.note && { note: this.note.text }),
    });
  }

  private startWatching(): void {
    if (this.stopTick) return;
    this.watch = new EdgeTrayWatch();
    this.began = this.clock();
    this.schedule(0);
  }

  private stopWatching(): void {
    this.stopTick?.();
    this.stopTick = null;
  }

  private schedule(ms: number): void {
    this.stopTick = this.later(() => this.tick(), ms);
  }

  /** One look at the drag and the pointer, and the next one scheduled. */
  private tick(): void {
    this.stopTick = null;
    if (!this.on) return;
    const drag = this.deps.dragState();
    const pointer = this.deps.pointer();
    const display = this.deps.display(pointer);
    const buttons = drag?.buttons ?? 0;
    // The drag out of it is over once the button is let go.
    if (this.draggingOut && !(buttons & 1)) {
      this.draggingOut = false;
      // One still waiting for its files doesn't begin on a later press.
      if (drag) this.dragOuts += 1;
    }
    const look = {
      ms: this.clock() - this.began,
      // Without the drag's state, no drag is seen: only resting opens it.
      buttons,
      dragCount: drag?.dragCount ?? 0,
      pointer,
      zone: trayZone(display),
      dragZone: trayDragZone(display),
      tray: this.shown?.bounds ?? null,
      count: this.state.items.length,
      held: this.menusOpen > 0 || this.draggingOut,
    };
    const step = this.watch.look(look);
    if (step === 'open') {
      this.place(display);
      // A file renamed or deleted since is drawn as it is now.
      this.deps.refresh();
    }
    if (step === 'close') this.hide();
    // Its page takes a moment to load the first time: made as a drag begins
    // anywhere, it is ready to take a drop by the time that comes to it.
    if (this.watch.dragging) this.window ??= this.deps.make();
    this.schedule(
      this.watch.nextTick({ ...look, tray: this.shown?.bounds ?? null }),
    );
  }
}
