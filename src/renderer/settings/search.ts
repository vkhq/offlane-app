// What a search in Settings finds. Settings lists groups, so a search finds
// a group; a group may also be found by the words of one of its sections,
// and then it opens at that section, so the setting searched for is in
// view and not far down the page. Such a result names the section under the
// group, so a person can tell what the search found.

/** A part of a group that a search can open the group at. */
export type SearchSection = {
  /** Names the section, for whoever draws it to bring it into view. */
  id: string;
  /** The section's heading as drawn, for the result that names it. */
  name: string;
  /** What a search finds the section by: its name and its settings. */
  words: string;
};

/** A group as a search sees it. */
export type SearchGroup = {
  name: string;
  /** What else a search finds the group by: the settings at its top. */
  keywords: string;
  sections?: readonly SearchSection[];
};

/** Whether a search finds a group, and the section to open it at, if it
 *  was found by a section's words alone, with the line that names it under
 *  the group's own, such as "Launcher › Speak to Type". */
export type SearchMatch = {
  found: boolean;
  section: string | null;
  label: string | null;
};

/** What a search finds nothing of. */
export const missed: SearchMatch = { found: false, section: null, label: null };

/** The line under a group found by one of its sections. */
export const sectionLabel = (group: string, section: string) =>
  `${group} › ${section}`;

/**
 * What a search for `query` finds of `group`. A match on the group's own
 * name or keywords opens it at its top, as before sections had words; only
 * where those miss does a section's words find it, opening it there. An
 * empty search finds every group, at its top.
 */
export function searchGroup(group: SearchGroup, query: string): SearchMatch {
  const needle = query.trim().toLowerCase();
  if (`${group.name} ${group.keywords}`.toLowerCase().includes(needle)) {
    return { found: true, section: null, label: null };
  }
  const section = group.sections?.find(({ words }) =>
    words.toLowerCase().includes(needle),
  );
  return section
    ? {
        found: true,
        section: section.id,
        label: sectionLabel(group.name, section.name),
      }
    : missed;
}
