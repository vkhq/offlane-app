// SPDX-License-Identifier: GPL-3.0-or-later
// Packaging Offlane's extension for Shortcuts into Offlane.app, for Forge
// (see forge.config.mts). The extension is built beforehand with xcodebuild
// (scripts/build-shortcuts.sh), on a Mac; here it is looked over, put at
// Contents/Extensions/Offlane Shortcuts.appex, where macOS finds its actions
// and the core lets it read its secret, and signed before the app's own
// signature seals it. The packager's signer signs only apps and frameworks
// as bundles, and would sign the extension's program alone, which breaks
// the extension's seal; so the extension is signed here, whole, and the
// packager is told to leave it be.
//
// A build without the extension still works: the app has no actions in
// Shortcuts, and the core trusts its secret to the core alone.
//
// Runs only while packaging, never in the app. Programs are passed in, so
// unit tests drive it without codesign.
import { execFile } from 'node:child_process';
import { cp, lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

/** The extension's bundle, and where it goes inside the app's Contents. */
export const SHORTCUTS_EXTENSION_NAME = 'Offlane Shortcuts.appex';
export const SHORTCUTS_IN_CONTENTS = path.join(
  'Extensions',
  SHORTCUTS_EXTENSION_NAME,
);

/** Its program, inside Contents/MacOS. */
export const SHORTCUTS_PROGRAM = 'Offlane Shortcuts';

/** Its identifier is the app's with this after it, which the core's
 *  requirement for it names. */
export const SHORTCUTS_ID_SUFFIX = '.shortcuts';

/** The extension point that makes macOS offer its actions. */
export const APP_INTENTS_POINT = 'com.apple.appintents-extension';

/** Its entitlements: the sandbox, and the one rule for the core's socket. */
export const SHORTCUTS_ENTITLEMENTS = 'build/entitlements.shortcuts.plist';

/** Where scripts/build-shortcuts.sh leaves it, by default. */
export const SHORTCUTS_BUILT = path.join(
  'out',
  'shortcuts',
  'build',
  'Release',
  SHORTCUTS_EXTENSION_NAME,
);

export const shortcutsIdOf = (appId: string): string =>
  appId + SHORTCUTS_ID_SUFFIX;

/**
 * The built extension to package: the one OFFLANE_SHORTCUTS_APPEX names,
 * or the one the build script left in its usual place. Null when there is
 * none, and the app is packaged without it. A name given that isn't there,
 * or isn't the extension, throws: it was asked for, so leaving it out
 * quietly would hide a broken build.
 */
export async function builtShortcutsExtension(
  env: Readonly<Record<string, string | undefined>>,
  usual: string = SHORTCUTS_BUILT,
): Promise<string | null> {
  const given = env.OFFLANE_SHORTCUTS_APPEX?.trim();
  const at = path.resolve(given || usual);
  const found = await lstat(at).catch(() => null);
  if (!given) return found?.isDirectory() ? at : null;
  if (path.basename(at) !== SHORTCUTS_EXTENSION_NAME || !found?.isDirectory()) {
    throw new Error(
      `OFFLANE_SHORTCUTS_APPEX doesn’t name a built ${SHORTCUTS_EXTENSION_NAME}.`,
    );
  }
  return at;
}

/** A string value from an Info.plist written as XML, which is how the
 *  extension's build writes it. */
const plistString = (plist: string, key: string): string | undefined =>
  new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];

/** Throws if anything under `folder` is a link: the extension has none,
 *  and one could reach outside the bundle it is sealed in. */
async function refuseLinks(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      throw new Error(
        `The extension for Shortcuts holds a link (${entry.name}).`,
      );
    }
    if (entry.isDirectory()) await refuseLinks(path.join(folder, entry.name));
  }
}

/**
 * Checks the built extension is Offlane's for this app and this version:
 * its identifier, the extension point, its program, and the app's own
 * version, so one built for another release is never sealed into this one.
 */
export async function checkShortcutsExtension(
  appex: string,
  appId: string,
  version: string,
): Promise<void> {
  const plist = await readFile(
    path.join(appex, 'Contents', 'Info.plist'),
    'utf8',
  ).catch(() => '');
  const id = shortcutsIdOf(appId);
  if (plistString(plist, 'CFBundleIdentifier') !== id) {
    throw new Error(`The extension for Shortcuts isn’t ${id}.`);
  }
  if (plistString(plist, 'EXExtensionPointIdentifier') !== APP_INTENTS_POINT) {
    throw new Error('The extension for Shortcuts has no actions to offer.');
  }
  if (plistString(plist, 'CFBundleExecutable') !== SHORTCUTS_PROGRAM) {
    throw new Error('The extension for Shortcuts doesn’t hold its program.');
  }
  const program = await lstat(
    path.join(appex, 'Contents', 'MacOS', SHORTCUTS_PROGRAM),
  ).catch(() => null);
  if (!program?.isFile()) {
    throw new Error('The extension for Shortcuts doesn’t hold its program.');
  }
  const built = plistString(plist, 'CFBundleShortVersionString');
  if (built !== version) {
    throw new Error(
      `The extension for Shortcuts was built for ${built ?? 'no version'}, not ${version}: build it again (scripts/build-shortcuts.sh).`,
    );
  }
  await refuseLinks(appex);
}

/**
 * Puts the extension in the app being packaged, whose Contents folder is
 * `contents`, replacing one there before, once it has been checked. Its
 * place, once there.
 */
export async function placeShortcutsExtension(given: {
  appex: string;
  contents: string;
  appId: string;
  version: string;
}): Promise<string> {
  const { appex, contents, appId, version } = given;
  await checkShortcutsExtension(appex, appId, version);
  const target = path.join(contents, SHORTCUTS_IN_CONTENTS);
  await mkdir(path.dirname(target), { recursive: true });
  await rm(target, { recursive: true, force: true });
  try {
    await cp(appex, target, { recursive: true, errorOnExist: true });
  } catch (error) {
    // Nothing half-copied is sealed into the app.
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return target;
}

/** Whether `filePath` is the extension in an app being signed, or anything
 *  inside it: what the packager's signer must leave alone. */
export function inShortcutsExtension(filePath: string): boolean {
  const marker = `${path.sep}Contents${path.sep}${SHORTCUTS_IN_CONTENTS}`;
  const at = filePath.indexOf(marker);
  if (at < 0) return false;
  const rest = filePath.slice(at + marker.length);
  return rest === '' || rest.startsWith(path.sep);
}

/**
 * How codesign signs the extension: with the app's identity, the hardened
 * runtime, a secure timestamp (notarizing needs both), its own
 * entitlements, and the requirement the core and the Keychain know it by:
 * its identifier, signed by Offlane's team.
 */
export function shortcutsSigningArgs(given: {
  appex: string;
  identity: string;
  team: string;
  appId: string;
}): string[] {
  const { appex, identity, team, appId } = given;
  return [
    '--force',
    '--sign',
    identity,
    '--options',
    'runtime',
    '--timestamp',
    '--entitlements',
    SHORTCUTS_ENTITLEMENTS,
    `-r=designated => identifier "${shortcutsIdOf(appId)}" and anchor apple generic and certificate leaf[subject.OU] = "${team}"`,
    appex,
  ];
}

/** Runs a program; tests give their own. */
export type Run = (program: string, args: readonly string[]) => Promise<void>;

const runProgram: Run = (program, args) =>
  new Promise((resolve, reject) => {
    execFile(program, [...args], (error, _stdout, stderr) =>
      error
        ? reject(new Error(`${path.basename(program)} failed: ${stderr}`))
        : resolve(),
    );
  });

/** Signs the extension in place, as the app's identity, before the app's
 *  own signature seals it. */
export async function signShortcutsExtension(
  given: { appex: string; identity: string; team: string; appId: string },
  run: Run = runProgram,
): Promise<void> {
  await run('/usr/bin/codesign', shortcutsSigningArgs(given));
}
