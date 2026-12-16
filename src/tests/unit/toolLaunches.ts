// SPDX-License-Identifier: GPL-3.0-or-later
// Every tool's launch.ts, options, page and handler, for tests: each tool
// from the core's catalogue, with its launch and handler from its folder in
// the offlane-core package and its page from its folder in src/tools, as
// the app finds them with require.context.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { catalog } from 'offlane-core/shared';
import { offeredCatalog } from '../../renderer/tools/appTools';
import type { Launch } from 'offlane-core/shared/launcher/launch';
import type { Options } from 'offlane-core/shared/tools';

export const toolsDir = path.join(import.meta.dirname, '../../tools');

/** The tools' folders in the offlane-core package: their launch.ts and
 *  handler.ts, which the core runs. */
export const coreToolsDir = path.join(
  import.meta.dirname,
  '../../../node_modules/offlane-core/tools',
);

export interface ToolFiles {
  id: string;
  group: string;
  dir: string;
  /** The default export of its launch.ts, if it has one. */
  launch?: Launch;
  options: Options;
  hasHandler: boolean;
  /** Its page's action word, from page.tsx. */
  pageAction: string;
  name: string;
  accepts: string[];
  oneFile: boolean;
  /** It reads documents as text (ToolManifest.readsText). */
  readsText: boolean;
  /** The only files it takes, by extension (ToolManifest.extensions). */
  extensions?: string[];
}

/** Every tool the app lists, with what it has; loaded as the tests run, as
 *  CommonJS. */
export function loadTools(): ToolFiles[] {
  return offeredCatalog(catalog).map(({ group, manifest, options }) => {
    const dir = path.join(toolsDir, group, manifest.id);
    const coreDir = path.join(coreToolsDir, group, manifest.id);
    const launchFile = path.join(coreDir, 'launch.ts');
    const page = readFileSync(path.join(dir, 'page.tsx'), 'utf8');
    return {
      id: manifest.id,
      group,
      dir,
      launch: existsSync(launchFile)
        ? (require(launchFile) as { default: Launch }).default
        : undefined,
      // Download Video has none: its page builds them from what a link
      // offers.
      options: options as Options,
      hasHandler: existsSync(path.join(coreDir, 'handler.ts')),
      pageAction: /action: '([^']+)'/.exec(page)?.[1] ?? '',
      name: manifest.name,
      accepts: manifest.accepts ?? [],
      oneFile: manifest.oneFile === true,
      readsText: manifest.readsText === true,
      ...(manifest.extensions && { extensions: manifest.extensions }),
    };
  });
}
