// SPDX-License-Identifier: GPL-3.0-or-later
// Writing the commit Offlane is built from into the app, for Forge (see
// forge.config.mts): Contents/Resources/build.json, written before the app
// is signed, so its signature seals it. GitHub's build knows its commit as
// GITHUB_SHA; a build without one, as every local build is, writes
// nothing, and the app that comes out says its version alone.
//
// Runs only while packaging, never in the app.
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { BUILD_FILE, buildFileText, commitOf } from '../shared/buildCommit';

/** The commit this build is made from, or null when the environment names
 *  none, or something that isn't a commit. */
export const buildCommitOf = (
  env: Readonly<Record<string, string | undefined>>,
): string | null => commitOf((env.GITHUB_SHA ?? '').trim().toLowerCase());

/**
 * Writes the commit into `resources`, the app's Resources folder, and
 * answers the file written; or, for a build that knows no commit, writes
 * nothing, removes a file left there, and answers null.
 */
export async function writeBuildCommit(
  env: Readonly<Record<string, string | undefined>>,
  resources: string,
): Promise<string | null> {
  const file = path.join(resources, BUILD_FILE);
  const commit = buildCommitOf(env);
  if (commit === null) {
    await rm(file, { force: true });
    return null;
  }
  await writeFile(file, buildFileText(commit));
  return file;
}
