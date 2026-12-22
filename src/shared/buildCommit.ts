// SPDX-License-Identifier: GPL-3.0-or-later
// The commit an Offlane was built from, as the build writes it into the
// app and as Settings › About says it after the version: "1.14.0
// (83491142)". Only a build that knows its commit writes one; an app
// without it, as every development run is, says its version alone. Pure,
// so the build, main, the page and the tests all load it.

/** The file the build writes, in the app's Resources. */
export const BUILD_FILE = 'build.json';

/** What the file holds. */
export type BuildFile = { v: 1; commit: string };

/** A commit's whole name: forty hexadecimal digits, in small letters. */
const COMMIT = /^[0-9a-f]{40}$/;

/** How many digits of a commit are shown: enough to tell builds apart, and
 *  to find the commit by. */
export const SHORT_COMMIT = 8;

/** `value` as a commit's whole name, or null for anything else. */
export const commitOf = (value: unknown): string | null =>
  typeof value === 'string' && COMMIT.test(value) ? value : null;

/** What the build writes into the file for `commit`. */
export const buildFileText = (commit: string): string =>
  `${JSON.stringify({ v: 1, commit } satisfies BuildFile)}\n`;

/**
 * The commit in the file's text, shortened to show, or '' when the text
 * isn't what the build writes: nothing is shown rather than something
 * that isn't a commit.
 */
export function shortCommitIn(text: string): string {
  let held: unknown;
  try {
    held = JSON.parse(text);
  } catch {
    return '';
  }
  if (typeof held !== 'object' || held === null) return '';
  const { v, commit } = held as { v?: unknown; commit?: unknown };
  return v === 1 ? (commitOf(commit)?.slice(0, SHORT_COMMIT) ?? '') : '';
}

/** A short commit as the page is given it, or '' for anything else. */
export const shortCommitOf = (value: unknown): string =>
  typeof value === 'string' && /^[0-9a-f]{8}$/.test(value) ? value : '';

/** The version as About says it: with the commit after it, where the
 *  build wrote one. */
export const versionWords = (version: string, commit: string): string =>
  version && commit ? `${version} (${commit})` : version;
