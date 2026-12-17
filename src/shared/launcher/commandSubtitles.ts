// SPDX-License-Identifier: GPL-3.0-or-later
// A command's subtitle while how things stand is worth saying before it is
// run, as the core words it in the launcher state (`commandSubtitles`): Save
// to Offlane Folder Now with no folder chosen says so. The core's own rows
// carry it already; the panel builds its command rows itself, so it puts it
// on them here, the same way.
//
// Pure: no Electron, Node or React imports.
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

/** The command rows, each with the core's subtitle for it in place of its
 *  usual one where the core has one. A row with none is the same object, so
 *  nothing that holds it is worked out again. Only the map's own entries
 *  count, so an id such as `constructor` never finds something inherited. */
export const withCommandSubtitles = (
  items: readonly LauncherItem[],
  subtitles: Readonly<Record<string, string>> | undefined,
): LauncherItem[] =>
  items.map((item) => {
    const subtitle =
      subtitles && Object.hasOwn(subtitles, item.id)
        ? subtitles[item.id]
        : undefined;
    return typeof subtitle === 'string' ? { ...item, subtitle } : item;
  });
