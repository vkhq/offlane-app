// The options that mean something only for some files, such as whether a
// camera RAW file is made into a picture or its camera's own preview is
// used, or the paper a Markdown file is laid out on. No React or Electron
// import, so the unit tests load it.
import { isRawName } from 'offlane-core/shared/images/raw';
import type { Options } from 'offlane-core/shared/tools';

/** A file's extension from its name, lower case, without the dot. */
const extensionOf = (name: string) =>
  /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/**
 * `options` as they are shown for the files named `names`: without those
 * for camera RAW files alone (see Setting.rawOnly) unless one is among
 * them, and without those for some extensions alone (see Setting.onlyFor)
 * unless a file with one is among them. An option left out keeps its value,
 * which is used only for those files.
 */
export function optionsShownFor<O extends Options>(
  options: O,
  names: readonly string[],
): O {
  const raw = names.some(isRawName);
  const extensions = new Set(names.map(extensionOf));
  const shown = Object.entries(options).filter(
    ([, setting]) =>
      (raw || !setting.rawOnly) &&
      (!setting.onlyFor ||
        setting.onlyFor.some((extension) => extensions.has(extension))),
  );
  // The same options when none is left out, so a page sees no change.
  if (shown.length === Object.keys(options).length) return options;
  return Object.fromEntries(shown) as O;
}
