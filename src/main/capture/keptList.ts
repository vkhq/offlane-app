// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's list of every capture Offlane keeps, answered by main: the
// Captures command opens it, and each row can be opened, shown in Finder,
// sent to a tool or deleted, as can every capture at once. The core keeps
// the captures (`capture.list`, `capture.remove`) and says where each one's
// file is (`capture.file`); the words, rows and checks are in
// ../../shared/capture/keptList.ts.
//
// The page names a capture by its row's id, and only those listed this
// show are taken: what was listed is forgotten as the panel hides. Deleting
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

import {
  answers,
  type Asked,
  CAPTURES_COMMAND,
  CAPTURES_VIEW_ID,
  DELETE_ONE_QUESTION,
  deleteAllQuestion,
  deletedText,
  keptActions,
  keptCapturesOf,
  keptPictureOf,
  keptRowOf,
  keptView,
  NO_CAPTURES_KEPT,
} from '../../shared/capture/keptList';

export interface KeptListDeps {
  /** Calls one of the core's methods as the app, as the capture cards do;
   *  rejects with its error. */
  call(method: string, params?: unknown): Promise<unknown>;
  /** A small copy of a picture, made at `made` and cut to `cut`, as a
   *  data URL; null where it can't be read. */
  picture(file: string, square: Square): Promise<string | null>;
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
  /** The captures listed this show, by id. */
  private listed = new Map<string, Capture>();
  /** The question asked before deleting, until it is answered. */
  private asked: Asked | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: KeptListDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The panel hid: what was listed can no longer be named, and any
   *  question asked is dropped. */
  forget(): void {
    this.listed.clear();
    this.asked = null;
  }

  /** Something picked in the list, or the command, from the page:
   *  untrusted. Rejects with words for the person. */
  async run(request: unknown): Promise<Acted<RunResult>> {
    const { itemId, action } = requestOf(request);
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
      case 'delete':
        return done(await this.deleteOne(row));
      default:
        throw new Error(NOT_OFFERED);
    }
  }

  /** The ⌘K panel's actions for a row of the list, or the command. */
  actions(request: unknown): ActionDescriptor[] {
    const itemId =
      typeof request === 'object' && request !== null
        ? (request as { itemId?: unknown }).itemId
        : undefined;
    if (itemId === CAPTURES_COMMAND.id) {
      return [{ id: 'run', title: 'Open Captures', group: 'main' }];
    }
    const row = keptRowOf(itemId);
    if (row === null || (row !== 'all' && !this.listed.has(row))) return [];
    return keptActions(row);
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
        const file = await this.fileOf(id);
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
    return captures;
  }

  private async open(): Promise<RunResult> {
    this.asked = null;
    const captures = await this.list();
    return {
      kind: 'push',
      viewId: CAPTURES_VIEW_ID,
      view: keptView(captures, this.now()),
    };
  }

  /** Lists them again, and the page with them. One that can't be listed
   *  now leaves the page as it was: what was deleted is still deleted, and
   *  a row of it left behind says so if it is picked. */
  private async refresh(): Promise<void> {
    let captures: Capture[];
    try {
      captures = await this.list();
    } catch {
      return;
    }
    this.deps.patch({
      viewId: CAPTURES_VIEW_ID,
      op: 'set-items',
      payload: keptView(captures, this.now()).sections,
    });
  }

  private async deleteOne(id: string): Promise<RunResult> {
    const now = this.now();
    if (!answers(this.asked, id, now)) {
      this.asked = { row: id, ids: [id], at: now };
      return {
        kind: 'done',
        hide: false,
        confirm: true,
        toast: DELETE_ONE_QUESTION,
      };
    }
    this.asked = null;
    await this.deps.call('capture.remove', { id });
    await this.refresh();
    return { kind: 'done', hide: false, toast: deletedText(1, 0) };
  }

  /** Deletes every capture listed when the question was asked: those the
   *  person counted, and none taken since. */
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
    let deleted = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await this.deps.call('capture.remove', { id });
        deleted += 1;
      } catch {
        failed += 1;
      }
    }
    await this.refresh();
    return { kind: 'done', hide: false, toast: deletedText(deleted, failed) };
  }

  /** Where a capture's file is, as the core says; rejects for one that
   *  has gone, which leaves the list. */
  private async fileOf(id: string): Promise<string> {
    const answer = await this.deps.call('capture.file', { id });
    const path =
      typeof answer === 'object' && answer !== null
        ? (answer as { path?: unknown }).path
        : null;
    if (typeof path === 'string' && path.startsWith('/')) return path;
    this.listed.delete(id);
    throw new Error(GONE);
  }
}

/** A run request's item and action, as far as this needs them. */
function requestOf(request: unknown): { itemId: string; action: string } {
  if (typeof request !== 'object' || request === null) {
    throw new Error('Invalid request');
  }
  const { itemId, action } = request as Record<string, unknown>;
  if (
    typeof itemId !== 'string' ||
    itemId.length > 200 ||
    typeof action !== 'string' ||
    action.length > 50
  ) {
    throw new Error('Invalid request');
  }
  return { itemId, action };
}

const done = (value: RunResult): Acted<RunResult> => ({ value, effects: [] });
