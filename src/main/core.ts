// SPDX-License-Identifier: GPL-3.0-or-later
// Where the app finds Offlane's core, and how it loads it. The core is built
// and released on its own (the offlane-core package); the build copies its
// dist/ beside main's, into .webpack/core/, and main requires it from there
// at run time, so the core's code is never bundled into main's a second
// time. Nothing here imports Electron, so tests load it as it is.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** What the built core exports (its dist/core.js). Types only: the code is
 *  loaded by loadCore, never imported, or webpack would bundle a copy. */
export type BuiltCore = typeof import('offlane-core/dist/core.js');

/** The core's file in its folder. */
export const CORE_FILE = 'core.js';

/** The folder, beside main's in the build, that the core is copied into. */
export const BUILT_CORE_DIR = 'core';

/** Where the app looks for the core. */
export interface CoreWhere {
  /** A packaged app: only its own copy of the core is ever loaded. */
  isPackaged: boolean;
  /** Main's own folder, .webpack/main. */
  mainDir: string;
  /** The environment, for OFFLANE_CORE_DIR. */
  env: Readonly<Record<string, string | undefined>>;
  /** Where a relative OFFLANE_CORE_DIR is read from. */
  cwd: string;
}

/**
 * The folder the core is loaded from: the copy the build put beside main.
 * While developing, OFFLANE_CORE_DIR may name a checkout of the core, whose
 * dist/ (kept built by its own `npm run dev`) is run instead, so both can be
 * changed together. A packaged app never reads it: what it runs is only
 * what was signed with it.
 */
export function coreDir(where: CoreWhere): string {
  const own = path.join(where.mainDir, '..', BUILT_CORE_DIR);
  if (where.isPackaged) return own;
  const checkout = where.env.OFFLANE_CORE_DIR?.trim();
  if (!checkout) return own;
  return path.resolve(where.cwd, checkout, 'dist');
}

/**
 * Loads the core from `dir`, in this process. Fails with words saying what
 * to do when it isn't there: the app can do nothing without it.
 */
export function loadCore(
  dir: string,
  load: (file: string) => unknown = createRequire(__filename),
  exists: (file: string) => boolean = existsSync,
): BuiltCore {
  const file = path.join(dir, CORE_FILE);
  if (!exists(file)) {
    throw new Error(
      `Offlane’s core isn’t built at ${dir}: run npm run build in the core, or unset OFFLANE_CORE_DIR.`,
    );
  }
  return load(file) as BuiltCore;
}

/** The data folder `npm run dev` gives the app and its core, beside the
 *  installed app's, so neither app's core ever serves the other. */
export const DEV_DATA_NAME = 'Offlane Dev';

/**
 * Where the app and its core keep their data while developing with
 * OFFLANE_DEV_DATA=1: a folder of their own, with its own socket. Null
 * otherwise, and always in a packaged app, which keeps Electron's own.
 */
export function devUserData(
  isPackaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
  appData: string,
): string | null {
  if (isPackaged || env.OFFLANE_DEV_DATA !== '1') return null;
  return path.join(appData, DEV_DATA_NAME);
}

/** What the core's own entry exports (its dist/main.js). Types only, as
 *  for BuiltCore. */
export type CoreMain = typeof import('offlane-core/dist/main');

/** The core's own entry, in its folder: run when the binary is the core. */
export const CORE_MAIN_FILE = 'main.js';

/** The argument that makes the app's binary the core, as the core reads it. */
export const CORE_ARG = '--core';

/**
 * Whether this process was started as the core: `--core`, exactly, among
 * its arguments. Checked before anything else of the app loads, and without
 * loading the core, which the app's own start would only pay for.
 */
export const wantsCore = (argv: readonly string[]): boolean =>
  argv.includes(CORE_ARG);

/** Loads the core's own entry from `dir`, as loadCore loads the core. */
export function loadCoreMain(
  dir: string,
  load: (file: string) => unknown = createRequire(__filename),
  exists: (file: string) => boolean = existsSync,
): CoreMain {
  const file = path.join(dir, CORE_MAIN_FILE);
  if (!exists(file)) {
    throw new Error(
      `Offlane’s core isn’t built at ${dir}: run npm run build in the core, or unset OFFLANE_CORE_DIR.`,
    );
  }
  return load(file) as CoreMain;
}

/** The launcher's native part, which the core's build carries for both. */
export const launcherNativeFile = (dir: string): string =>
  path.join(dir, 'native', 'launcher_native.node');

/**
 * The computer toolkits are built for, named as the core's builds and the
 * development vendor/ folder name it: "mac-arm64" or "mac-x64".
 */
export function toolkitTarget(
  platform: string = process.platform,
  arch: string = process.arch,
): string {
  const os: Record<string, string> = { darwin: 'mac' };
  return `${Object.hasOwn(os, platform) ? os[platform] : platform}-${arch}`;
}
