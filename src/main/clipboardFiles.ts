// Puts files on the clipboard as Finder does, so that they can be pasted into
// Finder, Mail and other apps; where the native part doesn't load, their
// paths, as text. No Electron import, so unit tests can load it.
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { PasteboardItems } from './launcher/native';

export interface FileClipboard {
  /** Writes items of macOS types; null where that can't be done. */
  writeItems: ((items: PasteboardItems) => number | null) | null;
  writeText: (text: string) => Promise<void>;
  /** Whether a file is there; a fake in tests. */
  exists?: (file: string) => Promise<boolean>;
}

/** Each file as an item of its own: where it is, and its name as text. */
export const fileItems = (files: readonly string[]): PasteboardItems =>
  files.map((file) => [
    ['public.file-url', Buffer.from(pathToFileURL(file).href)],
    ['public.utf8-plain-text', Buffer.from(path.basename(file))],
  ]);

const there = (file: string) =>
  lstat(file).then(
    () => true,
    () => false,
  );

/** Copies these files. Throws, with the clipboard as it was, if one isn't
 *  where it was. */
export async function copyFiles(
  files: readonly string[],
  { writeItems, writeText, exists = there }: FileClipboard,
): Promise<void> {
  const found = await Promise.all(files.map(exists));
  if (files.length === 0 || found.includes(false)) {
    throw new Error(
      files.length > 1
        ? 'Not all of the files are where they were'
        : 'The file isn’t where it was',
    );
  }
  if (writeItems && writeItems(fileItems(files)) !== null) return;
  await writeText(files.join('\n'));
}
