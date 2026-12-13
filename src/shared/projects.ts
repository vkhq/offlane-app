// SPDX-License-Identifier: GPL-3.0-or-later
// Projects, as the app draws them: the open project in the menu bar, with
// Close Project. What a project is, how it opens and closes, and what the
// launcher's rows and forms say are the core's (offlane-core/shared/
// projects/ and its `projects.*` methods); here is only the check of what
// the core says of the open project before the menu shows it.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import type { ProjectMenuLine } from 'offlane-core/shared/projects/launcher';
import {
  isProjectId,
  PROJECT_COLOURS,
  type ProjectColour,
} from 'offlane-core/shared/projects/types';

/** The longest project name the menu keeps: a menu shortens it further. */
const NAME_MOST = 200;

/**
 * The open project as the menu bar may show it, if `raw` is one: its id as
 * the core makes them, a name of words without control characters, and a
 * colour of the core's. Null for anything else, so the menu leaves it out.
 */
export function projectMenuLineOf(raw: unknown): ProjectMenuLine | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const { id, name, colour } = raw as Record<string, unknown>;
  if (!isProjectId(id) || typeof name !== 'string') return null;
  if (!PROJECT_COLOURS.includes(colour as ProjectColour)) return null;
  // Control characters are what is taken out.
  // oxlint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
  if (clean === '') return null;
  return {
    id,
    name: [...clean].slice(0, NAME_MOST).join(''),
    colour: colour as ProjectColour,
  };
}
