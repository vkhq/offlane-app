// SPDX-License-Identifier: GPL-3.0-or-later
// Record Meeting, exposed to the main window's page as `window.meetings`:
// the meeting the core records, the pieces of its sound, and its transcript
// as it is written; and opening its window. The page names a meeting by its
// id, and never learns where it is kept.
import { ipcRenderer, type IpcRendererEvent } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import type {
  MeetingLine,
  MeetingState,
} from 'offlane-core/shared/meetings/api';
import { MEETING_IPC, type MeetingsApi } from '../shared/meetings';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

export const meetings: MeetingsApi = {
  state: () => call(MEETING_IPC.state),
  lines: (after) => call(MEETING_IPC.lines, after),
  begin: (rate, sources) => call(MEETING_IPC.begin, rate, sources),
  append: (id, source, at, data) =>
    call(MEETING_IPC.append, id, source, at, data),
  finish: (id) => call(MEETING_IPC.finish, id),
  discard: (id) => call(MEETING_IPC.discard, id),
  open: () => call(MEETING_IPC.open),
  show: (what) => call(MEETING_IPC.show, what),
  onChanged: (cb) => on<MeetingState>(MEETING_IPC.changed, cb),
  onLine: (cb) => on<MeetingLine>(MEETING_IPC.line, cb),
};
