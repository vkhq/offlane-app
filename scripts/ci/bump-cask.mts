// SPDX-License-Identifier: GPL-3.0-or-later
// Moves the Homebrew cask to a new release: sets its `version` and both
// `sha256` values, from the release's .sha256 files. The cask must have
// exactly one of each, in the form the tap's cask uses:
//
//   version "1.2.3"
//   sha256 arm:   "<64 hex>",
//          intel: "<64 hex>"
//
// A cask already at that release is left as it is, and so is one at a newer
// release, so a fix published for an older version never moves it back.
//
//   node scripts/ci/bump-cask.mts <cask> <version> <arm64 .sha256> <x64 .sha256>
//
// Runs with Node alone: it imports nothing outside Node.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Only full releases go to the tap: no pre-release part. */
const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;
const VERSION_LINE = /^([ \t]*)version "([^"\n]*)"[ \t]*$/gm;
const SHA_BLOCK =
  /^([ \t]*)sha256 arm:([ \t]*)"([0-9a-f]{64})",([ \t]*\n[ \t]*)intel:([ \t]*)"([0-9a-f]{64})"[ \t]*$/gm;

export type Bump = { version: string; arm64: string; x64: string };
export type BumpResult =
  | { kind: 'changed'; text: string; from: string }
  | { kind: 'same' }
  | { kind: 'newer'; current: string };

/** -1, 0 or 1 as version a is older than, the same as or newer than b. */
export const compareVersions = (a: string, b: string): number => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
};

const once = (text: string, pattern: RegExp, what: string) => {
  const found = [...text.matchAll(pattern)];
  if (found.length !== 1) {
    throw new Error(
      `The cask must have exactly one ${what}; it has ${found.length}.`,
    );
  }
  return found[0];
};

/** The cask's text moved to the release, or why it stays as it is. */
export const bumpCask = (text: string, bump: Bump): BumpResult => {
  if (!VERSION.test(bump.version)) {
    throw new Error(`${JSON.stringify(bump.version)} isn't a release version.`);
  }
  for (const sha of [bump.arm64, bump.x64]) {
    if (!SHA256.test(sha)) throw new Error('A SHA-256 isn’t one.');
  }
  const current = once(text, VERSION_LINE, '`version` line')[2];
  const shas = once(text, SHA_BLOCK, '`sha256 arm: …, intel: …`');
  if (!VERSION.test(current)) {
    throw new Error(`The cask's version ${JSON.stringify(current)} isn't one.`);
  }
  const order = compareVersions(bump.version, current);
  if (order < 0) return { kind: 'newer', current };
  if (order === 0 && shas[3] === bump.arm64 && shas[6] === bump.x64) {
    return { kind: 'same' };
  }
  const next = text
    .replace(VERSION_LINE, (_line, indent: string) => {
      return `${indent}version "${bump.version}"`;
    })
    .replace(
      SHA_BLOCK,
      (_block, indent: string, gapA: string, _a, between: string, gapI) =>
        `${indent}sha256 arm:${gapA}"${bump.arm64}",${between}intel:${gapI}"${bump.x64}"`,
    );
  return { kind: 'changed', text: next, from: current };
};

/** The SHA-256 a .sha256 file gives (the first word of `shasum -a 256`). */
export const shaOfFile = (text: string): string =>
  text.trim().split(/\s+/)[0]?.toLowerCase() ?? '';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cask, version, armFile, x64File] = process.argv.slice(2);
  if (!cask || !version || !armFile || !x64File) {
    console.error(
      'Usage: node scripts/ci/bump-cask.mts <cask> <version> <arm64 .sha256> <x64 .sha256>',
    );
    process.exit(2);
  }
  const result = bumpCask(readFileSync(cask, 'utf8'), {
    version,
    arm64: shaOfFile(readFileSync(armFile, 'utf8')),
    x64: shaOfFile(readFileSync(x64File, 'utf8')),
  });
  if (result.kind === 'changed') {
    writeFileSync(cask, result.text);
    console.log(`The cask moved from ${result.from} to ${version}.`);
  } else if (result.kind === 'same') {
    console.log(`The cask is already at ${version}.`);
  } else {
    console.log(
      `The cask is at ${result.current}, newer than ${version}; left as it is.`,
    );
  }
}
