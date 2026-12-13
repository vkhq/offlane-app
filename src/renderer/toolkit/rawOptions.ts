// The options that mean something only for camera RAW files, such as whether
// one is made into a picture or its camera's own preview is used. No React
// or Electron import, so the unit tests load it.
import { isRawName } from 'offlane-core/shared/images/raw';
import type { Options } from 'offlane-core/shared/tools';

/**
 * `options` as they are shown for the files named `names`: without those
 * for camera RAW files alone (see Setting.rawOnly) unless one is among
 * them. An option left out keeps its value, which is used only for RAW
 * files.
 */
export function optionsShownFor<O extends Options>(
  options: O,
  names: readonly string[],
): O {
  if (names.some(isRawName)) return options;
  return Object.fromEntries(
    Object.entries(options).filter(([, setting]) => !setting.rawOnly),
  ) as O;
}
