// SPDX-License-Identifier: GPL-3.0-or-later
// The capture cards on screen, and the pictures pinned over other windows.
// The stack is the core's: which cards there are, how long each stays, the
// card the keyboard reaches, what each key and action does. This draws it,
// in one window in the corner of the screen a capture was taken on, and
// each pinned picture in a window of its own; and passes on to the core the
// pointer coming onto a card or leaving it, the keys pressed and the
// actions picked. What the core then answers the screen must do (copy a
// file, open Mark Up Image) is carried out as the launcher carries out its
// own; a file dragged out is dragged from the window it was dragged on.
//
// Pages are given ids, pictures and words; only main knows where a
// capture's file is, and asks the core for it as a card comes. A card sent
// on says how its run went and where its results were saved, as the core
// says of the card; for a recipe's run, until the core has said, as the
// runs it tells of say, with where they were saved by the folder's name
// alone.
//
// No Electron import: the windows, the screen and the core are passed in,
// so unit tests drive this with fakes (see windows.ts for the real ones).
import {
  actionOfKey,
  type CardAction,
  CARDS_TOPIC,
  type CardStack,
  emptyStack,
} from 'offlane-core/shared/capture/card';
import { type Capture, CAPTURE_TOPIC } from 'offlane-core/shared/capture/types';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import type { RecipeRunView } from 'offlane-core/shared/recipes/run';

import type { TrayRecipe } from '../../shared/launcher/edgeTray';
import {
  ACTION_TITLES,
  type Box,
  CARD_HEIGHT,
  CARD_WIDTH,
  CardHolds,
  type CardsView,
  cardsBounds,
  cardStackOf,
  captureLabel,
  captureOfWire,
  menuActions,
  NOTE_MS,
  type PagePoint,
  type PinView,
  pinBounds,
  type ScreenAct,
  screenActOf,
  type ScreenNote,
  type SentRun,
  sentLines,
} from '../../shared/capture/cardScreen';

/** One item of a card's menu: an action, or a list of recipes. */
export interface CardMenuItem {
  label: string;
  /** What picking it does; absent for a list. */
  pick?: () => void;
  submenu?: CardMenuItem[];
  enabled?: boolean;
}

/** What the cards' window and a pin's have in common, as this uses them. */
interface CaptureWindow {
  /** Its page, by its number, to tell that a message came from it. */
  readonly pageId: number;
  /** Drags a file out of it, into whichever app it is let go on. */
  dragOut(file: string): void;
  /** A menu at the pointer, or at a point in the page where it was asked
   *  for by other than the pointer; `closed` once it has gone. */
  menu(items: CardMenuItem[], closed: () => void, at?: PagePoint): void;
  destroy(): void;
}

/** The cards' window. Made hidden; shown without the keys, leaving them
 *  with the app in front. */
export interface CardsWindow extends CaptureWindow {
  setBounds(bounds: Box): void;
  send(view: CardsView | null): void;
  show(): void;
  hide(): void;
  /** Clicks go through it to what is behind, or are its own. */
  setClickThrough(on: boolean): void;
  /** Takes the keys, as a click on it does, without bringing Offlane to
   *  the front. */
  focus(): void;
}

/** A pinned picture's window. */
export interface PinWindow extends CaptureWindow {
  send(view: PinView): void;
}

export interface CaptureCardsDeps {
  /** Calls one of the core's methods as the app; rejects with its error. */
  call(method: string, params?: unknown): Promise<unknown>;
  /** Makes the cards' window, hidden; `keys` is told whether it has the
   *  keyboard as that changes. */
  makeCards(keys: (on: boolean) => void): CardsWindow;
  /** Makes a pinned picture's window at `bounds`, and shows it without
   *  the keys. `closed` is told if it goes by itself (the person closed it
   *  some other way). */
  makePin(capture: Capture, bounds: Box, closed: () => void): PinWindow;
  /** The usable part of the screen the pointer is on now. */
  workArea(): Box;
  /** A small copy of a picture, at most this large in points, as a data
   *  URL; null where it can't be read. */
  picture(file: string, width: number, height: number): Promise<string | null>;
  /** Carries out what the core answered, as the launcher does. */
  carryOut(effects: Effect[]): Promise<boolean>;
  /** The person's recipes that take a file of this name. */
  recipesFor(name: string): Promise<TrayRecipe[]>;
  /** The Download Folder's path, as Settings has it now. */
  downloadFolder(): Promise<string>;
  log(line: string): void;
  /** Calls back after a time; what it answers stops it. */
  later?: (fn: () => void, ms: number) => () => void;
  /** Told whether capture cards are on screen, as that changes, so the
   *  launcher can offer Go to Capture Cards only then. */
  onShown?: (on: boolean) => void;
}

const clockLater = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/** How long the cards' window is kept, hidden, once the last card has
 *  gone: one more capture soon after shows at once, and none for a while
 *  frees what the window holds. */
export const IDLE_MS = 60_000;

/** The picture a card draws: twice its size, for a sharp screen. */
const CARD_PICTURE = { width: CARD_WIDTH * 2, height: CARD_HEIGHT * 2 };

/** The picture a pinned one draws, at most: as large as a pin can be
 *  made on most screens, at twice their sharpness. */
const PIN_PICTURE = { width: 2560, height: 2560 };

/** The size to ask for a capture's picture: as large as fits in `most`, in
 *  the capture's own proportions and no larger than it is. macOS stretches
 *  a small copy to the size asked for, whatever the picture's shape. */
export function pictureSize(
  capture: { width: number; height: number } | undefined,
  most: { width: number; height: number },
): { width: number; height: number } {
  if (!capture || !(capture.width > 0) || !(capture.height > 0)) return most;
  const by = Math.min(
    1,
    most.width / capture.width,
    most.height / capture.height,
  );
  return {
    width: Math.max(1, Math.round(capture.width * by)),
    height: Math.max(1, Math.round(capture.height * by)),
  };
}

/** What is known of a capture shown: its file, its pictures and where. */
interface Known {
  file: string | null;
  picture: string | null;
  /** The larger picture a pin draws, read once it is pinned. */
  large: string | null;
  /** The screen it was taken on, as its card came. */
  workArea: Box;
  /** The file is being asked for. */
  asking: boolean;
  /** The name of the recipe last picked from its menu. */
  recipe: string | null;
}

/** A recipe's run as a card sent to it needs it: its recipe's name, and
 *  how it stands. Where its results are is kept only in main. */
interface KnownRun {
  name: string | null;
  run: SentRun;
}

/** How many recent runs are kept, besides those a card on screen names: a
 *  run may be told before the card that started it says so, and a card is
 *  sent on once or twice at most. */
export const KEPT_RUNS = 16;

/** The longest recipe name taken from a run. */
const MAX_RUN_NAME = 200;

/** A path's folder: everything before its last slash. */
const folderOf = (file: string) => file.slice(0, file.lastIndexOf('/'));

/** A path without a slash at its end, but the root. */
const trimmed = (folder: string) =>
  folder.length > 1 && folder.endsWith('/') ? folder.slice(0, -1) : folder;

/** Where a run's results were saved, as a card says it: the Download
 *  Folder, another folder by its name, or null for none or for more than
 *  one. Only absolute paths count. */
export function savedInOf(
  results: readonly string[],
  downloadFolder: string,
): SentRun['savedIn'] {
  const folders = new Set(
    results
      .filter((file) => file.startsWith('/'))
      .map((file) => folderOf(file) || '/'),
  );
  if (folders.size !== 1) return null;
  const [folder] = folders;
  if (trimmed(folder) === trimmed(downloadFolder)) return 'download';
  const name = folder.slice(folder.lastIndexOf('/') + 1);
  return name === '' ? null : { folder: name.slice(0, MAX_RUN_NAME) };
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A capture's file's name, for the recipes that take it. */
const baseName = (file: string) => file.slice(file.lastIndexOf('/') + 1);

export class CaptureCards {
  private stack: CardStack = emptyStack();
  private cards: CardsWindow | null = null;
  private shown = false;
  /** The cards' window has the keyboard. */
  private focused = false;
  private readonly holds = new CardHolds();
  private readonly known = new Map<string, Known>();
  private readonly pins = new Map<string, PinWindow>();
  /** Pins being unpinned by this, whose windows go without a word. */
  private readonly unpinning = new Set<string>();
  /** A note on a card or a pin, by its id, or (null) for a card gone. */
  private readonly notes = new Map<string | null, ScreenNote>();
  private readonly noteTimers = new Map<string | null, () => void>();
  /** Stops the wait to free the hidden window. */
  private stopIdle: (() => void) | null = null;
  /** Recent recipe runs by their id, the oldest first. */
  private readonly runs = new Map<string, KnownRun>();
  /** Menus open now: while one is, the window stays. */
  private menus = 0;
  /** Cards are on screen, as last told (onShown). */
  private onScreen = false;
  private stopped = false;
  private readonly later: NonNullable<CaptureCardsDeps['later']>;

  constructor(private readonly deps: CaptureCardsDeps) {
    this.later = deps.later ?? clockLater;
  }

  /** Asks the core for the stack, which also tells it that the cards are
   *  drawn here: until a face has asked, the core says a capture was taken
   *  by a note instead. Asked again as the core is reached anew. */
  async refresh(): Promise<void> {
    try {
      const stack = cardStackOf(await this.deps.call('capture.cards'));
      if (stack) this.setStack(stack);
    } catch (error) {
      this.deps.log(
        `The capture cards couldn’t be asked for: ${errorText(error)}`,
      );
    }
  }

  /** A topic the core told: the stack, or a capture just taken. */
  heard(topic: string, data: unknown): void {
    if (this.stopped) return;
    if (topic === CARDS_TOPIC) {
      const stack = cardStackOf(data);
      if (stack) this.setStack(stack);
    } else if (topic === CAPTURE_TOPIC) {
      const capture = captureOfWire(data);
      if (capture) this.taken(capture.id);
    }
  }

  /** A recipe's run moved on, as the core told it. A run whose card has
   *  gone is kept a while: a card may say it was sent only after its run
   *  was first told. */
  heardRun(raw: unknown): void {
    if (this.stopped) return;
    const view = runOf(raw);
    if (!view) return;
    const name = view.name.trim().slice(0, MAX_RUN_NAME) || null;
    const before = this.runs.get(view.id);
    this.runs.delete(view.id);
    // A run is told at each step of its progress, which no card shows: one
    // that stands as it did is kept as it was, and nothing is drawn.
    if (before && before.name === name && before.run.state === view.state) {
      this.runs.set(view.id, before);
      return;
    }
    const known: KnownRun = {
      name,
      run: { state: view.state, savedIn: null },
    };
    this.runs.set(view.id, known);
    // A card sent on stays until it is closed, so the run it names is kept
    // while it is there, however many runs follow: else it would go back
    // to saying its recipe is running.
    const named = new Set(this.stack.cards.map(sentJob));
    for (const id of this.runs.keys()) {
      if (this.runs.size <= KEPT_RUNS) break;
      if (!named.has(id)) this.runs.delete(id);
    }
    if (view.state === 'done' && view.results.length > 0) {
      // Where its results went is said once the Download Folder is known.
      this.deps
        .downloadFolder()
        .then((folder) => {
          if (this.runs.get(view.id) !== known) return;
          known.run = {
            ...known.run,
            savedIn: savedInOf(view.results, folder),
          };
          this.draw();
        })
        .catch((error: unknown) => {
          this.deps.log(
            `The Download Folder couldn’t be asked for: ${errorText(error)}`,
          );
        });
    }
    if (this.stack.cards.some((card) => sentJob(card) === view.id)) {
      this.draw();
    }
  }

  /** A capture was taken: its card goes in the corner of the screen it was
   *  taken on, which is the one the pointer is on as it is told. */
  private taken(id: string): void {
    this.knownOf(id);
  }

  /** Every window goes, for good: the app is quitting. */
  stop(): void {
    this.stopped = true;
    this.tellShown(false);
    this.stopIdle?.();
    for (const stop of this.noteTimers.values()) stop();
    this.noteTimers.clear();
    this.runs.clear();
    for (const [id, pin] of this.pins) {
      this.unpinning.add(id);
      pin.destroy();
    }
    this.pins.clear();
    this.cards?.destroy();
    this.cards = null;
  }

  /** Something a card's or a pin's page sent, untrusted: taken only from
   *  the window that shows that card or pin. Whether it was taken. */
  fromPage(pageId: number, raw: unknown): boolean {
    if (this.stopped) return false;
    const act = screenActOf(raw);
    if (!act) return false;
    if (act.do === 'tab' || act.do === 'over') {
      if (this.cards?.pageId !== pageId || !this.shown) return false;
      if (act.do === 'over') this.cards.setClickThrough(!act.on);
      else this.call('capture.card.moveKeys', { back: act.back });
      return true;
    }
    const place = this.placeOf(pageId, act.id);
    if (!place) return false;
    this.carry(act, place);
    return true;
  }

  // ---- The stack

  private setStack(stack: CardStack): void {
    this.stack = stack;
    const present = new Set([
      ...stack.cards.map(({ id }) => id),
      ...stack.pins.map(({ id }) => id),
    ]);
    // What is known of captures no longer shown goes, and their notes.
    for (const id of this.known.keys()) {
      if (!present.has(id)) this.known.delete(id);
    }
    for (const id of this.notes.keys()) {
      if (id !== null && !present.has(id)) this.clearNote(id);
    }
    // A card that comes while the launcher's panel is open stays with the
    // rest.
    for (const change of this.holds.keep(
      new Set(stack.cards.map(({ id }) => id)),
    )) {
      this.call('capture.card.hold', change);
    }
    this.syncKeys();
    for (const { id } of [...stack.cards, ...stack.pins]) this.learn(id);
    this.syncPins();
    this.draw();
  }

  /** What is known of a capture: made as it is first seen, on the screen
   *  the pointer is on then. */
  private knownOf(id: string): Known {
    let known = this.known.get(id);
    if (!known) {
      known = {
        file: null,
        picture: null,
        large: null,
        workArea: this.deps.workArea(),
        asking: false,
        recipe: null,
      };
      this.known.set(id, known);
    }
    return known;
  }

  /** Asks the core where a capture's file is, and reads the picture it
   *  draws now: a card's small one, or a pin's larger one. */
  private learn(id: string): void {
    const known = this.knownOf(id);
    const pinned = this.stack.pins.some((pin) => pin.id === id);
    const missing = pinned ? known.large === null : known.picture === null;
    if (known.asking || !missing) return;
    known.asking = true;
    const read = async () => {
      known.file ??= fileOf(await this.deps.call('capture.file', { id }));
      if (!known.file) return;
      const { cards, pins } = this.stack;
      const size = pictureSize(
        (pinned ? pins : cards).find((one) => one.id === id),
        pinned ? PIN_PICTURE : CARD_PICTURE,
      );
      const picture = await this.deps.picture(
        known.file,
        size.width,
        size.height,
      );
      if (pinned) known.large = picture;
      else known.picture = picture;
    };
    read()
      .then(() => {
        known.asking = false;
        // Drawn only if it is still shown; read again if it was pinned
        // meanwhile.
        if (this.known.get(id) !== known) return;
        const now = this.stack.pins.some((pin) => pin.id === id);
        if (known.file && now !== pinned) this.learn(id);
        this.draw();
      })
      .catch((error: unknown) => {
        known.asking = false;
        this.deps.log(
          `A capture’s picture couldn’t be read: ${errorText(error)}`,
        );
      });
  }

  /** The window for each pin there is, and none for those unpinned. */
  private syncPins(): void {
    const wanted = new Map(this.stack.pins.map((pin) => [pin.id, pin]));
    for (const [id, window] of this.pins) {
      if (wanted.has(id)) continue;
      this.pins.delete(id);
      this.unpinning.add(id);
      window.destroy();
    }
    let index = this.pins.size;
    for (const capture of this.stack.pins) {
      if (this.pins.has(capture.id)) continue;
      const known = this.known.get(capture.id);
      const area = known?.workArea ?? this.deps.workArea();
      const window = this.deps.makePin(
        capture,
        pinBounds(area, capture, index),
        () => {
          if (this.unpinning.delete(capture.id)) return;
          // Closed some other way: it is unpinned.
          this.pins.delete(capture.id);
          this.act(capture.id, 'unpin');
        },
      );
      index += 1;
      this.pins.set(capture.id, window);
    }
  }

  /** Where a message names a card or a pin, from the window that shows
   *  it. */
  private placeOf(pageId: number, id: string): 'card' | 'pin' | null {
    if (
      this.shown &&
      this.cards?.pageId === pageId &&
      this.stack.cards.some((card) => card.id === id)
    ) {
      return 'card';
    }
    if (this.pins.get(id)?.pageId === pageId) return 'pin';
    return null;
  }

  // ---- What the pages ask

  private carry(
    act: Exclude<ScreenAct, { do: 'tab' | 'over' }>,
    place: 'card' | 'pin',
  ) {
    switch (act.do) {
      case 'act':
        this.act(act.id, act.action);
        return;
      case 'drag':
        this.drag(act.id, place);
        return;
      case 'menu':
        this.openMenu(act.id, place, act.at);
        return;
      case 'hold':
        if (place !== 'card') return;
        for (const change of this.holds.pointerOn(act.id, act.on, act.by)) {
          this.call('capture.card.hold', change);
        }
        return;
      case 'key': {
        // On a card, only the one the keyboard reaches.
        if (place === 'card' && act.id !== this.stack.keys) return;
        const action = actionOfKey(act.key, place);
        if (action) this.act(act.id, action);
        return;
      }
    }
  }

  /** Drags the file out of the window it was dragged on. */
  private drag(id: string, place: 'card' | 'pin'): void {
    const file = this.known.get(id)?.file;
    const window = place === 'card' ? this.cards : this.pins.get(id);
    if (!file || !window) return;
    window.dragOut(file);
  }

  /** Does an action through the core, and what it answers. */
  private act(id: string, action: CardAction, recipe?: string): void {
    this.deps
      .call('capture.card.act', {
        id,
        action,
        ...(recipe !== undefined && { recipe }),
      })
      .then(async (answer) => {
        const { note, effects } = actedOf(answer);
        // A drag is the window's own; every other effect the launcher's.
        const drags = effects.filter((effect) => effect.kind === 'dragOut');
        const rest = effects.filter((effect) => effect.kind !== 'dragOut');
        if (drags.length > 0) this.drag(id, this.pins.has(id) ? 'pin' : 'card');
        if (rest.length > 0) await this.deps.carryOut(rest);
        if (note) this.say(id, { text: note, tone: 'done' });
      })
      .catch((error: unknown) => {
        this.say(id, { text: errorText(error), tone: 'error' });
      });
  }

  /** A card's or a pin's menu: what its buttons don't offer, with the
   *  person's recipes that take a picture. Asked for by other than the
   *  pointer, it shows at the button that asked, wherever the pointer is:
   *  at the pointer it could be on another screen, or far from what
   *  VoiceOver is reading. */
  private openMenu(id: string, place: 'card' | 'pin', at?: PagePoint): void {
    const window = place === 'card' ? this.cards : this.pins.get(id);
    if (!window) return;
    this.menus += 1;
    let closedOnce = false;
    const closed = () => {
      if (closedOnce) return;
      closedOnce = true;
      this.menus = Math.max(0, this.menus - 1);
      this.draw();
    };
    const file = this.known.get(id)?.file ?? null;
    const recipes = file
      ? this.deps.recipesFor(baseName(file)).catch(() => [])
      : Promise.resolve([]);
    void recipes.then((list) => {
      // The card may have gone meanwhile.
      if (!this.placeOf(window.pageId, id)) return closed();
      const items = menuActions(place).flatMap((action): CardMenuItem[] => {
        if (action !== 'recipe') {
          return [
            { label: ACTION_TITLES[action], pick: () => this.act(id, action) },
          ];
        }
        if (list.length === 0) return [];
        return [
          {
            label: ACTION_TITLES.recipe,
            submenu: list.map((recipe) => ({
              label: recipe.name,
              pick: () => {
                // Its name, for the card to say until its run tells it.
                const known = this.known.get(id);
                if (known) known.recipe = recipe.name;
                this.act(id, 'recipe', recipe.id);
              },
            })),
          },
        ];
      });
      window.menu(items, closed, at);
    });
  }

  // ---- The keyboard

  /** The launcher's panel opened, or closed. While it is open every card on
   *  screen stays, so a keyboard user can open it, find Go to Capture Cards
   *  and run it however long that takes; as it closes they let go, and each
   *  goes its time later. */
  panelOpen(open: boolean): void {
    if (this.stopped) return;
    const ids = new Set(this.stack.cards.map(({ id }) => id));
    for (const change of this.holds.panelOn(open, ids)) {
      this.call('capture.card.hold', change);
    }
  }

  /** Whether capture cards are on screen now. */
  cardsShown(): boolean {
    return this.onScreen;
  }

  /** Go to Capture Cards, from the launcher or the menu bar: the cards'
   *  window takes the keys, as a click on a card gives them, and with them
   *  the card they reach stays. Whether there were cards to go to. */
  reach(): boolean {
    if (this.stopped || !this.onScreen || !this.cards) return false;
    this.cards.focus();
    return true;
  }

  /** Tells whether cards are on screen, where that changed. */
  private tellShown(on: boolean): void {
    if (this.onScreen === on) return;
    this.onScreen = on;
    this.deps.onShown?.(on);
  }

  /** The cards' window took the keyboard, or lost it. */
  private keys(on: boolean): void {
    this.focused = on;
    this.syncKeys();
    this.draw();
  }

  /** Tells the core which card the keyboard is on. */
  private syncKeys(): void {
    const on = this.focused && this.shown ? this.stack.keys : null;
    for (const change of this.holds.keysOn(on)) {
      this.call('capture.card.hold', change);
    }
  }

  // ---- Notes

  private say(id: string, note: ScreenNote): void {
    const there =
      this.stack.cards.some((card) => card.id === id) || this.pins.has(id);
    const key = there ? id : null;
    this.clearNote(key);
    this.notes.set(key, note);
    this.noteTimers.set(
      key,
      this.later(() => {
        this.noteTimers.delete(key);
        this.notes.delete(key);
        this.draw();
      }, NOTE_MS),
    );
    this.draw();
  }

  private clearNote(key: string | null): void {
    this.noteTimers.get(key)?.();
    this.noteTimers.delete(key);
    this.notes.delete(key);
  }

  // ---- Drawing

  /** Draws the cards, or hides them, and each pin. */
  private draw(): void {
    if (this.stopped) return;
    for (const pin of this.stack.pins) {
      this.pins.get(pin.id)?.send({
        id: pin.id,
        label: captureLabel(pin),
        picture: this.known.get(pin.id)?.large ?? null,
        note: this.notes.get(pin.id) ?? null,
      });
    }
    const { cards } = this.stack;
    const gone = this.notes.get(null) ?? null;
    // Newest by the corner, so at the foot of the window.
    const area =
      (cards[0] && this.known.get(cards[0].id)?.workArea) ??
      this.deps.workArea();
    const bounds = cardsBounds(area, cards.length, gone !== null);
    if (!bounds) {
      // Gone, even while an open menu keeps the window.
      this.tellShown(false);
      if (this.menus === 0) this.hide();
      return;
    }
    const window = this.ensure();
    this.stopIdle?.();
    this.stopIdle = null;
    window.setBounds(bounds);
    window.send({
      cards: [...cards].reverse().map((card) => ({
        id: card.id,
        label: captureLabel(card),
        picture: this.known.get(card.id)?.picture ?? null,
        held: card.held,
        keys: this.focused && this.stack.keys === card.id,
        note: this.notes.get(card.id) ?? null,
        sent: this.sentOf(card),
      })),
      note: gone,
      focused: this.focused,
    });
    if (!this.shown) {
      this.shown = true;
      // Clicks go through, but on a card.
      window.setClickThrough(true);
      window.show();
    }
    this.tellShown(cards.length > 0);
  }

  /** What a card sent on says of where it went. */
  private sentOf(card: CardStack['cards'][number]): string[] {
    if (!card.sent) return [];
    const job = sentJob(card);
    const run = job === null ? undefined : this.runs.get(job);
    const recipe = run?.name ?? this.known.get(card.id)?.recipe ?? null;
    return sentLines(card.sent, recipe, run?.run ?? null);
  }

  private hide(): void {
    this.tellShown(false);
    if (!this.shown || !this.cards) return;
    this.shown = false;
    this.focused = false;
    this.syncKeys();
    this.cards.hide();
    // Its page keeps nothing of what it showed.
    this.cards.send(null);
    this.stopIdle?.();
    this.stopIdle = this.later(() => {
      this.stopIdle = null;
      if (this.shown) return;
      this.cards?.destroy();
      this.cards = null;
    }, IDLE_MS);
  }

  private ensure(): CardsWindow {
    this.cards ??= this.deps.makeCards((on) => this.keys(on));
    return this.cards;
  }

  /** Calls the core, saying only if it failed. */
  private call(method: string, params: unknown): void {
    this.deps.call(method, params).catch((error: unknown) => {
      this.deps.log(`${method} failed: ${errorText(error)}`);
    });
  }
}

/** The run a card's recipe started; null for none. */
function sentJob(card: CardStack['cards'][number]): string | null {
  return card.sent?.to === 'recipe' ? (card.sent.job ?? null) : null;
}

const RUN_STATES: ReadonlySet<unknown> = new Set([
  'running',
  'done',
  'failed',
  'cancelled',
]);

/** A run as the core told it, as far as a card needs it, checked; null
 *  for anything else. */
function runOf(
  raw: unknown,
): Pick<RecipeRunView, 'id' | 'name' | 'state' | 'results'> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, name, state, results } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string') {
    return null;
  }
  if (!RUN_STATES.has(state) || !Array.isArray(results)) return null;
  return {
    id,
    name,
    state: state as RecipeRunView['state'],
    results: results.filter((one): one is string => typeof one === 'string'),
  };
}

/** A file's path as the core answered it; null for none. */
function fileOf(answer: unknown): string | null {
  const path =
    typeof answer === 'object' && answer !== null
      ? (answer as { path?: unknown }).path
      : null;
  return typeof path === 'string' && path.startsWith('/') ? path : null;
}

/** What an action answered: a note, and effects. Anything else is none. */
function actedOf(answer: unknown): { note: string | null; effects: Effect[] } {
  if (typeof answer !== 'object' || answer === null) {
    return { note: null, effects: [] };
  }
  const { value, effects } = answer as { value?: unknown; effects?: unknown };
  const note =
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { note?: unknown }).note === 'string'
      ? (value as { note: string }).note
      : null;
  return { note, effects: Array.isArray(effects) ? (effects as Effect[]) : [] };
}
