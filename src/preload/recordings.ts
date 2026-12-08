// SPDX-License-Identifier: GPL-3.0-or-later
// The Recordings Library, exposed to the main window's page as
// `window.recordings`. The page names a recording by its id; the folder is
// chosen in a dialog main shows, and told to the page only as words.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import { RECORDINGS_IPC, type RecordingsApi } from '../shared/recordings';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const recordings: RecordingsApi = {
  state: () => call(RECORDINGS_IPC.state),
  chooseFolder: () => call(RECORDINGS_IPC.chooseFolder),
  // Only its id and name go on, whatever else the page passed.
  setMicrophone: (microphone) =>
    call(
      RECORDINGS_IPC.setMicrophone,
      microphone && { id: microphone.id, label: microphone.label },
    ),
  list: (cursor) => call(RECORDINGS_IPC.list, cursor),
  rename: (id, title) => call(RECORDINGS_IPC.rename, id, title),
  trim: (id, start, end) => call(RECORDINGS_IPC.trim, id, start, end),
  cutOut: (id, start, end) => call(RECORDINGS_IPC.cutOut, id, start, end),
  split: (id, at) => call(RECORDINGS_IPC.split, id, at),
  keep: (take) => call(RECORDINGS_IPC.keep, take),
  waveform: (id) => call(RECORDINGS_IPC.waveform, id),
  file: (id) => call(RECORDINGS_IPC.file, id),
  transcribe: (id) => call(RECORDINGS_IPC.transcribe, id),
};
