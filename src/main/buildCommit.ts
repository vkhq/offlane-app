// SPDX-License-Identifier: GPL-3.0-or-later
// The commit this Offlane was built from, read from the file the build
// wrote into the app's Resources (see src/build/buildCommit.ts), for
// Settings › About. Read from the disk, never asked of a server. An app
// that isn't packaged, or whose build wrote none, has none.
//
// Electron values are passed in, so tests load this without it.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { BUILD_FILE, shortCommitIn } from '../shared/buildCommit';

export type BuildCommitDeps = {
  /** Whether this is a packaged app; a development run has no commit. */
  isPackaged: boolean;
  /** The app's Resources folder. */
  resourcesPath: string;
  /** Reads a file as text; given by tests. */
  read?: (file: string) => string;
};

/** The file is a line long; one far bigger isn't the build's. */
const MAX_LENGTH = 1024;

/** The commit shortened to show, or '' when there is none to show. */
export function readBuildCommit(deps: BuildCommitDeps): string {
  if (!deps.isPackaged) return '';
  const read = deps.read ?? ((file: string) => readFileSync(file, 'utf8'));
  try {
    const text = read(path.join(deps.resourcesPath, BUILD_FILE));
    return text.length <= MAX_LENGTH ? shortCommitIn(text) : '';
  } catch {
    return '';
  }
}
