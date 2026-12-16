// SPDX-License-Identifier: GPL-3.0-or-later
// The words shown beside an option's choices: a page's own, which are so
// whatever the files, and those its editor gives for the file it shows. No
// Electron, Node or React import, so the unit tests load it.
import type { OptionHints } from './standardTool';

/**
 * A page's own words (`own`) with its editor's (`edited`) over them, choice
 * by choice: what the editor knows of the file says more than what is
 * always so. Undefined when there are none, as the bar then shows none.
 */
export function withOwnHints(
  own: OptionHints | undefined,
  edited: OptionHints | undefined,
): OptionHints | undefined {
  if (!own) return edited;
  if (!edited) return own;
  const merged: OptionHints = { ...own };
  for (const [key, words] of Object.entries(edited)) {
    merged[key] = { ...own[key], ...words };
  }
  return merged;
}
