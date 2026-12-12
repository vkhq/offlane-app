// SPDX-License-Identifier: GPL-3.0-or-later
// Adds the files a release needs beside the versioned zip and disk image,
// so the latest release can be fetched by names that never change:
//
// - Offlane-mac-arm64.zip and Offlane-mac-arm64.dmg, each with its .sha256,
//   copies of the versioned files (GitHub's releases/latest/download/<name>
//   only works with such a name);
// - latest.json, which says the version and, under `arm64`, the versioned
//   zip's name, its download URL and its SHA-256. The install script reads
//   it. Under `dmg` it says the same of the disk image, for anyone who wants
//   the image's checksum; the install script and the Homebrew tap read only
//   `version` and `arm64`, by name, so the extra field changes nothing for
//   them.
//
// Offlane is built for Apple silicon (arm64) only, so that is the one
// architecture here. Each versioned file is hashed again here and must
// match its .sha256, so a copy can't carry a checksum the file doesn't
// have.
//
//   node scripts/ci/release-files.mts <tag> <folder> <repository URL>
//
// The folder holds Offlane-<version>-mac-arm64.zip and
// Offlane-<version>-mac-arm64.dmg, each with its .sha256.
// Runs with Node alone: it imports nothing outside Node.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ARCHES = ['arm64'] as const;
export type Arch = (typeof ARCHES)[number];

/** The two kinds of download a release has: the zip, which the install
 *  script and Homebrew use, and the disk image people drag from. */
export const KINDS = ['zip', 'dmg'] as const;
export type Kind = (typeof KINDS)[number];

export type LatestEntry = { file: string; url: string; sha256: string };
export type Latest = {
  version: string;
  arm64: LatestEntry;
  dmg: LatestEntry;
};

/** A release version as the tag gives it: digits and dots, then an
 *  optional pre-release part after a dash. Nothing that could reach a path
 *  or a shell gets through. */
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** The version a tag names, or an error for a tag that isn't one. */
export const versionOfTag = (tag: string): string => {
  const version = tag.startsWith('v') ? tag.slice(1) : '';
  if (!VERSION.test(version)) {
    throw new Error(`The tag ${JSON.stringify(tag)} doesn't name a version.`);
  }
  return version;
};

/** A pre-release is any version with a dash in it, such as 1.0.0-rc.1. */
export const isPrerelease = (version: string) => version.includes('-');

export const versionedName = (
  version: string,
  arch: Arch,
  kind: Kind = 'zip',
) => `Offlane-${version}-mac-${arch}.${kind}`;
export const latestName = (arch: Arch, kind: Kind = 'zip') =>
  `Offlane-mac-${arch}.${kind}`;

/** The SHA-256 a .sha256 file gives (the first word of `shasum -a 256`). */
export const shaOfFile = (text: string): string => {
  const sha = text.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!SHA256.test(sha)) throw new Error('A .sha256 file holds no SHA-256.');
  return sha;
};

/** latest.json for a release, from its zip's and its disk image's
 *  SHA-256. */
export const latestJson = (
  version: string,
  repositoryUrl: string,
  sha256: Record<Kind, string>,
): Latest => {
  if (!VERSION.test(version)) throw new Error(`Bad version ${version}.`);
  const base = `${repositoryUrl.replace(/\/+$/, '')}/releases/download/v${version}`;
  const entry = (arch: Arch, kind: Kind): LatestEntry => {
    if (!SHA256.test(sha256[kind])) {
      throw new Error(`The ${arch} ${kind}'s SHA-256 isn't one.`);
    }
    const file = versionedName(version, arch, kind);
    return { file, url: `${base}/${file}`, sha256: sha256[kind] };
  };
  return { version, arm64: entry('arm64', 'zip'), dmg: entry('arm64', 'dmg') };
};

/** Checks the versioned zip and disk image against their .sha256 files,
 *  then writes the version-less copies, their .sha256 files and
 *  latest.json. Returns what it wrote. */
export const writeReleaseFiles = (
  tag: string,
  folder: string,
  repositoryUrl: string,
): string[] => {
  const version = versionOfTag(tag);
  const arch: Arch = 'arm64';
  const fileOf = (kind: Kind) =>
    path.join(folder, versionedName(version, arch, kind));
  // Every file is checked before anything is written, so a bad or missing
  // one leaves the folder as it was.
  const sha = {} as Record<Kind, string>;
  for (const kind of KINDS) {
    const file = fileOf(kind);
    const said = shaOfFile(readFileSync(`${file}.sha256`, 'utf8'));
    const actual = createHash('sha256')
      .update(readFileSync(file))
      .digest('hex');
    if (actual !== said) {
      throw new Error(`${path.basename(file)} doesn't match its .sha256.`);
    }
    sha[kind] = actual;
  }
  const latest = latestJson(version, repositoryUrl, sha);
  const written: string[] = [];
  for (const kind of KINDS) {
    const copy = latestName(arch, kind);
    copyFileSync(fileOf(kind), path.join(folder, copy));
    // The same form shasum writes, so `shasum -a 256 -c` reads it.
    writeFileSync(
      path.join(folder, `${copy}.sha256`),
      `${sha[kind]}  ${copy}\n`,
    );
    written.push(copy, `${copy}.sha256`);
  }
  writeFileSync(
    path.join(folder, 'latest.json'),
    `${JSON.stringify(latest, null, 2)}\n`,
  );
  written.push('latest.json');
  return written;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag, folder, repositoryUrl] = process.argv.slice(2);
  if (!tag || !folder || !repositoryUrl) {
    console.error(
      'Usage: node scripts/ci/release-files.mts <tag> <folder> <repository URL>',
    );
    process.exit(2);
  }
  for (const name of writeReleaseFiles(tag, folder, repositoryUrl)) {
    console.log(name);
  }
}
