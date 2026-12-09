// SPDX-License-Identifier: GPL-3.0-or-later
// What Pad's preload gives its page, as `window.pad`: the core's pages, by
// id, and the window's own few messages. The page never gets a path.
import type {
  PadList,
  PadPage,
  PadSummary,
} from 'offlane-core/shared/launcher/pad';
import type { PadOpen } from './window';

export interface PadApi {
  /** One part of the pages, pinned first, then the latest changed. */
  list(params: { cursor?: string | null; limit?: number }): Promise<PadList>;
  /** The pages that match what is typed, in parts. */
  search(params: {
    query: string;
    cursor?: string | null;
    limit?: number;
  }): Promise<PadList>;
  get(id: string): Promise<PadPage>;
  create(text: string): Promise<PadPage>;
  /** Saves a page's text, only if it is as last had (`updated`). */
  update(id: string, text: string, updated: number): Promise<PadSummary>;
  pin(id: string, pinned: boolean): Promise<PadSummary>;
  /** Puts a page in the bin. */
  remove(id: string): Promise<PadSummary>;
  /** Takes a page out of the bin, as it was. */
  restore(id: string): Promise<PadSummary>;
  /** A picture for a page, sent in parts of base64. */
  pictureStart(
    page: string,
    type: string,
    size: number,
  ): Promise<{ upload: string }>;
  picturePart(upload: string, data: string): Promise<{ received: number }>;
  pictureFinish(upload: string): Promise<{ id: string; ref: string }>;
  pictureCancel(upload: string): Promise<void>;
  /** A picture's bytes. */
  picture(id: string): Promise<Uint8Array>;
  /** Puts the window away. */
  hide(): Promise<void>;
  /** Opens a link in the browser or the mail app. */
  openLink(href: string): Promise<void>;
  /** Calls `cb` with each page main asks the window to show, any asked
   *  before the page listened first. Answers a function that stops it. */
  onOpen(cb: (open: PadOpen) => void): () => void;
}
