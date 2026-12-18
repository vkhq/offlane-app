// SPDX-License-Identifier: GPL-3.0-or-later
// Why the launcher's file panel opens by itself for a quicklink: the list
// of what this Mac still needs showed the quicklink's form to find its
// folder, which isn't on this Mac. The core asks only for a file or folder
// to be chosen, so main keeps the quicklink's name for that one panel, and
// the panel says what it is for. No Electron, Node or React imports.

/** How long the name is kept for the panel the form opens as it shows: it
 *  opens at once, so one asked for later is one the person opened. */
export const FOLDER_ASKED_MS = 30_000;

/** What the panel says above its files. */
export const quicklinkFolderMessage = (name: string): string =>
  `Choose where ‘${name}’ is on this Mac.`;

/** What the panel is given beyond what it is always given, for the
 *  quicklink named `name`: its words, its button and where it starts. */
export function quicklinkFolderPanel(
  name: string,
  home: string,
): { message: string; buttonLabel: string; defaultPath: string } {
  return {
    message: quicklinkFolderMessage(name),
    buttonLabel: 'Choose',
    defaultPath: home,
  };
}

/** The quicklink whose folder is being found, as main keeps it between the
 *  press that showed its form and the panel the form opens. */
export interface FolderAsked {
  /** The form of the quicklink named `name` is about to be shown. */
  ask(name: string): void;
  /** The name for a panel opening now, once; null where none was asked
   *  for, or not lately. */
  take(): string | null;
}

export function folderAsked(now: () => number = Date.now): FolderAsked {
  let asked: { name: string; at: number } | null = null;
  return {
    ask(name) {
      asked = { name, at: now() };
    },
    take() {
      const was = asked;
      asked = null;
      return was !== null && now() - was.at <= FOLDER_ASKED_MS
        ? was.name
        : null;
    },
  };
}

/**
 * The options a panel opens with: those it always has, and, for a file or
 * folder chosen for a quicklink the person was sent to find, what
 * `asked` says of it. `asked` is taken only for such a panel, so a panel
 * of another kind never uses it up.
 */
export function panelOptions<T extends object>(
  choice: string,
  always: T,
  asked: (() => Partial<T> | null) | undefined,
): T {
  if (choice !== 'file-or-folder' || asked === undefined) return always;
  const more = asked();
  return more ? { ...always, ...more } : always;
}
