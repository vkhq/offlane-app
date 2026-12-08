// SPDX-License-Identifier: GPL-3.0-or-later
// The Recordings Library, for the main window's page. Everything is the
// core's to do (`recordingsLibrary.*`): it lists the chosen folder, keeps a
// take, renames and edits. Each channel here is one of its methods, asked
// as the page; what the page sent is checked for shape before the core is
// asked, which checks it again.
//
// The folder is chosen only in the system's own dialog, shown here: a page
// never names one, and is told it only as words to show.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';

import {
  folderOf,
  idParams,
  type LibraryView,
  libraryView,
  listParams,
  microphoneParams,
  rangeParams,
  RECORDINGS_IPC,
  renameParams,
  splitParams,
  waveformParams,
} from '../shared/recordings';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

export type RecordingsIpcDeps = {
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

export function registerRecordingsIpc(deps: RecordingsIpcDeps): void {
  const { ipcHandle, registry, home } = deps;
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  const view = (answer: unknown) => libraryView(answer, home);

  ipcHandle(RECORDINGS_IPC.state, 'recordingsLibrary.state', undefined, view);
  // The folder comes from the dialog alone; the core then checks it is a
  // folder of the person's own before it is kept.
  handleFrom(
    RECORDINGS_IPC.chooseFolder,
    async (page): Promise<LibraryView | null> => {
      const now = await callForPage(registry, page, 'recordingsLibrary.state');
      const folder = await deps.chooseFolder(page, folderOf(now));
      if (folder === null) return null;
      return view(
        await callForPage(registry, page, 'recordingsLibrary.setFolder', {
          folder,
        }),
      );
    },
  );
  ipcHandle(
    RECORDINGS_IPC.setMicrophone,
    'recordingsLibrary.setMicrophone',
    microphoneParams,
    view,
  );
  ipcHandle(RECORDINGS_IPC.list, 'recordingsLibrary.list', listParams);
  ipcHandle(RECORDINGS_IPC.rename, 'recordingsLibrary.rename', renameParams);
  ipcHandle(RECORDINGS_IPC.trim, 'recordingsLibrary.trim', rangeParams);
  ipcHandle(RECORDINGS_IPC.cutOut, 'recordingsLibrary.cutOut', rangeParams);
  ipcHandle(RECORDINGS_IPC.split, 'recordingsLibrary.split', splitParams);
  // A take is the page's own, by the id it recorded it under: the core
  // finishes it and makes it a recording, or hands the take back.
  ipcHandle(RECORDINGS_IPC.keep, 'recordingsLibrary.keep', idParams);
  ipcHandle(
    RECORDINGS_IPC.waveform,
    'recordingsLibrary.waveform',
    waveformParams,
  );
  // A recording to play, or to write down as text: registered like a
  // dropped file, so the page gets a token and never where it is.
  ipcHandle(RECORDINGS_IPC.file, 'recordingsLibrary.file', idParams);
  ipcHandle(
    RECORDINGS_IPC.transcribe,
    'recordingsLibrary.transcribe',
    idParams,
  );
}
