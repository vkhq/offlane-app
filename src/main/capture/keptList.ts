// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's list of every capture Offlane keeps, answered by main: the
// Captures command opens it, and each row can be opened, shown in Finder,
// sent to a tool, given to a recipe or deleted, as can every capture at
// once. The core keeps
// the captures (`capture.list`, `capture.remove`) and says where each one's
// file is (`capture.file`); the words, rows and checks are in
// ../../shared/capture/keptList.ts.
//
// The page names a capture by its row's id, and only those listed are
// taken: what was listed is kept for as long as the page keeps the list's
// view (the panel keeps its place for a while, or until it shows again),
// and forgotten when the page drops its views, or the list is opened anew. Deleting
// is asked about first; the page asks the person in a dialog, and only a
// second delete of the same row soon after deletes it. The page never gets
// a capture's file: only words and small pictures.
//
// No Electron import: the core, the pictures and the launcher are passed
// in, so unit tests drive this with fakes.
import type { Capture } from 'offlane-core/shared/capture/types';
import type { Acted, Effect } from 'offlane-core/shared/launcher/effects';
import type {
  ActionDescriptor,
  RunResult,
} from 'offlane-core/shared/launcher/types';
import type { ViewPatch } from 'offlane-core/shared/launcher/views';
import { recipeItemId } from 'offlane-core/shared/recipes/launcher';

import {
  ALREADY_GONE,
  answers,
  type Asked,
  CAPTURES_COMMAND,
  CAPTURES_VIEW_ID,
  deleteAllQuestion,
  deleteOneQuestion,
  deletedText,
  keptActions,
  keptCapturesOf,
  keptPictureOf,
  keptRowOf,
  keptView,
  NO_CAPTURES_KEPT,
} from '../../shared/capture/keptList';
import { recipeOfChoice } from '../../shared/launcher/edgeTray';
import { recipesForCapture } from './recipes';

export interface KeptListDeps {
  /** Calls one of the core's methods as the app, as the capture cards do;
   *  rejects with its error. The recipes a capture can be given are asked
   *  of it as the cards ask (./recipes.ts). */
  call(method: string, params?: unknown): Promise<unknown>;
  /** A small copy of a picture, made at `made` and cut to `cut`, as a
   *  data URL; null where it can't be read. */
  picture(file: string, square: Square): Promise<string | null>;
  /** A file's size in bytes; null where it can't be read. */
  size(file: string): Promise<number | null>;
  /** Holds files in the launcher, which then offers what takes them. */
  hold(paths: string[]): Promise<void>;
  /** Changes the list the page shows. */
  patch(patch: ViewPatch): void;
  now?: () => number;
}

/** How large a row's picture is drawn, in points, at twice that. */
const PICTURE_SIDE = 64;

/** The most pictures one answer carries; the page asks for the rest. */
const MOST_PICTURES = 30;

/** How many captures' files are looked at, for their sizes, at once. */
const SIZES_AT_ONCE = 8;

/** How a square copy of a picture is made: at a size in its own
 *  proportions whose shorter side is the square's, then its middle cut
 *  out. macOS stretches a copy to the size asked for, so it is asked for in
 *  the picture's proportions. */
export interface Square {
  made: { width: number; height: number };
  cut: { x: number; y: number; width: number; height: number };
}

/** The square, `side` pixels across, a picture of `width` by `height`
 *  makes: no larger than the picture itself. */
export function squareOf(width: number, height: number, side: number): Square {
  const shorter = Math.max(1, Math.min(width, height));
  const by = Math.min(1, side / shorter);
  const made = {
    width: Math.max(1, Math.round(width * by)),
    height: Math.max(1, Math.round(height * by)),
  };
  const across = Math.min(made.width, made.height);
  return {
    made,
    cut: {
      x: Math.floor((made.width - across) / 2),
      y: Math.floor((made.height - across) / 2),
      width: across,
      height: across,
    },
  };
}

const GONE = 'That capture isn’t there any more';
const NOT_OFFERED = 'That can’t be done to this row';

export class KeptList {
  /** The captures the page's list shows, by id. */
  private listed = new Map<string, Capture>();
  /** The question asked before deleting, until it is answered. */
  private asked: Asked | null = null;
  /** The size of each capture's file, once read: a capture kept doesn't
   *  change, so each is read only once while it is listed. */
  private sizes = new Map<string, number>();
  private readonly now: () => number;

  constructor(private readonly deps: KeptListDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The page dropped its views (or lost them): what was listed can no
   *  longer be named, and any question asked is dropped. Not on every
   *  hide: a panel that keeps its place shows the list again as it was. */
  forget(): void {
    this.listed.clear();
    this.asked = null;
  }

  /** The panel hid: the page closed any question it was asking, so a
   *  delete after it shows again is asked about afresh. What was listed
   *  stays, for as long as the page keeps the list. */
  hidden(): void {
    this.asked = null;
  }

  /** Something picked in the list, or the command, from the page:
   *  untrusted. Rejects with words for the person. */
  async run(request: unknown): Promise<Acted<RunResult>> {
    const { itemId, action, choice } = requestOf(request);
    if (itemId === CAPTURES_COMMAND.id) {
      if (action !== 'run') throw new Error(NOT_OFFERED);
      return done(await this.open());
    }
    const row = keptRowOf(itemId);
    if (row === null) throw new Error(NOT_OFFERED);
    // Not asked after all: the person said no.
    if (action === 'dismiss') {
      this.asked = null;
      return done({ kind: 'done', hide: false });
    }
    if (row === 'all') {
      if (action !== 'delete') throw new Error(NOT_OFFERED);
      return done(await this.deleteAll());
    }
    if (action === 'delete') return done(await this.deleteOne(row));
    if (!this.listed.has(row)) throw new Error(GONE);
    switch (action) {
      case 'open':
      case 'reveal': {
        const file = await this.fileOf(row);
        const shown: Effect =
          action === 'open'
            ? { kind: 'open', path: file }
            : { kind: 'reveal', paths: [file] };
        return {
          value: { kind: 'done', hide: true },
          effects: [{ kind: 'hide' }, shown],
        };
      }
      case 'hold': {
        const file = await this.fileOf(row);
        await this.deps.hold([file]);
        return done({ kind: 'done', hide: false, pop: true });
      }
      case 'run':
        return this.runRecipe(row, choice);
      default:
        throw new Error(NOT_OFFERED);
    }
  }

  /** The ⌘K panel's actions for a row of the list, or the command: a
   *  capture's with the recipes that take it, as its card offers them. */
  async actions(request: unknown): Promise<ActionDescriptor[]> {
    const itemId =
      typeof request === 'object' && request !== null
        ? (request as { itemId?: unknown }).itemId
        : undefined;
    if (itemId === CAPTURES_COMMAND.id) {
      return [{ id: 'run', title: 'Open Captures', group: 'main' }];
    }
    const row = keptRowOf(itemId);
    if (row === null || (row !== 'all' && !this.listed.has(row))) return [];
    if (row === 'all') return keptActions(row);
    return keptActions(row, await this.recipesFor(row).catch(() => []));
  }

  /** Small pictures of the pictures listed this show, by their keys: at
   *  most MOST_PICTURES, the page asking again for those left out. A key
   *  for anything else is left out. */
  async pictures(keys: readonly string[]): Promise<Record<string, string>> {
    const wanted = [...new Set(keys)].flatMap((key) => {
      const id = keptPictureOf(key);
      return id !== null && this.listed.get(id)?.kind === 'picture'
        ? [{ key, id }]
        : [];
    });
    const answer: Record<string, string> = {};
    for (const { key, id } of wanted.slice(0, MOST_PICTURES)) {
      const capture = this.listed.get(id);
      if (!capture) continue;
      try {
        // Looked for as the sizes are: a capture without its file keeps
        // its row, and its Delete.
        const file = await this.pathOf(id);
        if (file === null) continue;
        const picture = await this.deps.picture(
          file,
          squareOf(capture.width, capture.height, PICTURE_SIDE * 2),
        );
        if (picture) answer[key] = picture;
      } catch {
        // Gone meanwhile, or unreadable: its row keeps a plain tile.
      }
    }
    return answer;
  }

  // ---- What each does

  /** The list as it is now, kept as what may be named this show. */
  private async list(): Promise<Capture[]> {
    const captures = keptCapturesOf(await this.deps.call('capture.list'));
    this.listed = new Map(captures.map((capture) => [capture.id, capture]));
    await this.readSizes();
    return captures;
  }

  /** Reads the size of each listed capture's file not read yet, and lets
   *  go of those no longer listed. One that can't be read is shown without
   *  a size. Only the number reaches the page, never the file. */
  private async readSizes(): Promise<void> {
    // A key can be deleted from a map while its keys are gone through.
    for (const id of this.sizes.keys()) {
      if (!this.listed.has(id)) this.sizes.delete(id);
    }
    const unread = [...this.listed.keys()].filter((id) => !this.sizes.has(id));
    const next = async (): Promise<void> => {
      const id = unread.shift();
      if (id === undefined) return;
      try {
        // Its file is looked for without dropping it from the list: the
        // core may still keep a capture whose file has gone, and that one
        // must still be deleted from here.
        const file = await this.pathOf(id);
        const bytes = file === null ? null : await this.deps.size(file);
        if (bytes !== null && Number.isFinite(bytes) && bytes >= 0) {
          this.sizes.set(id, bytes);
        }
      } catch {
        // The core couldn't say: its row shows no size.
      }
      return next();
    };
    await Promise.all(Array.from({ length: SIZES_AT_ONCE }, next));
  }

  /** The list, opened anew: nothing listed or asked before carries over,
   *  even where it can't be listed now. */
  private async open(): Promise<RunResult> {
    this.forget();
    const captures = await this.list();
    return {
      kind: 'push',
      viewId: CAPTURES_VIEW_ID,
      view: keptView(captures, this.now(), this.sizes),
    };
  }

  /** Lists them again, and the page with them. One that can't be listed
   *  now leaves the page as it was: what was deleted is still deleted, and
   *  a row of it left behind says so if it is picked. Whether it was
   *  listed. */
  private async refresh(): Promise<boolean> {
    let captures: Capture[];
    try {
      captures = await this.list();
    } catch {
      return false;
    }
    this.deps.patch({
      viewId: CAPTURES_VIEW_ID,
      op: 'set-items',
      payload: keptView(captures, this.now(), this.sizes).sections,
    });
    return true;
  }

  /** The recipes that take a capture, by its file's name. */
  private async recipesFor(id: string) {
    const file = await this.fileOf(id);
    return recipesForCapture(
      this.deps.call,
      file.slice(file.lastIndexOf('/') + 1),
    );
  }

  /** Gives a capture to one of the recipes offered for it: held, as files
   *  are for a recipe picked in the launcher, and run as that recipe's row
   *  runs, so what it asks and what it says come as they do there. A run
   *  that leaves the panel open goes back to the main view, as Send to a
   *  Tool does, where its card shows how it goes. */
  private async runRecipe(
    id: string,
    choice: string | undefined,
  ): Promise<Acted<RunResult>> {
    const recipe = choice === undefined ? null : recipeOfChoice(choice);
    if (recipe === null) throw new Error(NOT_OFFERED);
    const file = await this.fileOf(id);
    const offered = await recipesForCapture(
      this.deps.call,
      file.slice(file.lastIndexOf('/') + 1),
    );
    if (!offered.some((one) => one.id === recipe)) {
      throw new Error(NOT_OFFERED);
    }
    await this.deps.hold([file]);
    const acted = actedOf(
      await this.deps.call('launcher.run', {
        itemId: recipeItemId(recipe),
        action: 'run',
        query: '',
      }),
    );
    const { value } = acted;
    // Asked again, or refused, it stays where it was asked.
    return value.kind === 'done' &&
      !value.hide &&
      !value.confirm &&
      !value.refused
      ? { ...acted, value: { ...value, pop: true } }
      : acted;
  }

  /** Deletes one capture, asked about first. One already gone (its row
   *  left from before, or deleted meanwhile) isn't asked about or failed
   *  on: the list is shown without it, and the person told. */
  private async deleteOne(id: string): Promise<RunResult> {
    const now = this.now();
    const capture = this.listed.get(id);
    if (!capture) return this.alreadyGone();
    if (!answers(this.asked, id, now)) {
      this.asked = { row: id, ids: [id], at: now };
      return {
        kind: 'done',
        hide: false,
        confirm: true,
        toast: deleteOneQuestion(capture, now),
      };
    }
    this.asked = null;
    try {
      await this.deps.call('capture.remove', { id });
    } catch (error) {
      if ((await this.refresh()) && !this.listed.has(id)) {
        return { kind: 'done', hide: false, toast: ALREADY_GONE };
      }
      throw error;
    }
    await this.refresh();
    return { kind: 'done', hide: false, toast: deletedText(1, 0) };
  }

  private async alreadyGone(): Promise<RunResult> {
    this.asked = null;
    await this.refresh();
    return { kind: 'done', hide: false, toast: ALREADY_GONE };
  }

  /** Deletes every capture listed when the question was asked: those the
   *  person counted, and none taken since. What failed is what is still
   *  listed after: one gone already, or meanwhile, counts as deleted. */
  private async deleteAll(): Promise<RunResult> {
    const now = this.now();
    if (!answers(this.asked, 'all', now)) {
      const ids = [...this.listed.keys()];
      if (ids.length === 0) {
        return { kind: 'done', hide: false, toast: NO_CAPTURES_KEPT };
      }
      this.asked = { row: 'all', ids, at: now };
      return {
        kind: 'done',
        hide: false,
        confirm: true,
        toast: deleteAllQuestion(ids.length),
      };
    }
    const { ids } = this.asked;
    this.asked = null;
    let refused = 0;
    for (const id of ids) {
      try {
        await this.deps.call('capture.remove', { id });
      } catch {
        refused += 1;
      }
    }
    // Where the list can't be had, the core's refusals are all there is.
    const failed = (await this.refresh())
      ? ids.filter((id) => this.listed.has(id)).length
      : refused;
    return {
      kind: 'done',
      hide: false,
      toast: deletedText(ids.length - failed, failed),
    };
  }

  /** Where a capture's file is, as the core says; rejects for one that
   *  has gone, which leaves the list. */
  private async fileOf(id: string): Promise<string> {
    const path = await this.pathOf(id);
    if (path !== null) return path;
    this.listed.delete(id);
    throw new Error(GONE);
  }

  /** Where a capture's file is, as the core says; null where it has none. */
  private async pathOf(id: string): Promise<string | null> {
    const answer = await this.deps.call('capture.file', { id });
    const path =
      typeof answer === 'object' && answer !== null
        ? (answer as { path?: unknown }).path
        : null;
    return typeof path === 'string' && path.startsWith('/') ? path : null;
  }
}

/** A run request's item, action and choice, as far as this needs them. */
function requestOf(request: unknown): {
  itemId: string;
  action: string;
  choice?: string;
} {
  if (typeof request !== 'object' || request === null) {
    throw new Error('Invalid request');
  }
  const { itemId, action, choice } = request as Record<string, unknown>;
  if (
    typeof itemId !== 'string' ||
    itemId.length > 200 ||
    typeof action !== 'string' ||
    action.length > 50 ||
    (choice !== undefined &&
      (typeof choice !== 'string' || choice.length > 200))
  ) {
    throw new Error('Invalid request');
  }
  return { itemId, action, ...(choice !== undefined && { choice }) };
}

/** What the core answered a recipe's run with, as the launcher's own runs
 *  are answered: what came of it, and what main is to do. */
function actedOf(answer: unknown): Acted<RunResult> {
  if (typeof answer === 'object' && answer !== null) {
    const { value, effects } = answer as Record<string, unknown>;
    if (
      typeof value === 'object' &&
      value !== null &&
      typeof (value as { kind?: unknown }).kind === 'string'
    ) {
      return {
        value: value as RunResult,
        effects: Array.isArray(effects) ? (effects as Effect[]) : [],
      };
    }
  }
  throw new Error('That recipe didn’t run');
}

const done = (value: RunResult): Acted<RunResult> => ({ value, effects: [] });
