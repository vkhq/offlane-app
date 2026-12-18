// Where ↑ leaves the launcher's list. The row selected to begin with is the
// core's choice (firstSelected), the same rule the native launcher keeps:
// with nothing typed and nothing held, only a row that opens or shows
// something, by the mark the core gives every command, or none. No
// Electron, Node or React imports, so the launcher page and the unit tests
// load it.

/**
 * Whether ↑ leaves the list from `selected`, for the search recalled or the
 * cards above it: from the first row; and with nothing typed, also from the
 * starting row (`start`) or from no row, as the rows above a starting row
 * further down are ones the launcher passed over.
 */
export function atListTop(
  selected: number,
  start: number,
  typed: boolean,
): boolean {
  if (selected === 0) return true;
  return !typed && (selected === -1 || selected === start);
}
