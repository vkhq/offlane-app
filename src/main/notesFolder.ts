// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Notes Folder, for the main window's page. The core
// keeps the folder and adds to its notes (`notes.*`); each channel here is
// one of its methods, asked as the page.
//
// The folder is chosen only in macOS's own dialog, shown here: a page never
// names one, and is told it only as words. A new pattern is kept with the
// folder the core already has, never one the page sends, and only while
// that folder is still where it was chosen: one that moved is chosen again
// in the dialog, so a link put in its place can't send notes elsewhere.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';

import {
  NOTES_FOLDER_IPC,
  notesFolderOf,
  notesView,
  patternParam,
  patternRefused,
} from '../shared/notesFolder';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

export type NotesFolderIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** The person's home folder, which a folder is shown from as "~". */
  home: string;
  /** Shows the folder dialog over the page's window, opened at `from`;
   *  null when the person chose nothing. */
  chooseFolder: (
    page: WebContents,
    from: string | null,
  ) => Promise<string | null>;
};

export function registerNotesFolderIpc(deps: NotesFolderIpcDeps): void {
  const { ipcHandle, registry, home } = deps;
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  const view = (answer: unknown) => notesView(answer, home);
  const pattern = (answer: unknown) =>
    typeof answer === 'object' &&
    answer !== null &&
    typeof (answer as { pattern?: unknown }).pattern === 'string'
      ? (answer as { pattern: string }).pattern
      : undefined;

  ipcHandle(NOTES_FOLDER_IPC.state, 'notes.state', undefined, view);
  // The folder comes from the dialog alone, with the pattern in use; the
  // core then checks it is one notes may go in before it is kept.
  handleFrom(NOTES_FOLDER_IPC.choose, async (page) => {
    const now = await callForPage(registry, page, 'notes.state');
    const folder = await deps.chooseFolder(page, notesFolderOf(now));
    if (folder === null) return null;
    const given = pattern(now);
    return view(
      await callForPage(registry, page, 'notes.choose', {
        folder,
        ...(given !== undefined && { pattern: given }),
      }),
    );
  });
  handleFrom(NOTES_FOLDER_IPC.setPattern, async (page, raw: unknown) => {
    const typed = patternParam(raw);
    const now = await callForPage(registry, page, 'notes.state');
    const refused = patternRefused(now);
    if (refused !== null) throw new Error(refused);
    return view(
      await callForPage(registry, page, 'notes.choose', {
        folder: notesFolderOf(now),
        pattern: typed,
      }),
    );
  });
  // Off forgets the choice; the notes stay in the folder, as they are.
  ipcHandle(
    NOTES_FOLDER_IPC.turnOff,
    'notes.choose',
    () => ({ folder: null }),
    view,
  );
}
