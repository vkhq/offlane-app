// SPDX-License-Identifier: GPL-3.0-or-later
// A Pad page's pictures: sent to the core in parts as they are pasted or
// dropped in, and shown from the bytes the core gives back. A page's text
// names a picture only as `pad-picture:<id>`; the page never gets a path,
// and loads nothing from outside.
import {
  isPadId,
  MAX_PAD_PICTURE_BYTES,
  MAX_PAD_PICTURE_PART,
  PAD_PICTURE_SCHEME,
  sniffPicture,
} from 'offlane-core/shared/launcher/pad';
import type { PadApi } from '../../shared/pad/api';

/** Bytes as base64, a part at a time so no call takes too many
 *  arguments. */
export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

/** The id of a page's own picture, from its address; null for any other
 *  address. */
export function pictureIdOf(src: unknown): string | null {
  if (typeof src !== 'string' || !src.startsWith(PAD_PICTURE_SCHEME)) {
    return null;
  }
  const id = src.slice(PAD_PICTURE_SCHEME.length);
  return isPadId(id) ? id : null;
}

/**
 * Keeps a picture for a page and answers how its text names it. Refused
 * before anything is sent if it isn't a kind of picture a page may hold
 * (by its bytes, not its name), or is too large; a picture half sent is let
 * go of in the core.
 */
export async function keepPicture(
  api: Pick<
    PadApi,
    'pictureStart' | 'picturePart' | 'pictureFinish' | 'pictureCancel'
  >,
  page: string,
  bytes: Uint8Array,
): Promise<string> {
  const type = sniffPicture(bytes);
  if (!type)
    throw new Error('Pad keeps only PNG, JPEG, GIF, WebP and HEIC pictures.');
  if (bytes.length > MAX_PAD_PICTURE_BYTES) {
    throw new Error('That picture is too large to keep in a page.');
  }
  const { upload } = await api.pictureStart(page, type, bytes.length);
  try {
    for (let at = 0; at < bytes.length; at += MAX_PAD_PICTURE_PART) {
      await api.picturePart(
        upload,
        toBase64(bytes.subarray(at, at + MAX_PAD_PICTURE_PART)),
      );
    }
    return (await api.pictureFinish(upload)).ref;
  } catch (error) {
    await api.pictureCancel(upload).catch(() => {});
    throw error;
  }
}

/**
 * The pictures shown, each fetched once and shown from an address of its
 * own while the page shows. Cleared when another page opens, which lets
 * go of their addresses.
 */
export class PictureCache {
  private readonly urls = new Map<string, Promise<string | null>>();

  constructor(
    private readonly api: Pick<PadApi, 'picture'>,
    /** An address for bytes of this kind, and letting go of one. */
    private readonly makeUrl: (bytes: Uint8Array, type: string) => string,
    private readonly dropUrl: (url: string) => void,
  ) {}

  /** The address to show a page's picture from; null for anything else,
   *  or a picture that couldn't be had. */
  url(src: unknown): Promise<string | null> {
    const id = pictureIdOf(src);
    if (!id) return Promise.resolve(null);
    let url = this.urls.get(id);
    if (!url) {
      url = this.api.picture(id).then(
        (bytes) => {
          const type = sniffPicture(bytes);
          return type ? this.makeUrl(bytes, type) : null;
        },
        () => null,
      );
      this.urls.set(id, url);
    }
    return url;
  }

  /** Lets go of every address made. */
  clear(): void {
    for (const url of this.urls.values()) {
      void url.then((made) => made && this.dropUrl(made));
    }
    this.urls.clear();
  }
}
