// What a search in Settings finds. Settings lists groups, so a search finds
// a group: by its name, which opens it at its top, or by the words of one of
// its sections, which opens it at that section, so the setting searched for
// is in view and not far down the page. Such a result names the section
// under the group, so a person can tell what the search found.

/** A part of a group that a search can open the group at: a heading the
 *  group's page draws. */
export type SearchSection = {
  /** Names the section, for the heading that brings itself into view. */
  id: string;
  /** The heading as drawn, for the result that names it. */
  name: string;
  /** What else a search finds the section by: the settings under it. */
  words: string;
  /** The page's part that draws the section only where it exists, named as
   *  it is on `window`; a section without one is always drawn. */
  needs?: string;
};

/** A group as a search sees it: its name and the sections its page draws. */
export type SearchGroup = {
  name: string;
  /** What else finds the group at its top: what its page shows under
   *  headings that are drawn only for some people, such as one for each
   *  kind of thing they gave a hotkey, so a search never names a heading
   *  the page may not show. */
  words?: string;
  sections: readonly SearchSection[];
};

/** Whether a search finds a group, and the section to open it at, if it
 *  was found by a section, with the line that names it under the group's
 *  own, such as "Launcher › Speak to Type". */
export type SearchMatch = {
  found: boolean;
  section: string | null;
  /** The group and the section, read out for the row and shown as its
   *  tooltip. */
  label: string | null;
  /** The section alone, drawn under the group's name, which the row
   *  already shows. */
  heading: string | null;
  /** How closely it matched, for listing the closest first: 0 for the
   *  group's name or a heading, 1 for other words. */
  rank: number;
};

/** What a search finds nothing of. */
export const missed: SearchMatch = {
  found: false,
  section: null,
  label: null,
  heading: null,
  rank: 1,
};

/** The line under a group found by one of its sections. It names the group
 *  too, as it is what the row is read out by. */
export const sectionLabel = (group: string, section: string) =>
  `${group} › ${section}`;

/** The sections drawn here, where a part of the page exists only on some
 *  Macs: only these are found. A heading drawn only for what a person has
 *  is no section at all: what it shows is the group's own words. */
export const drawnSections = (
  sections: readonly SearchSection[],
  has: (needs: string) => boolean,
): SearchSection[] =>
  sections.filter(({ needs }) => needs === undefined || has(needs));

/** A group found at its top: named alone, as nothing in it is singled out. */
const atTop = (rank: number): SearchMatch => ({
  found: true,
  section: null,
  label: null,
  heading: null,
  rank,
});

/** Lists the groups a search found closest first: those found by their
 *  name or a heading before those found by other words, each kind in the
 *  order Settings lists them. */
export const byRank = <T>(
  items: readonly T[],
  match: (item: T) => SearchMatch,
): T[] =>
  items
    .map((item, index) => ({ item, index, rank: match(item).rank }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item);

/**
 * What a search for `query` finds of `group`. A match on the group's own
 * name or words opens it at its top. Otherwise a section whose heading
 * matches is found before one found by its other words, so "clipboard"
 * opens Launcher at Clipboard History rather than at the first section
 * that mentions it, and last one found by its heading and words read
 * together, so "file search index" still finds File Search. The first
 * section drawn is the page's top: found there, the group opens at its top,
 * named alone, never as "Engines › Engines" or "About Offlane › Offlane™".
 * An empty search finds every group, at its top.
 */
export function searchGroup(group: SearchGroup, query: string): SearchMatch {
  const needle = query.trim().toLowerCase();
  const has = (text: string) => text.toLowerCase().includes(needle);
  if (has(group.name)) return atTop(0);
  // Its own words, or its name read with them, as in "keys and names alias".
  if (has(`${group.name} ${group.words ?? ''}`)) return atTop(1);
  const byHeading = group.sections.find(({ name }) => has(name));
  const section =
    byHeading ??
    group.sections.find(({ words }) => has(words)) ??
    group.sections.find(({ name, words }) => has(`${name} ${words}`));
  if (!section) return missed;
  const rank = byHeading ? 0 : 1;
  if (section === group.sections[0]) return atTop(rank);
  return {
    found: true,
    section: section.id,
    label: sectionLabel(group.name, section.name),
    heading: section.name,
    rank,
  };
}

/** What a search for `query` finds of `group` as it is drawn here, where
 *  `has` says which of the page's parts exist: its sections not drawn are
 *  left out, and its own words still find it at its top. */
export const searchDrawn = (
  group: SearchGroup,
  query: string,
  has: (needs: string) => boolean,
): SearchMatch =>
  searchGroup(
    { ...group, sections: drawnSections(group.sections, has) },
    query,
  );
