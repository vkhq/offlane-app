// SPDX-License-Identifier: GPL-3.0-or-later
// Packaging the usage config into Offlane.app, for Forge (see
// forge.config.mts). The build workflow may write build/usage.json, which
// says where anonymous usage data goes once the person turns sharing on;
// it is never in the repository. When the file is there it travels as a
// resource, to Contents/Resources/usage.json, and the app's signature
// seals it. When it isn't, as in every local build, nothing is added and
// the app that comes out never sends anything.
//
// Runs only while packaging, never in the app.
import { existsSync } from 'node:fs';
import path from 'node:path';

/** Where the build workflow writes the file, from the repository's root
 *  (scripts/ci/write-usage-config.mjs names the same place). */
export const USAGE_CONFIG = path.join('build', 'usage.json');

/** The resources the usage config adds to the app: the file when it
 *  exists, nothing otherwise. */
export const usageConfigResources = (
  exists: (file: string) => boolean = existsSync,
): string[] => (exists(USAGE_CONFIG) ? [USAGE_CONFIG] : []);
