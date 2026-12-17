// SPDX-License-Identifier: GPL-3.0-or-later
// The app's own launcher, shown with something already typed in its search
// field: main's way of showing one thing in it, as the list of what this
// Mac still needs does for a script to approve. Main says what to search
// for just before it shows the panel; the page types it in once the show
// has cleared what was typed before, or at once if the panel shows now.
//
// Only main says it, and only for a show it asked for: a search kept too
// long, with no show to go with it, is dropped, so a later show by the
// hotkey starts empty as always.
//
// No Electron, Node or React here: main, the launcher's preload and page,
// and the unit tests load it.

/** Main's message to the launcher's page. */
export const SEARCH_ON_SHOW_IPC = {
  /** main → launcher page: what to search for as the panel shows. */
  searchFor: 'launcher:search-for',
} as const;

/** What to search for, and whether the panel shows already, so it is
 *  typed in now rather than at the next show. */
export interface SearchFor {
  text: string;
  now: boolean;
}

/** The longest search main types in: far longer than any title. */
export const MAX_SEARCH_FOR = 200;

/** How long a search waits for its show before it is dropped. */
export const SEARCH_FOR_WAIT_MS = 5000;

/** What main says, as the page reads it: one line, cut to length; null
 *  when it isn't one. */
export function searchForOf(raw: unknown): SearchFor | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { text, now } = raw as Record<string, unknown>;
  if (typeof text !== 'string') return null;
  const line = text
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEARCH_FOR);
  if (line === '') return null;
  return { text: line, now: now === true };
}

/**
 * The search the page waits to type in. `heard` takes main's message and
 * answers the text to type in now, if the panel shows already; `shown`
 * answers the text to type in as a show clears the field, once, if it came
 * in time.
 */
export class PendingSearch {
  private waiting: { text: string; at: number } | null = null;

  heard(raw: unknown, at: number): string | null {
    const said = searchForOf(raw);
    if (said === null) return null;
    if (said.now) {
      this.waiting = null;
      return said.text;
    }
    this.waiting = { text: said.text, at };
    return null;
  }

  shown(at: number): string | null {
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting === null || at - waiting.at > SEARCH_FOR_WAIT_MS) return null;
    return waiting.text;
  }
}
