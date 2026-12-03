// What the main window's page may ask a context menu to show. The page is
// untrusted, so its lines are checked before a menu is made of them: a few
// short items with ids, or dividers, and nothing else.

/** A context menu line from the page: an item, or a divider. */
export type MenuLine = { id: string; label: string; enabled: boolean } | null;

/** The most lines a menu may have; the page's longest has far fewer. */
const maxLines = 40;

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

/** The lines to show, or an error if the page sent anything else. */
export function menuLines(raw: unknown): MenuLine[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > maxLines) {
    throw new Error('Invalid menu');
  }
  return raw.map((line): MenuLine => {
    if (line === null) return null;
    if (typeof line !== 'object' || Array.isArray(line)) {
      throw new Error('Invalid menu');
    }
    const { id, label, enabled } = line as Record<string, unknown>;
    if (
      !isText(id, 64) ||
      !isText(label, 200) ||
      (enabled !== undefined && typeof enabled !== 'boolean')
    ) {
      throw new Error('Invalid menu');
    }
    return { id, label, enabled: enabled ?? true };
  });
}
