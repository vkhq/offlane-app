// SPDX-License-Identifier: GPL-3.0-or-later
// Packaging the native launcher into Offlane.app, for Forge (see
// forge.config.mts). Its release is pinned in package.json by version and
// SHA-256; the zip is fetched once into a cache, checked against the pin
// every time it is used, unpacked, looked over, and put at
// Contents/Library/LoginItems/Offlane Launcher.app, where the app opens it
// and the core lets it read the launcher's secret. Signing it, with its own
// entitlements and requirement, is the packager's, before the app's own
// signature seals it.
//
// Runs only while packaging, never in the app. Programs and the network are
// passed in, so unit tests drive it without either.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import {
  NATIVE_LAUNCHER_ID,
  NATIVE_LAUNCHER_IN_CONTENTS,
  NATIVE_LAUNCHER_NAME,
} from '../main/launcher/screen/nativeLauncher';

/** Where the native launcher's releases are published. */
const RELEASES =
  'https://github.com/vkhq/offlane-launcher-native-macos/releases/download';

/** The release packaged, as package.json pins it. */
export type NativeLauncherPin = { version: string; sha256: string };

/** The pin in package.json's `nativeLauncher`; throws, saying what is
 *  wrong, when it isn't a whole one. */
export function nativeLauncherPinOf(manifest: unknown): NativeLauncherPin {
  const given =
    typeof manifest === 'object' && manifest !== null
      ? (manifest as { nativeLauncher?: unknown }).nativeLauncher
      : undefined;
  const { version, sha256 } =
    typeof given === 'object' && given !== null
      ? (given as Record<string, unknown>)
      : {};
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('package.json’s nativeLauncher.version isn’t a version.');
  }
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('package.json’s nativeLauncher.sha256 isn’t a SHA-256.');
  }
  return { version, sha256 };
}

export const zipNameOf = (pin: NativeLauncherPin): string =>
  `Offlane-Launcher-${pin.version}.zip`;

export const zipUrlOf = (pin: NativeLauncherPin): string =>
  `${RELEASES}/v${pin.version}/${zipNameOf(pin)}`;

export const sha256Of = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** Throws unless `bytes` are the pinned release's zip. */
export function checkPinned(bytes: Uint8Array, pin: NativeLauncherPin): void {
  if (sha256Of(bytes) !== pin.sha256) {
    throw new Error(
      `${zipNameOf(pin)} isn’t the release pinned in package.json: its SHA-256 doesn’t match. Packaging stops.`,
    );
  }
}

type Fetch = (url: string) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/**
 * The pinned release's zip, from the cache, or fetched into it. Only a zip
 * that matches the pin is kept; one in the cache that doesn't is fetched
 * again. Throws when what is fetched doesn't match.
 */
export async function fetchNativeLauncher(
  pin: NativeLauncherPin,
  cacheDir: string,
  fetchFn: Fetch = (url) => fetch(url, { redirect: 'follow' }),
): Promise<string> {
  const file = path.join(cacheDir, zipNameOf(pin));
  try {
    checkPinned(await readFile(file), pin);
    return file;
  } catch {
    // Not there yet, or not the one pinned: fetched afresh.
  }
  const response = await fetchFn(zipUrlOf(pin));
  if (!response.ok) {
    throw new Error(
      `The native launcher ${pin.version} couldn’t be fetched (${response.status}).`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  checkPinned(bytes, pin);
  await mkdir(cacheDir, { recursive: true });
  const partial = `${file}.part`;
  await writeFile(partial, bytes);
  await rename(partial, file);
  return file;
}

/**
 * A native launcher built elsewhere, to package in place of the pinned
 * release: OFFLANE_NATIVE_LAUNCHER_ZIP names its zip, as its release
 * script names it (Offlane-Launcher-<version>.zip), and
 * OFFLANE_NATIVE_LAUNCHER_SHA256 the SHA-256 its build wrote beside it,
 * which the zip is still checked against. The build workflow sets them
 * when it builds the launcher from a branch. Null when neither is set;
 * throws when only one is, or either isn't what it should be.
 */
export function nativeLauncherOverride(
  env: Readonly<Record<string, string | undefined>>,
): { zip: string; pin: NativeLauncherPin } | null {
  const zip = env.OFFLANE_NATIVE_LAUNCHER_ZIP?.trim();
  const sha256 = env.OFFLANE_NATIVE_LAUNCHER_SHA256?.trim().toLowerCase();
  if (!zip && !sha256) return null;
  if (!zip || !sha256) {
    throw new Error(
      'Set both OFFLANE_NATIVE_LAUNCHER_ZIP and OFFLANE_NATIVE_LAUNCHER_SHA256, or neither.',
    );
  }
  const version = /^Offlane-Launcher-(\d+\.\d+\.\d+)\.zip$/.exec(
    path.basename(zip),
  )?.[1];
  const pin = nativeLauncherPinOf({ nativeLauncher: { version, sha256 } });
  return { zip: path.resolve(zip), pin };
}

/** Unpacks a zip into a folder, as Finder would, keeping what macOS keeps
 *  beside files. */
export type Extract = (zip: string, into: string) => Promise<void>;

export const dittoExtract: Extract = (zip, into) =>
  new Promise((resolve, reject) => {
    execFile('/usr/bin/ditto', ['-x', '-k', zip, into], (error) =>
      error ? reject(error) : resolve(),
    );
  });

/** Throws if anything under `folder` is a link: the release has none, and
 *  one could reach outside the bundle it is sealed in. */
async function refuseLinks(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const at = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(
        `The native launcher’s zip holds a link (${entry.name}).`,
      );
    }
    if (entry.isDirectory()) await refuseLinks(at);
  }
}

/** The bundle's Info.plist says it is the native launcher. */
async function checkBundle(bundle: string): Promise<void> {
  const plist = await readFile(
    path.join(bundle, 'Contents', 'Info.plist'),
    'utf8',
  ).catch(() => '');
  const value = (key: string) =>
    new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(
      plist,
    )?.[1];
  if (value('CFBundleIdentifier') !== NATIVE_LAUNCHER_ID) {
    throw new Error(
      `The native launcher’s zip doesn’t hold ${NATIVE_LAUNCHER_ID}.`,
    );
  }
  if (value('CFBundleExecutable') !== NATIVE_LAUNCHER_NAME) {
    throw new Error('The native launcher’s zip doesn’t hold its program.');
  }
  const program = await lstat(
    path.join(bundle, 'Contents', 'MacOS', NATIVE_LAUNCHER_NAME),
  ).catch(() => null);
  if (!program?.isFile()) {
    throw new Error('The native launcher’s zip doesn’t hold its program.');
  }
}

/**
 * Puts the pinned native launcher in the app being packaged, whose
 * Contents folder is `contents`, replacing one there before. The zip is
 * checked against the pin again, as it is used; it must hold the native
 * launcher's bundle and nothing else. The bundle's place, once there.
 */
export async function placeNativeLauncher(given: {
  zip: string;
  pin: NativeLauncherPin;
  contents: string;
  extract?: Extract;
}): Promise<string> {
  const { zip, pin, contents, extract = dittoExtract } = given;
  checkPinned(await readFile(zip), pin);
  const target = path.join(contents, NATIVE_LAUNCHER_IN_CONTENTS);
  const loginItems = path.dirname(target);
  await mkdir(loginItems, { recursive: true });
  // Unpacked beside where it goes, so it is moved, not copied; and taken
  // away whatever happens, so nothing half-made is sealed into the app.
  const unpacked = await mkdtemp(path.join(loginItems, '.unpacking-'));
  try {
    await extract(zip, unpacked);
    const names = (await readdir(unpacked)).filter(
      (name) => name !== '__MACOSX',
    );
    const bundleName = path.basename(target);
    if (names.length !== 1 || names[0] !== bundleName) {
      throw new Error(
        `The native launcher’s zip must hold ${bundleName} alone.`,
      );
    }
    const bundle = path.join(unpacked, bundleName);
    await refuseLinks(unpacked);
    await checkBundle(bundle);
    await rm(target, { recursive: true, force: true });
    await rename(bundle, target);
  } finally {
    await rm(unpacked, { recursive: true, force: true });
  }
  return target;
}

/** The team a Developer ID identity signs for: `APPLE_TEAM_ID` if given,
 *  else the one the identity's name ends with, "(TEAMID)". */
export function teamOf(identity: string, teamId?: string): string {
  const team = teamId?.trim() || /\(([A-Z0-9]{10})\)\s*$/.exec(identity)?.[1];
  if (!team || !/^[A-Z0-9]{10}$/.test(team)) {
    throw new Error(
      'The signing team isn’t known: set APPLE_TEAM_ID, or sign with a "Developer ID Application: … (TEAMID)" identity.',
    );
  }
  return team;
}

/** The native launcher's own entitlements: none, under the hardened
 *  runtime. */
export const LAUNCHER_ENTITLEMENTS = 'build/entitlements.launcher.plist';

/** Whether `filePath` is the native launcher's bundle in an app being
 *  signed, or anything inside it. */
export function inNativeLauncher(filePath: string): boolean {
  const marker = `${path.sep}Contents${path.sep}${NATIVE_LAUNCHER_IN_CONTENTS}`;
  const at = filePath.indexOf(marker);
  if (at < 0) return false;
  const rest = filePath.slice(at + marker.length);
  return rest === '' || rest.startsWith(path.sep);
}

/**
 * How the native launcher, and everything in it, is signed: the hardened
 * runtime, its own (empty) entitlements, and the requirement the core and
 * the Keychain know it by: its identifier, signed by Offlane's team.
 * Null for anything else.
 */
export function nativeLauncherSigning(
  filePath: string,
  team: string,
): {
  hardenedRuntime: true;
  entitlements: string;
  requirements: string;
} | null {
  if (!inNativeLauncher(filePath)) return null;
  return {
    hardenedRuntime: true,
    entitlements: LAUNCHER_ENTITLEMENTS,
    requirements: `=designated => identifier "${NATIVE_LAUNCHER_ID}" and anchor apple generic and certificate leaf[subject.OU] = "${team}"`,
  };
}
