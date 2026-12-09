// SPDX-License-Identifier: GPL-3.0-or-later
// What the core asks of the app through its `app:open` topic. The core is a
// process of the app's own bundle, so macOS may hand it what the person
// asked of Offlane: opening it again, an offlane:// link, or files opened
// with it. The core passes each on, and the app does what it would have
// done had macOS asked it directly. What the core says is checked here, as
// anything that comes over the socket is. No Electron import, so unit tests
// can load it.
import { URL_SCHEME } from './deepLink';

/** The longest link taken; the core passes on none longer. */
const LONGEST_LINK = 8192;

/** The longest path taken, in bytes, as macOS allows. */
const LONGEST_PATH = 1024;

/** The most files taken from one request, as the core passes on. */
const FILES_MAX = 256;

/** What the app does for each request. */
export interface AppOpenActions {
  /** Offlane was opened again: the main window and the Dock icon show. */
  reopen(): void;
  /** A link was opened: as an offlane:// link opened with the app. */
  link(url: string): void;
  /** Files were opened with Offlane: as files opened with the app. */
  files(files: string[]): void;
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

/**
 * Does what one `app:open` event asks; whether it was one the app takes.
 * A link must be an offlane:// one, which the app checks again as it does
 * any link; files must be full paths, and those that aren't are left out.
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
  return false;
}
