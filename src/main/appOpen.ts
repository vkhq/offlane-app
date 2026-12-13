// SPDX-License-Identifier: GPL-3.0-or-later
// What the core asks of the app through its `app:open` topic. The core is a
// process of the app's own bundle, so macOS may hand it what the person
// asked of Offlane: opening it again, an offlane:// link, or files opened
// with it. The core passes each on, and the app does what it would have
// done had macOS asked it directly. The core also passes on a page of the
// main window the launcher opened while it wasn't the app's own launcher (a
// tool to adjust with its files, History, Settings), which the app opens as
// it would have for its own. What the core says is checked here, as
// anything that comes over the socket is. No Electron import, so unit tests
// can load it.
import type { SavedFile } from 'offlane-core/shared/types';
import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import type { SettingValue } from 'offlane-core/shared/tools';
import { momentOf } from '../shared/recordingSearch';
import { URL_SCHEME } from './deepLink';

/** The longest link taken; the core passes on none longer. */
const LONGEST_LINK = 8192;

/** The longest path taken, in bytes, as macOS allows. */
const LONGEST_PATH = 1024;

/** The most files taken from one request, as the core passes on. */
const FILES_MAX = 256;

/** The longest route of the main window's page taken. */
const LONGEST_ROUTE = 2048;

/** The most files a page is opened with, as the launcher holds. */
const ITEMS_MAX = 1000;

/** The longest token, name and type of a file a page is opened with. */
const LONGEST_TOKEN = 256;
const LONGEST_NAME = 1024;
const LONGEST_TYPE = 256;

/** The most option values a page is opened with, and the longest one. */
const VALUES_MAX = 256;
const LONGEST_VALUE = 100_000;

/** The longest name of the app a page was opened from. */
const LONGEST_FROM = 256;

/** What the app does for each request. */
export interface AppOpenActions {
  /** Offlane was opened again: the main window and the Dock icon show. */
  reopen(): void;
  /** A link was opened: as an offlane:// link opened with the app. */
  link(url: string): void;
  /** Files were opened with Offlane: as files opened with the app. */
  files(files: string[]): void;
  /** The launcher opened a page of the main window: as the app's own
   *  launcher opens it. */
  page(request: OpenRequest): void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A full path macOS could have given: absolute, not too long, and with
 *  nothing in it that could end a string. */
const isFullPath = (file: unknown): file is string =>
  typeof file === 'string' &&
  file.startsWith('/') &&
  Buffer.byteLength(file) <= LONGEST_PATH &&
  !file.includes('\0');

/** Whether text has a control character in it, which no route has. */
const hasControl = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
};

/** A route of the main window's page: "/trim-video", "/history". Never
 *  one that starts "//", which a page could take for another host. */
const isRoute = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.startsWith('/') &&
  !path.startsWith('//') &&
  path.length <= LONGEST_ROUTE &&
  !hasControl(path);

const isText = (value: unknown, longest: number): value is string =>
  typeof value === 'string' && value.length <= longest;

/** A file held for the page by its token, as the app's pages take it. */
const savedFileOf = (item: unknown): SavedFile | null => {
  if (!isRecord(item) || item.kind !== 'saved-file') return null;
  const { token, name, size, type } = item;
  if (!isText(token, LONGEST_TOKEN) || token.length === 0) return null;
  if (!isText(name, LONGEST_NAME) || !isText(type, LONGEST_TYPE)) return null;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
    return null;
  }
  return { kind: 'saved-file', token, name, size, type };
};

/** Option values: a plain object of strings, numbers and booleans. */
const valuesOf = (raw: unknown): Record<string, SettingValue> | null => {
  if (!isRecord(raw)) return null;
  const proto = Object.getPrototypeOf(raw) as unknown;
  if (proto !== Object.prototype && proto !== null) return null;
  const entries = Object.entries(raw);
  if (entries.length > VALUES_MAX) return null;
  const values: Record<string, SettingValue> = {};
  for (const [name, value] of entries) {
    const ok =
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      isText(value, LONGEST_VALUE);
    if (!ok) return null;
    values[name] = value;
  }
  return values;
};

/**
 * The page the core asks to open, as one the app's own launcher would have
 * asked for, or null if any of it isn't what it should be. Only what an
 * open request has is kept: nothing else the core sent reaches the page.
 */
export function pageRequestOf(raw: unknown): OpenRequest | null {
  if (!isRecord(raw) || !isRoute(raw.path)) return null;
  const request: OpenRequest = { path: raw.path };
  const { items, values, background, start, link, from, moment } = raw;
  if (items !== undefined) {
    if (!Array.isArray(items) || items.length > ITEMS_MAX) return null;
    const saved = items.map(savedFileOf);
    if (saved.some((item) => item === null)) return null;
    request.items = saved as SavedFile[];
  }
  if (values !== undefined) {
    const checked = valuesOf(values);
    if (!checked) return null;
    request.values = checked;
  }
  if (background !== undefined) {
    if (typeof background !== 'boolean') return null;
    if (background) request.background = true;
  }
  if (start !== undefined) {
    if (typeof start !== 'boolean') return null;
    if (start) request.start = true;
  }
  if (link !== undefined) {
    if (!isText(link, LONGEST_LINK)) return null;
    request.link = link;
  }
  if (from !== undefined) {
    if (!isText(from, LONGEST_FROM)) return null;
    request.from = from;
  }
  // A recording to play from a moment, found by Search Recordings: only
  // its id and the time are kept, each checked.
  if (moment !== undefined) {
    const checked = momentOf(moment);
    if (!checked) return null;
    request.moment = checked;
  }
  return request;
}

/**
 * Does what one `app:open` event asks; whether it was one the app takes.
 * A link must be an offlane:// one, which the app checks again as it does
 * any link; files must be full paths, and those that aren't are left out;
 * a page must be a route of the app's, and anything wrong in its request
 * refuses all of it.
 */
export function followAppOpen(data: unknown, actions: AppOpenActions): boolean {
  if (!isRecord(data)) return false;
  if (data.kind === 'reopen') {
    actions.reopen();
    return true;
  }
  if (data.kind === 'link') {
    const { url } = data;
    if (
      typeof url !== 'string' ||
      url.length > LONGEST_LINK ||
      !url.toLowerCase().startsWith(`${URL_SCHEME}:`)
    ) {
      return false;
    }
    actions.link(url);
    return true;
  }
  if (data.kind === 'files') {
    if (!Array.isArray(data.files)) return false;
    const files = data.files.slice(0, FILES_MAX).filter(isFullPath);
    if (files.length === 0) return false;
    actions.files(files);
    return true;
  }
  if (data.kind === 'page') {
    const request = pageRequestOf(data.request);
    if (!request) return false;
    actions.page(request);
    return true;
  }
  return false;
}
