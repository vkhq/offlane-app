// SPDX-License-Identifier: GPL-3.0-or-later
// Values a page starts on from the files it is given, so it doesn't offer
// to turn a file into what it already is. No Electron, Node or React
// import, so the unit tests load it.

/** A file's extension from its name, lower case, without the dot; '' for
 *  none. */
const extensionOf = (name: string) =>
  /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/**
 * The format a format option moves to when `current` is what every file
 * already is: the first of `order` that none of them is. `own` gives each
 * format's own extensions. Null when there are no files, when `current`
 * would change some file, or when every format in `order` is one of
 * theirs: the choice is then left as it is.
 */
export function awayFromOwn(
  names: readonly string[],
  current: string,
  own: Readonly<Record<string, readonly string[]>>,
  order: readonly string[],
): string | null {
  if (names.length === 0) return null;
  const extensions = names.map(extensionOf);
  const isOwn = (format: string) =>
    extensions.every((extension) => (own[format] ?? []).includes(extension));
  const anyOwn = (format: string) =>
    extensions.some((extension) => (own[format] ?? []).includes(extension));
  if (!isOwn(current)) return null;
  return order.find((format) => !anyOwn(format)) ?? null;
}
