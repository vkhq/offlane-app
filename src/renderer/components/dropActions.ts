// What Home and History do with files dropped or pasted on them, and the
// keys of the dialog that lists what can be done with them. Plain logic,
// no React, so the unit tests load it; ActionsFor.tsx wires it up.

/**
 * The tool a drop lands on, if it lands on one: a link to a tool's page (a
 * Home card, a tool in the sidebar), by its address. Null for anywhere
 * else, which shows what can be done with the files.
 */
export function dropToolOf(
  href: string | null | undefined,
  basename: string,
  toolIds: ReadonlySet<string>,
): string | null {
  if (!href?.startsWith(`${basename}/`)) return null;
  const id = /^\/([a-z0-9-]{1,64})$/.exec(href.slice(basename.length))?.[1];
  return id !== undefined && toolIds.has(id) ? id : null;
}

/** What a key does in the dialog: moves the selection, opens the selected
 *  row, or closes the dialog, changing nothing. Null for any other, which
 *  the search field takes. */
export function dialogKey(press: {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): 'up' | 'down' | 'pick' | 'close' | null {
  const command = press.metaKey || press.ctrlKey;
  if (press.key === 'Escape') return 'close';
  // ⌘W closes the dialog alone, never the tab (or, on Home, the app).
  if (command && !press.altKey && !press.shiftKey && press.code === 'KeyW') {
    return 'close';
  }
  if (command || press.altKey) return null;
  if (press.key === 'ArrowDown') return 'down';
  if (press.key === 'ArrowUp') return 'up';
  if (press.key === 'Enter') return 'pick';
  return null;
}

/** A selection moved by `step`, round the list, as Quick Search's does. */
export const moveSelection = (at: number, step: number, count: number) =>
  count === 0 ? 0 : (at + step + count) % count;
