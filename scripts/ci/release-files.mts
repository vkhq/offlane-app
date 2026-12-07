// SPDX-License-Identifier: GPL-3.0-or-later
// Adds the files a release needs beside the versioned zip, so the latest
// release can be fetched by a name that never changes:
//
// - Offlane-mac-arm64.zip and its .sha256, a copy of the versioned zip
//   (GitHub's releases/latest/download/<name> only works with such a name);
// - latest.json, which says the version and, under `arm64`, the versioned
//   zip's name, its download URL and its SHA-256. The install script reads
//   it.
//
// Offlane is built for Apple silicon (arm64) only, so that is the one
// architecture here. The versioned zip is hashed again here and must match
// its .sha256, so the copy can't carry a checksum the zip doesn't have.
//
//   node scripts/ci/release-files.mts <tag> <folder> <repository URL>
//
// The folder holds Offlane-<version>-mac-arm64.zip and its .zip.sha256.
// Runs with Node alone: it imports nothing outside Node.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ARCHES = ['arm64'] as const;
export type Arch = (typeof ARCHES)[number];

export type LatestEntry = { file: string; url: string; sha256: string };
export type Latest = { version: string } & Record<Arch, LatestEntry>;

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

export const versionedName = (version: string, arch: Arch) =>
  `Offlane-${version}-mac-${arch}.zip`;
export const latestName = (arch: Arch) => `Offlane-mac-${arch}.zip`;

/** The SHA-256 a .sha256 file gives (the first word of `shasum -a 256`). */
export const shaOfFile = (text: string): string => {
  const sha = text.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!SHA256.test(sha)) throw new Error('A .sha256 file holds no SHA-256.');
  return sha;
};

/** latest.json for a release, from its zip's SHA-256. */
export const latestJson = (
  version: string,
  repositoryUrl: string,
  sha256: Record<Arch, string>,
): Latest => {
  if (!VERSION.test(version)) throw new Error(`Bad version ${version}.`);
  const base = `${repositoryUrl.replace(/\/+$/, '')}/releases/download/v${version}`;
  const entry = (arch: Arch): LatestEntry => {
    if (!SHA256.test(sha256[arch])) {
      throw new Error(`The ${arch} SHA-256 isn't one.`);
    }
    const file = versionedName(version, arch);
    return { file, url: `${base}/${file}`, sha256: sha256[arch] };
  };
  return { version, arm64: entry('arm64') };
};

/** Checks the versioned zip against its .sha256, then writes the
 *  version-less copy, its .sha256 file and latest.json. Returns what it
 *  wrote. */
export const writeReleaseFiles = (
  tag: string,
  folder: string,
  repositoryUrl: string,
): string[] => {
  const version = versionOfTag(tag);
  const zipOf = (arch: Arch) => path.join(folder, versionedName(version, arch));
  // The zip is checked before anything is written, so a bad one leaves the
  // folder as it was.
  const sha = {} as Record<Arch, string>;
  for (const arch of ARCHES) {
    const zip = zipOf(arch);
    const said = shaOfFile(readFileSync(`${zip}.sha256`, 'utf8'));
    const actual = createHash('sha256').update(readFileSync(zip)).digest('hex');
    if (actual !== said) {
      throw new Error(`${path.basename(zip)} doesn't match its .sha256.`);
    }
    sha[arch] = actual;
  }
  const latest = latestJson(version, repositoryUrl, sha);
  const written: string[] = [];
  for (const arch of ARCHES) {
    const copy = latestName(arch);
    copyFileSync(zipOf(arch), path.join(folder, copy));
    // The same form shasum writes, so `shasum -a 256 -c` reads it.
    writeFileSync(
      path.join(folder, `${copy}.sha256`),
      `${sha[arch]}  ${copy}\n`,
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
