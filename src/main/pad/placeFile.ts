// SPDX-License-Identifier: GPL-3.0-or-later
// Where Pad's window was last, kept in a small file of the app's own so it
// comes back there. Only the window's place and size: never a page, nor
// anything of what is written. No Electron import, so tests load it.
import {
  closeSync,
  constants,
  openSync,
  readSync,
  renameSync,
  writeFileSync,
} from 'node:fs';

import { type Rect, readPlace } from '../../shared/pad/window';

/** The file's name, in the app's data folder. */
export const PAD_PLACE_FILE = 'pad-window.json';

/** More than a place ever takes: a larger file isn't one of ours. */
const MAX_PLACE_TEXT = 512;

/** Where the window was, or null when the file is missing, unreadable or
 *  not a place. A link where the file should be is not followed. */
export function readPlaceFile(file: string): Rect | null {
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const buffer = Buffer.alloc(MAX_PLACE_TEXT + 1);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    if (read > MAX_PLACE_TEXT) return null;
    return readPlace(JSON.parse(buffer.subarray(0, read).toString('utf8')));
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Keeps where the window is, written whole beside the file and then moved
 *  over it, so a crash never leaves half a file. */
export function writePlaceFile(file: string, place: Rect): void {
  const checked = readPlace(place);
  if (!checked) return;
  const next = `${file}.new`;
  writeFileSync(next, JSON.stringify(checked), { mode: 0o600 });
  renameSync(next, file);
}
