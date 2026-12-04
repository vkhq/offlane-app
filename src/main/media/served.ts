// Playing files, with the core in its own process. The core makes a file
// playable (rewrapped or converted into its cache, as before) and answers
// with the file to play; the app keeps that file for the page that asked
// and serves it on media:// itself, in byte ranges so the player can seek.
// The page is given what it was always given, a media:// URL and what the
// file holds, and never the file's path.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import type { PlaybackSource } from 'offlane-core/shared/types';

/** A file made playable, as the core answers `media.prepare`. */
export type Prepared = {
  /** What the page is given. */
  source: PlaybackSource;
  /** The id the file is played by, and the file served for it. */
  id: string;
  path: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The longest id or path kept from an answer. */
const MAX_ID = 256;
const MAX_PATH = 4096;

const HOW = new Set(['direct', 'remux', 'transcode']);

/**
 * The core's answer to `media.prepare`, checked and split into what the
 * page is given and what only main keeps: the id and the path, which are
 * never handed on. Throws if the answer isn't one.
 */
export function checkPrepared(answer: unknown): Prepared {
  const wrong = () => new Error('This file couldn’t be made ready to play.');
  if (!isRecord(answer)) throw wrong();
  const { id, path: file, url, prepared, ...rest } = answer;
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    id.length > MAX_ID ||
    typeof file !== 'string' ||
    file.length > MAX_PATH ||
    file.includes('\0') ||
    !path.isAbsolute(file) ||
    typeof url !== 'string' ||
    !HOW.has(prepared as string)
  ) {
    throw wrong();
  }
  return {
    id,
    path: file,
    source: { ...rest, url, prepared } as PlaybackSource,
  };
}

/**
 * The URL a page plays `id` from: its id, and the file's name, so a file
 * prepared afresh (another audio track) is a new URL and isn't taken from
 * the page's cache.
 */
export const mediaUrl = (id: string, file: string): string =>
  `media://job/${encodeURIComponent(id)}?v=${encodeURIComponent(path.basename(file))}`;

/** The id a media:// URL names, or null if it names none. */
export function idOfUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'media:' || parsed.host !== 'job') return null;
  try {
    const id = decodeURIComponent(parsed.pathname.slice(1));
    return id.length > 0 && id.length <= MAX_ID ? id : null;
  } catch {
    return null;
  }
}

/** What a Range header asks of a file of `size` bytes. */
export type RangeAsked =
  | { whole: true }
  | { whole: false; start: number; end: number }
  | { unsatisfiable: true };

/**
 * What a Range header asks for, as the player in one process read it: one
 * range of bytes, from a start, to an end, or the last N; the whole file
 * when there is no header, or one this doesn't read.
 */
export function rangeOf(header: string | null, size: number): RangeAsked {
  const range = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!range || (!range[1] && !range[2])) return { whole: true };
  let start = range[1]
    ? Number(range[1])
    : Math.max(0, size - Number(range[2]));
  let end = range[1] && range[2] ? Number(range[2]) : size - 1;
  end = Math.min(end, size - 1);
  if (!Number.isSafeInteger(start) || start > end || start >= size) {
    return { unsatisfiable: true };
  }
  start = Math.max(0, start);
  return { whole: false, start, end };
}

const TYPES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
};

/** The type a file is served as, by its extension. */
export const mediaType = (file: string): string =>
  TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

const body = (file: string, start?: number, end?: number) =>
  Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;

/** The most files kept for one page: the newest are kept. */
const MOST_KEPT = 256;

/**
 * The files the core made playable, kept for the page that asked, and
 * served on media:// to that page only. A file is served only under the id
 * the core answered it with, and only while its page is open: when the
 * page goes or loads afresh, what it was given is forgotten.
 */
export class ServedMedia {
  #pages = new Map<number, Map<string, string>>();

  /** Keeps what the core answered for `page`, and gives what the page is
   *  given: its URL is the app's own, for that file. */
  keep(page: number, answer: unknown): PlaybackSource {
    const { id, path: file, source } = checkPrepared(answer);
    let files = this.#pages.get(page);
    if (!files) {
      files = new Map();
      this.#pages.set(page, files);
    }
    // The newest last, so the oldest is the one let go of.
    files.delete(id);
    files.set(id, file);
    if (files.size > MOST_KEPT) {
      const oldest = files.keys().next().value;
      if (oldest !== undefined) files.delete(oldest);
    }
    return { ...source, url: mediaUrl(id, file) };
  }

  /** Forgets what `page` was given: it went, or loads afresh. */
  forgetPage(page: number): void {
    this.#pages.delete(page);
  }

  /** The file served for `page` under `id`, if any. */
  fileOf(page: number, id: string): string | undefined {
    return this.#pages.get(page)?.get(id);
  }

  /**
   * Answers a media:// request from `page` (null: no page may be served),
   * in byte ranges so the player can seek. Only a file the core made
   * playable for that page, under the id in the URL, is ever read.
   */
  async handle(request: Request, page: number | null): Promise<Response> {
    const id = idOfUrl(request.url);
    const file =
      page === null || id === null ? undefined : this.fileOf(page, id);
    if (!file) return new Response(null, { status: 404 });
    let size: number;
    try {
      const found = await stat(file);
      if (!found.isFile()) return new Response(null, { status: 404 });
      size = found.size;
    } catch {
      return new Response(null, { status: 404 });
    }
    const headers: Record<string, string> = {
      'Content-Type': mediaType(file),
      'Accept-Ranges': 'bytes',
    };
    const asked = rangeOf(request.headers.get('range'), size);
    if ('unsatisfiable' in asked) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` },
      });
    }
    if (asked.whole) {
      headers['Content-Length'] = String(size);
      return new Response(body(file), { headers });
    }
    const { start, end } = asked;
    headers['Content-Length'] = String(end - start + 1);
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    return new Response(body(file, start, end), { status: 206, headers });
  }
}
