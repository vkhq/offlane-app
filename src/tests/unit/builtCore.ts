// SPDX-License-Identifier: GPL-3.0-or-later
// The core the app ships, for tests: the offlane-core package's built
// dist/core.js, loaded under plain Node as main loads it (see
// src/main/core.ts). Electron isn't here, so a require of it from the
// core's own file gets an empty module: the core takes every Electron
// value it uses from what it is given (electronForCore, never called in
// these tests).
import Module from 'node:module';
import path from 'node:path';

import type { CoreElectron, ToolModules } from 'offlane-core/dist/core.js';
import { type BuiltCore, loadCore } from '../../main/core';

/** A tool's back end, as composeCore takes them. */
type ToolHandler =
  ToolModules['handlers'] extends Map<string, infer H> ? H : never;

/** The built core's folder, as the package installed it. */
export const builtCoreDir = path.resolve(
  __dirname,
  '../../../node_modules/offlane-core/dist',
);

type Load = (request: string, parent: unknown, isMain: boolean) => unknown;

let loaded: BuiltCore | undefined;

/** The built core's exports; loaded once per test process. */
export function builtCore(): BuiltCore {
  if (loaded) return loaded;
  const internal = Module as unknown as { _load: Load };
  const load = internal._load;
  internal._load = function (request, parent, isMain) {
    const from = (parent as { filename?: unknown } | null)?.filename;
    if (
      request === 'electron' &&
      typeof from === 'string' &&
      from.startsWith(builtCoreDir + path.sep)
    ) {
      return {};
    }
    return load.call(this, request, parent, isMain);
  };
  loaded = loadCore(builtCoreDir);
  return loaded;
}

/** Electron, as the core is given it: answers that do nothing. */
export function fakeElectron(home: string): CoreElectron & { quits: number } {
  const made = {
    quits: 0,
    app: {
      version: () => '1.0.0',
      home,
      downloads: path.join(home, 'Downloads'),
      logs: path.join(home, 'Logs'),
      appPath: path.join(home, 'app'),
      resourcesPath: path.join(home, 'Resources'),
      locale: () => 'en-GB',
      preferredLanguages: () => ['en-GB'],
      systemVersion: () => '15.4.0',
      appForLink: async () => ({ name: 'Browser', path: '/x', icon: () => '' }),
      quit: () => {
        made.quits += 1;
      },
    },
    keychain: {
      available: async () => false,
      encrypt: async () => {
        throw new Error('No Keychain here');
      },
      decrypt: async () => {
        throw new Error('No Keychain here');
      },
    },
    fork: () => {
      throw new Error('No workers here');
    },
    shell: { trashItem: async () => {} },
    notifier: {
      show: () => {},
      make: () => {
        throw new Error('No notifications here');
      },
    },
    clipboard: {
      has: async () => false,
      filePaths: () => [],
      readPng: async () => null,
      readText: async () => '',
      changeCount: () => null,
      readImage: async () => null,
    },
    images: {
      thumbnail: async () => '',
      appIcon: async () => Buffer.alloc(0),
      clipThumbnail: async () => {
        throw new Error('No pictures here');
      },
      aspectOf: () => null,
    },
    onWake: () => {},
  };
  return made;
}

/** One tool of our own, that writes nothing. */
export const oneTool = (): ToolModules => {
  const handler: ToolHandler = {
    options: {},
    run: async () => {},
  } as unknown as ToolHandler;
  return {
    handlers: new Map([['test-tool', handler]]),
    options: new Map([['test-tool', {}]]),
    names: new Map([['test-tool', 'Test Tool']]),
    groups: new Map([['test-tool', 'video']]),
    accepts: new Map(),
    needs: new Map(),
    requirements: new Map([['test-tool', []]]),
    readiness: [],
    launches: new Map(),
  };
};
