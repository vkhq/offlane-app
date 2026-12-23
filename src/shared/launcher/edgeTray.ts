// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray: files dragged to the top centre of a display (the notch,
// or the same place on a display without one) are let go of in a tray that
// opens there, and held until the person drags them out, shares them, sends
// them to a tool or clears them. The core keeps what the tray holds and
// tells the screen each file by its name, never by its path: what is done
// with one is asked of the core by its id, which answers with what the
// screen is to do. The core's messages and types are its own, imported from
// it, so the two can't come to differ. What the screen takes of the core's
// word, where the hot zone and the tray are, when the tray opens and
// closes, and what its page may ask are worked out here; no Electron, Node
// or React imports, so main, the launcher page and the unit tests load it.
import type {
  LauncherMethodName,
  LauncherTopic,
} from 'offlane-core/shared/core/launcherApi';
import {
  FILE_KINDS,
  type FileKind,
  fileKindOf,
} from 'offlane-core/shared/fileKinds';
import {
  type EdgeTrayEntry,
  type EdgeTrayState,
  isTrayItemId,
  isTrayPath,
  MAX_TRAY_ITEMS,
} from 'offlane-core/shared/launcher/edgeTray';
import { MAX_HELD } from 'offlane-core/shared/launcher/held';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';
import {
  HELD_RECIPES,
  recipesForFiles,
} from 'offlane-core/shared/recipes/launcher';
import {
  isRecipeId,
  type RecipeSummary,
} from 'offlane-core/shared/recipes/types';

import type { DragLook } from './dragPhase';

export const EDGE_TRAY_IPC = {
  /** main → page: what the tray shows, or null once it has closed. Not the
   *  core's own `launcher:edge-tray`, which says what the tray holds. */
  view: 'launcher:edge-tray-view',
  /** page → main, one way: files let go of on the tray, by the paths its
   *  preload found for them. */
  drop: 'launcher:edge-tray-drop',
  /** page → main, one way: something done to its rows (see EdgeTrayAct). */
  act: 'launcher:edge-tray-act',
} as const;

/** What the core tells its screen of the tray (an EdgeTrayState), each time
 *  what it holds changes. The tray's alone: the panel's page has no use for
 *  it. */
export const EDGE_TRAY_TOPIC = LAUNCHER_IPC.edgeTray satisfies LauncherTopic;

/** The core's methods for the tray. */
export const EDGE_TRAY_METHODS = {
  /** What it holds now, each file looked for first. */
  state: 'launcher.edgeTray.state',
  /** Files let go of on it, by their paths. */
  add: 'launcher.edgeTray.add',
  /** Files taken out of it, by their ids. */
  remove: 'launcher.edgeTray.remove',
  /** Everything taken out of it. */
  clear: 'launcher.edgeTray.clear',
  /** Something done with its files, by their ids, answered with what the
   *  screen is to do. */
  act: 'launcher.edgeTray.act',
} as const satisfies Record<string, LauncherMethodName>;

/** Holding nothing: until the core says otherwise. */
export const EDGE_TRAY_EMPTY: EdgeTrayState = Object.freeze({
  items: [],
  full: false,
}) as EdgeTrayState;

/** The most files let go of on it at once: as many as the core takes, which
 *  says so itself when the tray can't hold them all. */
export const MAX_TRAY_DROP = MAX_HELD;
/** The longest name of a file taken: the core's bound on a whole path. */
const MAX_FILE_NAME = 1024;
/** The longest name of a recipe. */
const MAX_NAME = 255;
/** The longest note of the core's shown. */
const MAX_NOTE = 200;
/** What the tray says when it is first asked to clear itself. */
export const TRAY_CLEAR_NOTE = 'Click again to clear the tray';
/** What it says when every file let go of on it is one it holds already. */
export const TRAY_HELD_NOTE = 'Already in the tray';
/** How long a note stays. */
export const TRAY_NOTE_MS = 2_400;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown, most: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= most;

const isKind = (value: unknown): value is FileKind =>
  (FILE_KINDS as readonly unknown[]).includes(value);

/**
 * The tray, if `data` is one the screen can draw: every part of its own
 * kind and within the core's bounds, ids unique, and nothing kept that
 * isn't named here. Null for anything else, which then changes nothing. A
 * kind of file not known here is drawn as any other file.
 */
export function edgeTrayStateOf(data: unknown): EdgeTrayState | null {
  if (!isRecord(data)) return null;
  const { items, full } = data;
  if (typeof full !== 'boolean') return null;
  if (!Array.isArray(items) || items.length > MAX_TRAY_ITEMS) return null;
  const held: EdgeTrayEntry[] = [];
  const seen = new Set<string>();
  for (const item of items as unknown[]) {
    if (!isRecord(item)) return null;
    const { id, name, kind, folder, added } = item;
    if (!isTrayItemId(id) || seen.has(id)) return null;
    if (!isText(name, MAX_FILE_NAME) || !isText(kind, MAX_NAME)) return null;
    if (typeof folder !== 'boolean') return null;
    if (!Number.isSafeInteger(added) || (added as number) < 0) return null;
    seen.add(id);
    held.push({
      id,
      name,
      kind: isKind(kind) ? kind : 'file',
      folder,
      added: added as number,
    });
  }
  return { items: held, full };
}

/** What is said once files were put in the tray: the core's own note (how
 *  many were added, or that it is full); or, where it took them and has
 *  nothing to say, that the tray held them already. The core doesn't tell
 *  apart a file it couldn't find among those. Null for an answer that isn't
 *  the tray. */
export function trayNoteOf(answer: unknown): string | null {
  if (!isRecord(answer)) return null;
  const note =
    typeof answer.note === 'string'
      ? answer.note.trim().slice(0, MAX_NOTE)
      : '';
  if (note) return note;
  return edgeTrayStateOf(answer) ? TRAY_HELD_NOTE : null;
}

/** One row of the tray, as its page draws it. */
export type EdgeTrayRow = Pick<
  EdgeTrayEntry,
  'id' | 'name' | 'kind' | 'folder'
>;

/** What the tray's page draws. */
export interface EdgeTrayView {
  rows: EdgeTrayRow[];
  /** What is said for a moment: of files put in it, or before it is
   *  cleared. */
  note?: string;
}

/** The tray's page's rows, from what the core said. */
export const edgeTrayRows = (state: EdgeTrayState): EdgeTrayRow[] =>
  state.items.map(({ id, name, kind, folder }) => ({ id, name, kind, folder }));

/** The row to bring into view as the tray is drawn again: the last of those
 *  added since `before`, by their ids. None as it first shows. */
export function addedRow(
  before: readonly EdgeTrayRow[] | null,
  now: readonly EdgeTrayRow[],
): string | null {
  if (!before) return null;
  const had = new Set(before.map(({ id }) => id));
  return now.findLast(({ id }) => !had.has(id))?.id ?? null;
}

/** The longest name always drawn in one piece: this many of the widest
 *  letters, as Chinese ones are, fit a row. */
const WHOLE_NAME = 16;
/** A letter of Hebrew, Arabic or another script written from the right. */
const FROM_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** How many letters before a name's ending stay with it: they often tell
 *  one version from another. */
const BEFORE_ENDING = 4;

/**
 * A name in two pieces, so a row too narrow for it cuts the first and
 * keeps the second, its ending: "Quarterly report for the…s-v3.pdf". It is
 * parted between letters as they are read, never between a letter and its
 * accent, which macOS often keeps apart. A name with letters written from
 * the right stays whole: its pieces would be drawn out of order. A line
 * break is drawn as a space.
 */
export function nameParts(name: string): [start: string, end: string] {
  const line = name.replace(/[\r\n]/g, ' ');
  if (FROM_RIGHT.test(line)) return [line, ''];
  const letters = Array.from(
    new Intl.Segmenter().segment(line),
    ({ segment }) => segment,
  );
  if (letters.length <= WHOLE_NAME) return [line, ''];
  const ending = /\.[^.\s]{1,8}$/.exec(line)?.[0] ?? '';
  const kept = Array.from(ending).length + BEFORE_ENDING;
  return [letters.slice(0, -kept).join(''), letters.slice(-kept).join('')];
}

/**
 * The paths the tray's preload says were let go of on it, which are
 * untrusted: each once, and not too many. One the tray can't keep is left
 * out, as the core leaves it out. Null for anything else, and for none at
 * all.
 */
export function droppedPathsOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_TRAY_DROP) return null;
  const paths = [...new Set((value as unknown[]).filter(isTrayPath))];
  return paths.length > 0 ? paths : null;
}

/** What the tray's page may ask, by rows it shows. */
export type EdgeTrayAct =
  /** Opens a file, as a double-click in Finder does. */
  | { do: 'open'; id: string }
  /** Drags files out, as the person has begun to. */
  | { do: 'dragOut'; ids: string[] }
  /** Its menu, at the pointer, for a row. */
  | { do: 'menu'; id: string }
  /** Takes rows out of the tray. */
  | { do: 'remove'; ids: string[] }
  /** Takes everything out, once asked twice. */
  | { do: 'clear' }
  /** What is dragged over it carries no files, so it is only in the way. */
  | { do: 'notFiles' };

/**
 * What the tray's page asked, which is untrusted, as main takes it: only
 * of rows the tray shows now. Null for anything else.
 */
export function edgeTrayActOf(
  value: unknown,
  state: EdgeTrayState,
): EdgeTrayAct | null {
  if (!isRecord(value)) return null;
  const held = new Set<unknown>(state.items.map(({ id }) => id));
  const { id, ids } = value;
  switch (value.do) {
    case 'open':
    case 'menu':
      return held.has(id) ? { do: value.do, id: id as string } : null;
    case 'dragOut':
    case 'remove':
      return Array.isArray(ids) &&
        ids.length > 0 &&
        ids.length <= MAX_TRAY_ITEMS &&
        ids.every((one) => held.has(one))
        ? { do: value.do, ids: [...new Set(ids as string[])] }
        : null;
    case 'clear':
      return held.size > 0 ? { do: 'clear' } : null;
    case 'notFiles':
      return { do: 'notFiles' };
    default:
      return null;
  }
}

/** One choice of a row's menu: what it does, by id, and its words. */
export interface EdgeTrayChoice {
  id: string;
  label: string;
  /** Its own menu, for Run Recipe. */
  submenu?: EdgeTrayChoice[];
}

/** The ids of a row's menu that aren't a recipe's. */
export const TRAY_CHOICE = {
  open: 'open',
  reveal: 'reveal',
  share: 'share',
  tool: 'tool',
  remove: 'remove',
} as const;

/** The id of a Run Recipe choice, by its recipe. */
export const recipeChoice = (recipeId: string) => `recipe:${recipeId}`;

/** The recipe a choice runs, if it is a Run Recipe one; null for any
 *  other, or for one that names no recipe's id. */
export function recipeOfChoice(choice: string): string | null {
  if (!choice.startsWith('recipe:')) return null;
  const id = choice.slice('recipe:'.length);
  return isRecipeId(id) ? id : null;
}

/** A recipe as a row's menu offers it. */
export interface TrayRecipe {
  id: string;
  name: string;
}

/** The most recipes a row's menu offers: as many as the launcher offers
 *  for files held before anything is typed, and a few more, as a menu
 *  can't be typed in. */
export const TRAY_RECIPES = HELD_RECIPES * 3;

/** What a row's menu needs of a recipe as the core lists it. */
type ListedRecipe = Pick<
  RecipeSummary,
  'id' | 'name' | 'accepts' | 'used' | 'problem'
>;

/** The most recipes read from the core's list. */
const MAX_LISTED = 1000;

/** The recipes the core listed, each of the shape a menu needs; any other
 *  is left out. */
export function trayRecipesOf(listed: readonly unknown[]): ListedRecipe[] {
  return listed.slice(0, MAX_LISTED).flatMap((raw): ListedRecipe[] => {
    if (typeof raw !== 'object' || raw === null) return [];
    const { id, name, accepts, used, problem } = raw as Record<string, unknown>;
    if (
      !isRecipeId(id) ||
      typeof name !== 'string' ||
      name.length === 0 ||
      name.length > MAX_NAME ||
      !Array.isArray(accepts) ||
      !accepts.every((kind) => typeof kind === 'string') ||
      typeof used !== 'number' ||
      (problem !== null && typeof problem !== 'object')
    ) {
      return [];
    }
    return [
      {
        id,
        name,
        accepts: accepts as ListedRecipe['accepts'],
        used,
        problem: problem as ListedRecipe['problem'],
      },
    ];
  });
}

/**
 * The recipes a row's menu offers for a file, by the kind its name says:
 * those that can run now and take it, the most used first, as the
 * launcher offers them for files held.
 */
export function trayRecipesFor(
  recipes: readonly ListedRecipe[],
  name: string,
): TrayRecipe[] {
  return recipesForFiles(recipes, [fileKindOf(name)])
    .slice(0, TRAY_RECIPES)
    .map(({ id, name: title }) => ({ id, name: title }));
}

/** A row's menu. Send to a Tool holds the file in the launcher, which shows
 *  with the tools for it, as a capture card's does. Run Recipe is there
 *  only where the person has a recipe that takes the file. */
export function edgeTrayMenu(
  recipes: readonly TrayRecipe[] = [],
): EdgeTrayChoice[] {
  return [
    { id: TRAY_CHOICE.open, label: 'Open' },
    { id: TRAY_CHOICE.reveal, label: 'Show in Finder' },
    { id: TRAY_CHOICE.share, label: 'Share…' },
    { id: TRAY_CHOICE.tool, label: 'Send to a Tool' },
    ...(recipes.length > 0
      ? [
          {
            id: 'recipes',
            label: 'Run Recipe',
            submenu: recipes.map((recipe) => ({
              id: recipeChoice(recipe.id),
              label: recipe.name,
            })),
          },
        ]
      : []),
    { id: TRAY_CHOICE.remove, label: 'Remove from Tray' },
  ];
}

/** A place on screen, in points from the top left of the main display. */
export interface TrayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A display, as the tray needs to know it. */
export interface TrayDisplay {
  /** All of it. */
  bounds: TrayRect;
  /** Without the menu bar and the Dock. */
  workArea: TrayRect;
}

/** The menu bar's height where the display doesn't say (it is hidden, as
 *  in a full-screen app or when it hides itself). */
export const MENU_BAR = 24;
/** About as wide as the notch is, on every Mac that has one. */
export const NOTCH_WIDTH = 200;
/** How far the hot zone reaches past the notch on each side, so a drag
 *  needn't find it exactly. */
export const ZONE_MARGIN = 40;
/** The tallest menu bar believed: any more is a work area moved down by
 *  something else. */
const MAX_MENU_BAR = 64;

/** How tall the display's menu bar is, from where its work area begins;
 *  MENU_BAR where that says nothing. Beside a notch macOS makes it as tall
 *  as the notch (about 37 points), where it is otherwise 24 or 25. */
export function menuBarHeight(display: TrayDisplay): number {
  const height = display.workArea.y - display.bounds.y;
  return height > 0 && height <= MAX_MENU_BAR ? height : MENU_BAR;
}

/**
 * The hot zone of a display: the top centre, as wide as the notch with a
 * margin each side, and as tall as the menu bar. On a display with a notch
 * that is the notch and a little either side of it, as the menu bar there
 * is as tall as the notch; on one without, it is the same place, as tall
 * as its own menu bar.
 */
export function trayZone(display: TrayDisplay): TrayRect {
  const { bounds } = display;
  const width = Math.min(NOTCH_WIDTH + 2 * ZONE_MARGIN, bounds.width);
  return {
    x: Math.round(bounds.x + (bounds.width - width) / 2),
    y: bounds.y,
    width,
    height: menuBarHeight(display),
  };
}

/** How far below the menu bar a drag opens the tray. macOS opens Mission
 *  Control for whatever is dragged against the top edge of the screen,
 *  which covers the tray, so a drag has to find it open before that. */
export const DRAG_REACH = 56;

/** The hot zone for a drag: the hot zone, reaching down below the menu
 *  bar. */
export function trayDragZone(display: TrayDisplay): TrayRect {
  const zone = trayZone(display);
  return { ...zone, height: zone.height + DRAG_REACH };
}

/** Whether a point is in a place: its top and left edges in, the others
 *  out, as with the pixels it covers. */
export const isIn = (point: { x: number; y: number }, rect: TrayRect) =>
  point.x >= rect.x &&
  point.x < rect.x + rect.width &&
  point.y >= rect.y &&
  point.y < rect.y + rect.height;

/** The tray's width; each row (--spacing-launcher-row in the launcher's
 *  CSS); the space around its rows; its foot (--spacing-launcher-bar); and
 *  the most rows shown before it scrolls. */
export const TRAY_WIDTH = 360;
export const TRAY_ROW = 38;
export const TRAY_PAD = 8;
export const TRAY_FOOT = 36;
export const TRAY_ROWS = 6;
/** The space between the menu bar and the tray: a drop at the very top of
 *  the tray is still well clear of the screen's edge. */
export const TRAY_GAP = 12;

/**
 * Where the tray's window goes on a display, holding `count` files: a
 * little under the menu bar, in the middle, so a drag that comes up to rest
 * in its zone has the tray under it, or just below it once in the space
 * between. Empty, it has one row's room, for what to do; holding files, a
 * row each up to TRAY_ROWS, and its foot.
 */
export function trayBounds(display: TrayDisplay, count: number): TrayRect {
  const zone = trayZone(display);
  const { bounds } = display;
  const rows = Math.min(Math.max(count, 1), TRAY_ROWS);
  const width = Math.min(TRAY_WIDTH, bounds.width);
  return {
    x: Math.round(bounds.x + (bounds.width - width) / 2),
    y: zone.y + zone.height + TRAY_GAP,
    width,
    height: 2 * TRAY_PAD + rows * TRAY_ROW + (count > 0 ? TRAY_FOOT : 0),
  };
}

/** The tray with the space above it, which the pointer crosses between the
 *  menu bar and the tray. */
const withGap = (tray: TrayRect): TrayRect => ({
  ...tray,
  y: tray.y - TRAY_GAP,
  height: tray.height + TRAY_GAP,
});

/** Whether the tray shows under this zone for a drag, rather than under
 *  another display's: the middle of its top edge is in it. */
const isUnder = (tray: TrayRect, dragZone: TrayRect) =>
  isIn({ x: tray.x + tray.width / 2, y: tray.y }, dragZone);

/** How often the drag is looked at while the tray is on: often while a
 *  button is down or the tray shows, seldom otherwise. */
export const TRAY_TICK_MS = 50;
export const TRAY_IDLE_TICK_MS = 200;
/** How long the pointer rests on the hot zone, with no drag, before a tray
 *  that holds files opens. */
export const TRAY_HOVER_MS = 400;
/** How long a drag rests below the menu bar before the tray opens for it,
 *  and how far it may move meanwhile, in points: one on its way past moves
 *  further. */
export const TRAY_REST_MS = 150;
export const TRAY_REST_REACH = 24;
/** How long the pointer is away from the tray and its zone before it
 *  closes. */
export const TRAY_LEAVE_MS = 700;

/** What the tray's watch sees at one moment. */
export interface TrayLook extends DragLook {
  /** Since the watch began. */
  ms: number;
  pointer: { x: number; y: number };
  /** The hot zone of the display the pointer is on. */
  zone: TrayRect;
  /** The hot zone for a drag there, which takes that one in and reaches
   *  lower. */
  dragZone: TrayRect;
  /** Where the tray is, while it shows. */
  tray: TrayRect | null;
  /** How many files it holds. */
  count: number;
  /** Something keeps it open, whatever the pointer does: its menu, or a
   *  drag out of it. */
  held: boolean;
}

const LEFT = 1;

/**
 * When the tray opens and closes, a look at a time. A drag is a press of
 * the left button during which macOS began a drag: dragging a window or
 * selecting text begins none. A drag that reaches the hot zone opens the
 * tray, and so does one that rests a moment just below it; so does the
 * pointer resting in the zone, with no button down, while it holds files.
 * It closes once the pointer has been away from it and its zone for a
 * moment, unless something holds it open. A drag that opened it, or reached
 * the hot zone over it, does so until the button is let go: macOS opens
 * Mission Control for a drag against the top edge, and the tray is then
 * drawn somewhere other than where its window is.
 */
export class EdgeTrayWatch {
  /** How many drags macOS had begun when the left button was last up. */
  private countUp: number | null = null;
  /** How many it had begun as this press began. */
  private countAtPress: number | null = null;
  private zoneSince: number | null = null;
  /** Where and when a drag came to rest below the menu bar. */
  private rest: { x: number; y: number; ms: number } | null = null;
  /** The drag under way carries nothing the tray takes. */
  private turnedAway = false;
  /** The drag under way keeps the tray open, wherever it goes. */
  private kept = false;
  private awaySince: number | null = null;

  /** Whether a drag is under way now: as of the last look. */
  dragging = false;

  look(now: TrayLook): 'open' | 'close' | null {
    const down = (now.buttons & LEFT) !== 0;
    if (down) {
      // The press began between two looks: the count it began at is the
      // one seen last with the button up, as a drag may have begun since.
      this.countAtPress ??= this.countUp ?? now.dragCount;
      this.dragging = now.dragCount !== this.countAtPress;
    } else {
      this.countUp = now.dragCount;
      this.countAtPress = null;
      this.dragging = false;
      this.turnedAway = false;
    }
    const inZone = isIn(now.pointer, now.zone);
    // Whether it carries files is known only once it is over the tray, whose
    // page then turns it away if it doesn't: until then it is taken to.
    const carrying = this.dragging && !this.turnedAway;
    if (!now.tray || !carrying) this.kept = false;
    if (!now.tray) {
      this.awaySince = null;
      if (carrying) {
        if (inZone || this.rested(now)) return this.opened();
      } else {
        this.rest = null;
      }
      if (!down && inZone && now.count > 0) {
        this.zoneSince ??= now.ms;
        if (now.ms - this.zoneSince >= TRAY_HOVER_MS) return this.opened();
      } else {
        this.zoneSince = null;
      }
      return null;
    }
    // Only the zone over the tray keeps it: at the top of another display it
    // closes, so it can open there.
    const under = isUnder(now.tray, now.dragZone);
    const over = inZone && under;
    if (carrying && over) this.kept = true;
    if (this.kept && !now.held) {
      this.awaySince = null;
      // Taken on to the top of another display, it opens the tray there, as
      // it would have had the tray been closed.
      if (!under && (inZone || this.rested(now))) return this.opened();
      if (under) this.rest = null;
      return null;
    }
    if (now.held || over || isIn(now.pointer, withGap(now.tray))) {
      this.awaySince = null;
      return null;
    }
    this.awaySince ??= now.ms;
    if (now.ms - this.awaySince < TRAY_LEAVE_MS) return null;
    this.awaySince = null;
    return 'close';
  }

  /** The drag under way carries nothing the tray takes: it opens for none
   *  of it, until the button is let go. */
  turnAway(): void {
    this.turnedAway = true;
    this.kept = false;
  }

  /** Whether a drag has rested long enough in its zone. */
  private rested({ pointer, ms, dragZone }: TrayLook): boolean {
    if (!isIn(pointer, dragZone)) {
      this.rest = null;
      return false;
    }
    if (
      !this.rest ||
      Math.hypot(pointer.x - this.rest.x, pointer.y - this.rest.y) >
        TRAY_REST_REACH
    ) {
      this.rest = { x: pointer.x, y: pointer.y, ms };
    }
    return ms - this.rest.ms >= TRAY_REST_MS;
  }

  /** How long until the next look: soon while anything may happen. */
  nextTick(now: Pick<TrayLook, 'buttons' | 'tray' | 'pointer' | 'zone'>) {
    const near = now.pointer.y < now.zone.y + now.zone.height * 2;
    return now.tray || now.buttons & LEFT || near
      ? TRAY_TICK_MS
      : TRAY_IDLE_TICK_MS;
  }

  private opened(): 'open' {
    // Opened by a drag, it is that drag's until the button is let go.
    this.kept = this.dragging;
    this.zoneSince = null;
    this.rest = null;
    this.awaySince = null;
    return 'open';
  }
}
