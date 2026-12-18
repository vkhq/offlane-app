// SPDX-License-Identifier: GPL-3.0-or-later
// Why the launcher's file panel opens for a quicklink: the list of what
// this Mac still needs showed the quicklink's form to find its folder,
// which isn't on this Mac. The core asks only for a file or folder to be
// chosen, so main keeps the quicklink's name with that form, and each
// panel its file button opens says what it is for. No Electron, Node or
// React imports.

/** How long the name waits for the panel the form opens as it shows: it
 *  opens at once, so a form's file button pressed later is another's. */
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

/** The longest view id kept: far longer than the ids the core gives. */
const MAX_VIEW_ID = 100;

/** The quicklink whose folder is being found, as main keeps it from the
 *  press that showed its form for as long as that form is shown: every
 *  panel the form's file button opens says what it is for, not just the
 *  one it opens by itself. */
export interface FolderAsked {
  /** The form of the quicklink named `name` is about to be shown. */
  ask(name: string): void;
  /** A form's button was pressed, named by the page: untrusted. The first
   *  file button pressed soon after `ask` is that quicklink's form's, and
   *  the form is known by its view from then on; a press of it again
   *  readies the name for the panel it opens. Any other press doesn't. */
  pressed(viewId: unknown, tool: unknown): void;
  /** The press was answered: a panel it opened has been and gone, or it
   *  opened none, so no panel opened later is taken to be its. */
  answered(): void;
  /** The name for a panel opening now, where the quicklink's form's file
   *  button opened it; else null. */
  take(): string | null;
  /** The quicklink's form went, or wasn't shown after all. */
  forget(): void;
  /** The panel hid, and every form shown in it went with it: a quicklink's
   *  form already shown is forgotten. One about to be shown isn't. */
  hidden(): void;
}

export function folderAsked(now: () => number = Date.now): FolderAsked {
  let asked: { name: string; at: number; view: string | null } | null = null;
  /** Whether the next panel is one the quicklink's form's button opened. */
  let next = false;
  return {
    ask(name) {
      asked = { name, at: now(), view: null };
      next = false;
    },
    pressed(viewId, tool) {
      next = false;
      if (
        asked === null ||
        tool !== 'file' ||
        typeof viewId !== 'string' ||
        viewId.length === 0 ||
        viewId.length > MAX_VIEW_ID
      ) {
        return;
      }
      if (asked.view === null) {
        // The form opens the panel as it shows, so a press long after the
        // ask is another form's.
        if (now() - asked.at > FOLDER_ASKED_MS) {
          asked = null;
          return;
        }
        asked.view = viewId;
      }
      next = asked.view === viewId;
    },
    answered() {
      next = false;
    },
    take() {
      if (asked === null || !next) return null;
      next = false;
      return asked.name;
    },
    forget() {
      asked = null;
      next = false;
    },
    hidden() {
      if (asked === null || asked.view === null) return;
      asked = null;
      next = false;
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
